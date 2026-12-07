export type VisibleHearingDate = {
  caseId: string;
  hearingDate: string;
};

/**
 * Returns only a hearing date already selected for publication to the portal.
 * The caller must fetch hearings belonging to published cases and marked visible.
 */
export function getNextVisibleHearingDate(
  caseId: string,
  hearings: readonly VisibleHearingDate[],
  today: string,
): string | null {
  let nextDate: string | null = null;
  for (const hearing of hearings) {
    if (hearing.caseId !== caseId || hearing.hearingDate < today) continue;
    if (nextDate === null || hearing.hearingDate < nextDate) nextDate = hearing.hearingDate;
  }
  return nextDate;
}
