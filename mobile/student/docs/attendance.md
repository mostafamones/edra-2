# Attendance

Open Attendance from Home → My records, or open a class from Home's class rows. When both academies have in-person records, the picker supports either academy and All academies. Use Last 30 days, Last 90 days or Academic year to change the server range. Tap a status count to filter class history. The chronological timeline labels marks with an icon and an accessibility label. Tap a marker or history row to open the class.

The rate uses the API's attended and expected counts for mandatory attendance. A replacement keeps the absent class and the replacement class as separate records. Class details link both ways and show the original class's made-up and still-missed material. Open an eligible lesson from its material row and go back to return to the same class and scroll position. A suspended academy keeps its own current-year attendance and replacement coverage, shows contact guidance, and withholds protected lesson links.

The read-only service uses the current student bearer token. See the [API contract](../../../web/docs/api/student-attendance.md) for scopes and the mark rules. Refresh keeps the last authorized history or class detail for the same query. A temporary failure shows an inline **Try again** action alongside that data. Changing the account, academy, period, status filter, class, or applicable academy access clears the previous view. Disconnecting an academy or losing its current year closes its class sheet.

A denied request clears that view immediately. HTTP 403 and 404 also recheck the academy list. If the academy list leaves the query scope unchanged, the recheck stops there until an explicit retry or scope change. Attendance is not stored for offline use.

## Synthetic preview

Use a connected Lessons development scenario with both preview academies. In Attendance, open Essay planning or Essay workshop to traverse their two-way replacement link and see the partial coverage. A Newton Academy detail has the Centripetal acceleration lesson link for the round trip. Home's planned physics class opens the same detail surface. The data comes from `src/dev/previewAttendance.ts` and stays on the device.
