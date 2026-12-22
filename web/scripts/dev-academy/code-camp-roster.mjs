// Registered identity overlay for the converted legacy fixture. No passwords or generated contacts in source.
export const codeCampRunId = "aa0f29a1-cb4d-41f2-b44a-57211cc38e8a";
export const codeCampId = "c6c6d388-e7e1-7e94-e2ec-60219c2bc597";

export async function restoreCodeCampRoster(runSql, scenario) {
  const runId = codeCampRunId,
    academy = codeCampId;
  const rows = await runSql(`select a.logical_id, a.phone, p.full_name, x.parent_phone, a.user_id, a.source_run_id
  from edra_private.dev_accounts a join public.profiles p on p.id=a.user_id
  left join public.annual_student_records x on x.id=a.annual_student_record_id and x.academy_id='${academy}'
  where a.run_id='${runId}' and a.state='loaded'`);
  scenario.academy.name = "Code Camp";
  // Use the original 20 student logins plus the shared and online previews, then fill the remaining slots.
  scenario.students[20].accountKey = "account:student:shared-01";
  scenario.students.at(-1).accountKey = "account:student:online-preview";
  const people = [...scenario.students, ...scenario.staff.filter((p) => !p.placeholder)];
  for (const row of rows) {
    const person = people.find((p) => p.accountKey === row.logical_id);
    if (!person || !row.full_name || (person.pattern && !row.parent_phone)) throw Error("Incomplete registry");
    Object.assign(person, { phone: row.phone, displayName: row.full_name });
    if (person.pattern) person.parentPhone = row.parent_phone;
    if (row.source_run_id) Object.assign(person, { sourceUserId: row.user_id, sourceRunId: row.source_run_id });
  }
  if (![28, 286].includes(rows.length) || !scenario.students[20].sourceRunId) throw Error("Unexpected roster");
  return rows;
}
