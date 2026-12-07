import assert from "node:assert/strict";
import test from "node:test";
import { getNextVisibleHearingDate } from "./legal-portal";

test("returns the earliest non-past published hearing for the requested case", () => {
  const hearings = [
    { caseId: "case-a", hearingDate: "2026-12-10" },
    { caseId: "case-a", hearingDate: "2026-12-08" },
    { caseId: "case-a", hearingDate: "2026-12-01" },
    { caseId: "case-b", hearingDate: "2026-12-07" },
  ];
  assert.equal(getNextVisibleHearingDate("case-a", hearings, "2026-12-07"), "2026-12-08");
});

test("returns null when the case has no published future hearing", () => {
  const hearings = [{ caseId: "case-a", hearingDate: "2026-12-06" }];
  assert.equal(getNextVisibleHearingDate("case-a", hearings, "2026-12-07"), null);
});
