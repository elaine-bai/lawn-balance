import rawRules from "@/data/state-rules.json";

export interface MonthDay {
  month: number; // 1..12
  day: number; // 1..31
}

export interface StateRule {
  code: string;
  name: string;
  status: "active" | "pending";
  citation: string;
  blackoutStart: MonthDay | null;
  blackoutEnd: MonthDay | null; // exclusive (first legal open day)
  blackoutMonths: number[];
  advisedStopMonths: number[];
  seasonOpen: MonthDay | null;
  zeroPhosphorusDefault: boolean;
  minSlowReleasePct: number;
  waterBufferFt: number;
  maxRatePerAppLbPer1000SqFt: number;
  annualCapLbPer1000SqFt: number;
  notes: string;
}

const RULES = rawRules as Record<string, StateRule>;

export function getStateRule(stateCode: string): StateRule {
  const key = stateCode.trim().toUpperCase();
  return RULES[key] ?? RULES.OT;
}

export function listStateRules(): StateRule[] {
  return Object.values(RULES);
}

function toMonthDayKey(month: number, day: number): number {
  return month * 100 + day;
}

/**
 * Returns true if fertilizer application is legally permitted on the given date
 * under the state's verified rules (supporting exact month/day ranges that wrap across Dec->Jan).
 */
export function isWithinLegalWindow(stateCode: string, date: Date): boolean {
  const rule = getStateRule(stateCode);
  if (rule.status !== "active") {
    return true;
  }
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();

  if (rule.blackoutStart && rule.blackoutEnd) {
    const cur = toMonthDayKey(month, day);
    const start = toMonthDayKey(rule.blackoutStart.month, rule.blackoutStart.day);
    const end = toMonthDayKey(rule.blackoutEnd.month, rule.blackoutEnd.day);
    if (start > end) {
      // Wraps across year boundary (e.g. Dec 1 -> Apr 1, or Nov 15 -> Mar 1)
      const inBlackout = cur >= start || cur < end;
      return !inBlackout;
    }
    const inBlackout = cur >= start && cur < end;
    return !inBlackout;
  }

  return !rule.blackoutMonths.includes(month);
}

export function isAdvisedStopMonth(stateCode: string, date: Date): boolean {
  const rule = getStateRule(stateCode);
  if (rule.status !== "active") {
    return false;
  }
  const month = date.getUTCMonth() + 1;
  return rule.advisedStopMonths.includes(month);
}
