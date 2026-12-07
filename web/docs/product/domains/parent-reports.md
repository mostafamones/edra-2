# Edra — parent reports

Working draft, 2026-10-11. The release scope, screen priorities and link availability below were confirmed by the owner on 2026-12-04. Other details retain their existing review status.

Parent reports give families a clear view of a student's participation and academic performance within an academy and academic year. The first release brings together finalized attendance, replacement attendance, announced assessment results and published lesson completion.

The first family release includes the responsive web report and academic WhatsApp notifications. Notes are deferred. The report is a simplified version of staff student details, designed to be fully usable on phones. It prioritizes the latest official activity and cumulative progress across the designated academic year. Show year-to-date attendance, separate exam and assignment averages, published lesson completion, recent trends and individual results. [Report metrics](report-metrics.md) describes the calculations.

Replacement attendance shows how missed material was recovered while retaining the original absence. Corrections update the official view after attendance is finalized again or revised results are announced; saving private edits does not change the parent's report.

### Report links and permissions

A parent accesses the report through a secret link without creating an Edra account. Each link grants access to one student's report for one academy and academic year. A parent with several children may hold separate links for each child; one link does not expose siblings or other academy records.

Owners, Head Admins and Admins generate, copy, regenerate and revoke report links. Regeneration immediately invalidates the previous link. All staff, including Instructors, can preview the report through their authorized staff access; Instructors cannot reveal or manage the secret link.

Archiving the student record or closing its academic year disables parent report access. Restoring an archived record in an open year makes its existing link usable again if it is still current and unrevoked. A link always belongs to its original annual record. Student online suspension leaves parent report access available. Parent-link revocation is a separate action. Historical academic records remain preserved independently of whether a link remains available.

The first report exposes only official academic information and the approved learning completion summary. Draft marks, unfinished attempts and message-provider diagnostics stay private. Parent-visible notes belong to a future release.

Evidence: existing parent glossary/scope, PAR invariants, permission matrix and Linear EDRA-167. No runtime or cloud verification.
