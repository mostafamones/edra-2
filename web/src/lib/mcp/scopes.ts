
export const scope = "edra:lessons:read";
export const draftScope = "edra:lessons:draft";
export const teachingScope = "edra:teaching:read";
export const attendanceScope = "edra:attendance:write";
export const assessmentsScope = "edra:assessments:read";
export const gradingScope = "edra:assessments:write";
export const concernsScope = "edra:concerns:read";
export const messagingScope = "edra:concerns:write";
export const studentsScope = "edra:students:read";
export const publicationScope = "edra:publication:request";

export const optionalScopes = [
  { scope: draftScope, label: "Create lesson drafts and edit titles and descriptions" },
  { scope: teachingScope, label: "Read schedules, sessions and attendance" },
  { scope: attendanceScope, label: "Start and end sessions, and record attendance" },
  { scope: assessmentsScope, label: "Read assessments, submissions and marks" },
  { scope: gradingScope, label: "Save assignment marks" },
  { scope: concernsScope, label: "Read concerns and notifications" },
  { scope: messagingScope, label: "Send concern messages and manage read status" },
  { scope: studentsScope, label: "Search student records and view enrollment details" },
  { scope: publicationScope, label: "Request approval to publish lessons, attendance or assignment results" },
] as const;

export const scopes: string[] = [scope, ...optionalScopes.map(item => item.scope)];

export const scopeLabels: Record<string, string> = Object.fromEntries([
  [scope, "Read academy and lesson information"],
  ...optionalScopes.map(item => [item.scope, item.label]),
]);

export function selectScopes(requested: string[], allowed: string[]) {
  return [scope, ...optionalScopes.filter(item => requested.includes(item.scope) && allowed.includes(item.scope))
    .filter(item => (item.scope !== attendanceScope || (requested.includes(teachingScope) && allowed.includes(teachingScope)))
      && (item.scope !== gradingScope || (requested.includes(assessmentsScope) && allowed.includes(assessmentsScope)))
      && (item.scope !== messagingScope || (requested.includes(concernsScope) && allowed.includes(concernsScope))))
    .map(item => item.scope)];
}
