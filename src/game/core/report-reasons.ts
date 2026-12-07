/**
 * The four reasons a tank can be reported for (decision 132). Nothing else is accepted: no "Other"
 * and no free text anywhere in a report. The ids are what the server stores and the game sends; the
 * labels are the words of the report list. Pure: the game and the server both read it.
 */
export const REPORT_REASONS = [
  'offensive_name_or_note',
  'offensive_drawing',
  'broken_or_unfair',
  'spam_or_copy',
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  offensive_name_or_note: 'Offensive name or note',
  offensive_drawing: 'Offensive drawing',
  broken_or_unfair: 'Broken or unfair tank',
  spam_or_copy: 'Spam or copy',
};

export function isReportReason(value: unknown): value is ReportReason {
  return typeof value === 'string' && (REPORT_REASONS as readonly string[]).includes(value);
}
