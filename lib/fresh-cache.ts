/**
 * In-memory JSON cache that never serves expired data.
 *
 * Next.js `revalidate` hands the next visitor the expired copy while it refreshes in the
 * background, so after a quiet spell "today" could be days old. Here an expired entry is
 * dropped and the caller waits for a new response.
 */
const MAX_ENTRIES = 500;
const entries = new Map<string, { savedAt: number; json: unknown }>();

export async function fetchFreshJson<T>(
  url: string,
  options: {
    timeoutMs: number;
    maxAgeMs: number;
    headers?: Record<string, string>;
    /** Extra validity check on a saved copy, e.g. that its "today" is still today. */
    isCurrent?: (json: T) => boolean;
  }
): Promise<T | null> {
  const saved = entries.get(url);
  if (saved) {
    const json = saved.json as T;
    const isYoung = Date.now() - saved.savedAt < options.maxAgeMs;
    if (isYoung && (options.isCurrent?.(json) ?? true)) return json;
    entries.delete(url);
  }

  const res = await fetch(url, {
    headers: options.headers,
    signal: AbortSignal.timeout(options.timeoutMs),
    cache: "no-store",
  });
  if (!res.ok) return null;

  const json = (await res.json()) as T;
  if (entries.size >= MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
  entries.set(url, { savedAt: Date.now(), json });
  return json;
}
