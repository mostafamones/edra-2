# Student records

**Home → My records** opens Results and Attendance for the current academy or All academies. The filter inside either screen belongs to that visit. Changing it leaves Home and the other tabs in their original academy context. Home keeps its carousel and scroll position while the records stack is open. The stack covers the tab bar.

Results reads `/api/v1/student/results` over the scoped bearer client for its academy, period and type. Attendance reads `/api/v1/student/attendance` for its academy and period. The server supplies published results, attendance status and totals, and the permitted links. While online access is suspended, the current-year records remain readable. Work and lesson links require active online access and authorization from their own endpoint.

**Today** and **Up next** pass the owning academy and either a session ID or a schedule ID with its exact start time to Attendance. A class without either identifier has no detail action. The class route opens that occurrence, including a planned occurrence when the server authorizes it. An eligible lesson opens above Attendance. **Back to Attendance** returns to the same class. An available result can open its submitted assignment or exam using the existing Work flow. **Back to Results** returns to the same list and filter.

The shared header (`src/features/records/RecordsHeader.tsx`) owns the top safe area and the academy and period pickers. It uses the bundled Hugeicons `school-01`, `calendar-clock`, `arrow-down-01`, `chevron-left`, `arrow-left-02` and `tick-02` at stroke width `1.5`. The shared navigation (`src/features/records/RecordsStack.tsx`) uses the same account, Lesson and Work bindings as Home. Leaving the account or losing the records context clears focused records routes.

## Preview and verification

Open **Developer → Lessons preview → One academy** and use **My records** or the class in **Today**. In **Two academies: units, lessons and Show all**, choose **All academies** on Home, then open either records screen and change its academy filter. Returning to Home should keep All academies selected. In **Suspended academy beside another**, select the suspended academy and open its records. Verify that protected Work and lesson links are unavailable there and that selecting the other academy leaves its active records available.

From Attendance, follow an eligible lesson from a class detail and use Back to Attendance. Check that the same class and its replacement context are still open. Open a submitted item from Results and use Back to Results. Check that the list keeps its filters and position. Verify these transitions, native and system back, the pickers, large text, screen readers and light and dark appearance on iOS and Android.

`npm test` covers the Home targets and the records navigation gates, including the ended-account, suspension and no-current-year cases. `npm run export:verify` requires both production endpoints and records chrome in the iOS and Android bundles and rejects development fixtures. Source checks alone do not verify deployment or on-device presentation.
