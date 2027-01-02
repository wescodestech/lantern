// Demo dispatch limits, not clinical guidance.
export const LIMIT_MINUTES = { stat: 10, urgent: 20, routine: 45 } as const;

export type Severity = keyof typeof LIMIT_MINUTES;

export type SlaState = "ON_TIME" | "AT_RISK" | "OVERDUE" | "MET" | "MISSED";

const AT_RISK_FRACTION = 0.25;

export function isSeverity(value: unknown): value is Severity {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(LIMIT_MINUTES, value);
}

export function dueAtFor(severity: Severity, createdAt: Date): Date {
  return new Date(createdAt.getTime() + LIMIT_MINUTES[severity] * 60_000);
}

// The clock measures time to assignment: once assigned it stops.
export function slaFor(
  request: { createdAt: Date; dueAt: Date; assignment?: { createdAt: Date } | null },
  now: Date,
): { state: SlaState; dueAt: Date; remainingSeconds: number } {
  const { createdAt, dueAt, assignment } = request;
  const stoppedAt = assignment?.createdAt ?? now;
  const remaining = dueAt.getTime() - stoppedAt.getTime();

  let state: SlaState;
  if (assignment) {
    state = remaining > 0 ? "MET" : "MISSED";
  } else if (remaining <= 0) {
    state = "OVERDUE";
  } else if (remaining <= (dueAt.getTime() - createdAt.getTime()) * AT_RISK_FRACTION) {
    state = "AT_RISK";
  } else {
    state = "ON_TIME";
  }

  // "+ 0" turns -0 into 0.
  return { state, dueAt, remainingSeconds: Math.ceil(remaining / 1000) + 0 };
}
