/** Family keys live under the academy's students root so student mutations and scope cleanup reach them. */
export const parentReportKeys = {
  root: (academyId: string) => ["students", academyId, "family"] as const,
  preview: (academyId: string, recordId: string) => ["students", academyId, "family", "preview", recordId] as const,
  link: (academyId: string, recordId: string) => ["students", academyId, "family", "link", recordId] as const,
  consent: (academyId: string, recordId: string) => ["students", academyId, "family", "consent", recordId] as const,
  settings: (academyId: string) => ["students", academyId, "family", "settings"] as const,
  messages: (academyId: string) => ["students", academyId, "family", "messages"] as const,
};
