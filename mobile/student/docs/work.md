# Work (M16–19)

The Work tab shares [Home](home.md)'s academy selection, including All academies. Filter assignments and exams by type. Opening a row or following a link from Home or a [lesson](unit-and-lesson.md) carries the owning academy into the same modal. Closing returns to the originating tab. [Exams](exams.md) open on their overview, not in an attempt.

Assignment detail shows availability, instructions and any receipt or released result. Eligible students can claim the editor, confirm takeover, save answers, review and submit. The server owns eligibility, lease, version and receipt. Question numbers survive exclusions. Written Work parts accept uploads in both modes; text mode adds text fields beside the files, and either accepted files or nonblank text completes the part. Switching to text keeps files; leaving text asks before removing the written text. See the [Work API](../../../web/docs/api/student-work.md) and [Written Work contract](../../../web/docs/api/student-written.md).

Question image URLs and expiry stay in memory. Enlarging refreshes a signature with five seconds or less remaining. Missing or failed images show an unavailable state; retry requests a new signature without closing the viewer. Never persist or log signed URLs.

## Development preview

Open **Lessons preview**, choose a connected scenario and select **Work**. `src/dev/previewWork.ts` supplies a 90-question workbook, mixed questions, writing, takeover, submitted work and [exam scenarios](exams.md#development-preview). The action demonstration scenario intercepts lesson actions; use a regular scenario for Work navigation. Preview state is in memory, uploads are simulated and no private images are signed. Preview success does not verify storage or the deployed API.
