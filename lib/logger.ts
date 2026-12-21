import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";

export interface QueryLogEntry {
  id: string;
  timestamp: string;
  inputs: Record<string, unknown>;
  dataPulled: Record<string, unknown>;
  outputs: Record<string, unknown>;
}

export interface LogPersistResult {
  id: string;
  timestamp: string;
  backend: "postgres" | "supabase-rest" | "jsonl" | "memory";
}

let pgPool: Pool | null = null;
let pgTableReady = false;
const recentLogs: QueryLogEntry[] = [];

function getPool(): Pool | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  if (!pgPool) {
    pgPool = new Pool({
      connectionString: url,
      max: 3,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 5000,
    });
  }
  return pgPool;
}

export function getRecentLogs(): QueryLogEntry[] {
  return [...recentLogs];
}

export async function logRecommendationQuery(params: {
  inputs: Record<string, unknown>;
  dataPulled: Record<string, unknown>;
  outputs: Record<string, unknown>;
}): Promise<LogPersistResult> {
  const timestamp = new Date().toISOString();
  const id = `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const entry: QueryLogEntry = {
    id,
    timestamp,
    inputs: params.inputs,
    dataPulled: params.dataPulled,
    outputs: params.outputs,
  };

  recentLogs.unshift(entry);
  if (recentLogs.length > 50) recentLogs.pop();

  // 1. Postgres via DATABASE_URL (Supabase Postgres / Neon / Vercel Postgres)
  const pool = getPool();
  if (pool) {
    try {
      if (!pgTableReady) {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS query_logs (
            id TEXT PRIMARY KEY,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            inputs JSONB NOT NULL,
            data_pulled JSONB NOT NULL,
            outputs JSONB NOT NULL
          );
        `);
        pgTableReady = true;
      }
      await pool.query(
        `INSERT INTO query_logs (id, created_at, inputs, data_pulled, outputs)
         VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb)`,
        [
          entry.id,
          entry.timestamp,
          JSON.stringify(entry.inputs),
          JSON.stringify(entry.dataPulled),
          JSON.stringify(entry.outputs),
        ]
      );
      return { id, timestamp, backend: "postgres" };
    } catch (err) {
      console.error("[LawnBALANCE] Postgres log write failed, falling back:", err);
    }
  }

  // 2. Supabase REST API if SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are provided
  const supaUrl = process.env.SUPABASE_URL;
  const supaKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (supaUrl && supaKey) {
    try {
      const res = await fetch(`${supaUrl.replace(/\/$/, "")}/rest/v1/query_logs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: supaKey,
          Authorization: `Bearer ${supaKey}`,
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          id: entry.id,
          created_at: entry.timestamp,
          inputs: entry.inputs,
          data_pulled: entry.dataPulled,
          outputs: entry.outputs,
        }),
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        return { id, timestamp, backend: "supabase-rest" };
      }
    } catch (err) {
      console.error("[LawnBALANCE] Supabase REST log write failed, falling back:", err);
    }
  }

  // 3. Local JSONL file (data/query-log.jsonl locally, /tmp on read-only serverless FS)
  const line = `${JSON.stringify(entry)}\n`;
  const candidates = [
    path.join(process.cwd(), "data", "query-log.jsonl"),
    path.join("/tmp", "lawnbalance-query-log.jsonl"),
  ];
  for (const filePath of candidates) {
    try {
      await mkdir(path.dirname(filePath), { recursive: true });
      await appendFile(filePath, line, "utf8");
      return { id, timestamp, backend: "jsonl" };
    } catch {
      // Try next candidate
    }
  }

  // 4. Structured console log fallback (captured by Vercel Runtime Logs)
  console.info("[LawnBALANCE:query_log]", JSON.stringify(entry));
  return { id, timestamp, backend: "memory" };
}
