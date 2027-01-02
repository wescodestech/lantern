import { dueAtFor, isSeverity, Severity, slaFor } from "./sla";

describe("sla", () => {
  const createdAt = new Date("2027-01-02T02:00:00.000Z");
  const at = (ms: number) => new Date(createdAt.getTime() + ms);
  const minutes = (value: number) => value * 60_000;
  const urgent = { createdAt, dueAt: dueAtFor("urgent", createdAt) };

  it.each<[Severity, number]>([
    ["stat", 10],
    ["urgent", 20],
    ["routine", 45],
  ])("gives %s a %i minute limit", (severity, limit) => {
    expect(dueAtFor(severity, createdAt)).toEqual(at(minutes(limit)));
  });

  it("accepts only the three severities", () => {
    expect(isSeverity("stat")).toBe(true);
    expect(isSeverity("toString")).toBe(false);
    expect(isSeverity(undefined)).toBe(false);
  });

  it("turns at risk with 25% of the limit left", () => {
    expect(slaFor(urgent, at(minutes(15) - 1)).state).toBe("ON_TIME");
    expect(slaFor(urgent, at(minutes(15))).state).toBe("AT_RISK");
  });

  it("is overdue from the deadline on", () => {
    expect(slaFor(urgent, at(minutes(20) - 1)).state).toBe("AT_RISK");
    expect(slaFor(urgent, at(minutes(20)))).toMatchObject({ state: "OVERDUE", remainingSeconds: 0 });
    expect(slaFor(urgent, at(minutes(42))).remainingSeconds).toBe(-22 * 60);
  });

  it("stops the clock at assignment", () => {
    const later = at(minutes(90));
    const assigned = (ms: number) => ({ ...urgent, assignment: { createdAt: at(ms) } });
    expect(slaFor(assigned(minutes(20) - 1), later).state).toBe("MET");
    expect(slaFor(assigned(minutes(20)), later).state).toBe("MISSED");
    expect(slaFor(assigned(minutes(25)), later).remainingSeconds).toBe(-5 * 60);
  });
});
