/**
 * The linked record line under a sheet title (docs/staff-ui.md, Sheet identity): the record's name, or null when it
 * is empty or already part of the title, so a name is never repeated.
 */
export function linkedRecordLine(title: string, name: string | null | undefined): string | null {
  const line = name?.trim() ?? ''
  if (line === '') return null
  return title.toLocaleLowerCase().includes(line.toLocaleLowerCase()) ? null : line
}
