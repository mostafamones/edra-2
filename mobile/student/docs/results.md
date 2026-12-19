# Student Results

Open Results under My records on Home. The academy and assessment-type filters apply to the list and the server's published average. The period menu offers the last 30 days, last 90 days and each selected academy's current academic year. [Results API](../../../web/docs/api/student-results.md)

The chart uses the actual first-publication time for each official score and the latest announced total. It marks each observation, joins consecutive observations with a smooth curve kept within their score range, and ends at the last observation. Screen-reader users can read each title, date, total and percentage in Recent results. Pending marking appears as Awaiting result and contributes no score. Corrected scores show the correction date in the same record.

Tap an item for its result or receipt detail. A current, authorized Work link opens the existing assessment screen, which rechecks access and exam review release. Returning preserves the Results filters and list position. With an academy suspension, the current-year official record stays available as a read-only detail with contact guidance.

The development fixture `createPreviewResults()` exercises a trend, corrected result, pending exam, released and locked review, and cross-academy filtering. The joining and lesson previews can pass their connection snapshot so the same fixture follows suspension and changes in connected academies. It uses simulated records with no database access.

Run from `mobile/student`:

```sh
node --test src/api/results.test.ts src/features/results/results.test.ts
npm run typecheck
```
