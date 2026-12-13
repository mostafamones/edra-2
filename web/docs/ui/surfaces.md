# Choose the closest Edra surface

Use the row that matches where the user is working. Open its image and the source of the surrounding component. If two references conflict, prefer the user's current direction and the example with the same task and space constraints. Check the latest code before copying a detail. Assessment examples link to the captured revision because tab names and editor controls vary across branches.

| User task | Visual reference | Start in the implementation |
| --- | --- | --- |
| Identify a record without leaving a sheet | [Student mini card](examples/student-mini.png) and [assessment mini card with labels](examples/overview.png) | [StudentCard](../../src/modules/students/records/components/student-card.tsx) inside [StudentSheet](../../src/modules/students/records/components/student-sheet.tsx), [LessonDetailsCard](../../src/modules/content/components/lesson-card.tsx), [AssessmentSummary](https://github.com/mostafamones/edra-2/blob/e7ded83043915041f358c1fb1027bc9504906a04/web/src/modules/assessments/components/summary.tsx) |
| Inspect or manage one record | [Student record header](examples/student-record.png) | [Student details](../../src/modules/students/records/components/details-page.tsx), [session details](../../src/modules/sessions/components/details-page.tsx), [assessment record](https://github.com/mostafamones/edra-2/blob/e7ded83043915041f358c1fb1027bc9504906a04/web/src/modules/assessments/components/record.tsx) |
| Scan many records and act on one | [Staff list](examples/list.png) | [Table](https://github.com/mostafamones/edra-2/blob/e7ded83043915041f358c1fb1027bc9504906a04/web/src/modules/assessments/components/table.tsx), [row actions](https://github.com/mostafamones/edra-2/blob/e7ded83043915041f358c1fb1027bc9504906a04/web/src/modules/assessments/components/menu.tsx), [header filters](https://github.com/mostafamones/edra-2/blob/e7ded83043915041f358c1fb1027bc9504906a04/web/src/modules/assessments/components/toolbar.tsx) |
| Work on one selected object | [Selected material](examples/material.png) and [its contextual actions](examples/action-bar.png) | [Material](../../src/modules/content/components/material.tsx), [selection bar](../../src/modules/content/components/bar.tsx), [editor](../../src/modules/content/components/editor.tsx) |
| Confirm a consequential action | [Archive dialog](examples/confirm.png) | [Lifecycle dialog](https://github.com/mostafamones/edra-2/blob/e7ded83043915041f358c1fb1027bc9504906a04/web/src/modules/assessments/components/lifecycle.tsx), [alert dialog foundation](../../src/components/ui/alert-dialog.tsx) |

## Same record, different job

**Sheet.** Keep enough identity to decide what to open. Place status and the compact labels action beside the title. Keep the route to the record visible. Small inline icons and muted values wrap as a group. The examples use a border card, `p-4`, `gap-2.5` and 16 px icons. Leave room for the rest of the tab. Check long titles and several labels together.

![Compact assessment identity with title, status, labels and a single line of facts](examples/overview.png)

**Page.** The user has chosen the record. A larger heading, primary actions, expanded labels and a grid of icon-backed facts can now earn the space. Preserve domain differences such as dates and permissions. The student fixture below omits the label control.

![Full student record header with actions and two columns of contact and enrollment facts](examples/student-record.png)

## Distinguish similar controls

- A part chevron in the [outline](https://github.com/mostafamones/edra-2/blob/e7ded83043915041f358c1fb1027bc9504906a04/web/src/components/shared/assessment/parts-list.tsx) expands question rows. The chevron in the [question card](https://github.com/mostafamones/edra-2/blob/e7ded83043915041f358c1fb1027bc9504906a04/web/src/components/shared/assessment/part-frame.tsx) opens settings. For a sidebar change, test the sidebar and confirm settings still opens. [Regression example](https://github.com/mostafamones/edra-2/blob/e7ded83043915041f358c1fb1027bc9504906a04/web/src/components/shared/assessment/outline.test.tsx).
- A question in the [sheet](https://github.com/mostafamones/edra-2/blob/e7ded83043915041f358c1fb1027bc9504906a04/web/src/modules/assessments/components/questions.tsx) supports inspection. The [editor](https://github.com/mostafamones/edra-2/blob/e7ded83043915041f358c1fb1027bc9504906a04/web/src/components/shared/assessment/shell.tsx) owns authoring. Preserve the target question when navigating, the draft when returning, and the sheet's exit guard.
- A record's permanent actions, a row menu, and the [selected object's actions](examples/action-bar.png) have different lifetimes. After a selection change, ensure actions affect the new object and stale actions disappear. Test keyboard operation and the last row behind any fixed toolbar.

## Evidence and upkeep

These are illustrative dark-theme crops from revision `e7ded830`, captured 2026-12-13. They show production component markup from synthetic [student](../../src/modules/students/records/components/details-page.test.tsx), [assessment](https://github.com/mostafamones/edra-2/blob/e7ded83043915041f358c1fb1027bc9504906a04/web/src/modules/assessments/components/page.test.tsx) and [content](../../src/modules/content/components/editor.test.tsx) tests, rendered in Chromium with the built app CSS and fonts. Test doubles supply data and some controls. The list uses a fixed clock. The toolbar and dialog are isolated from their viewport positioning. The crops show hierarchy and density only. They do not establish live behavior, mobile fit or owner approval.

To update an example, use the same synthetic state with the current component and matching theme. Capture only the relevant area. Check the image for misleading fixture states, sensitive information and clipping, then update the source, revision and limitations here. Keep new examples small and purposeful. Follow the [reference lifecycle](references.md#reference-lifecycle) before treating any image as a regression baseline.
