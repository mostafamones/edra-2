# Search menu commands

Every slash command in the search menu and how it behaves today. To request a change, tick **Needs update** under the command and write what you want in **Change**. Add a new command as a new section using the same layout.

## Shared behaviour

- **Opening the menu:** Recent comes first, then Suggested (ordered by your use), then Commands, Pages and Account. Commands leaves out anything already shown in Suggested.
- **Starting a command:** typing `/` filters commands. Any text after the command name fills the first argument, and `name: value` fills a named one, e.g. `/suspend student Ahmed reason: fees`.
- **Text arguments** (name, phone, title, reason): use only the input, with no result list. Enter or Tab confirms. Tab on an empty optional argument skips it.
- **Choice arguments:** pick a row with Enter, Tab or a click. In a list that allows several picks, Enter or a click adds or removes the highlighted row, and Tab moves on.
- **Going back:** Backspace on an empty input, Shift+Tab or Previous reopens the earlier argument. On the first argument they cancel the command. Esc or Back returns to search.
- **Chips:** filled arguments stay as chips above the input. Click one to change it.
- **Running:** commands that change data (create, move, suspend) wait for Enter or Run once every argument is filled. Commands that only open something (/concern, /mark, /attendance) run as soon as the last argument is filled. Errors appear under the input, and the argument they belong to reopens.
- **Footer:** every key hint is also a button that does the same thing.

## /create

- **Who:** anyone who can create at least one of the types below.
- **Arguments:** type (student, group or schedule, as allowed for your role). Typing it straight away works too: `/create group`, `/create sched`.
- **Behaviour:** picking the type continues as that type's command below. Backspace on its first argument returns to the type.
- **Needs update:** [ ]
- **Change:**

### /create student

- **Who:** roles that can add students.
- **Arguments:** name, student phone, parent phone, level, track (only when the level has tracks), group (optional, filtered to the level), type.
- **Behaviour:** adds the student to the open academic year, then shows a toast with an Open action.
- **Needs update:** [ ]
- **Change:**

### /create group

- **Who:** academy managers.
- **Arguments:** name (at least 2 characters), level, track (optional, only when the level has tracks; includes "All tracks").
- **Behaviour:** creates the group with no capacity or notes, then shows a toast that opens the groups panel on Students.
- **Needs update:** [ ]
- **Change:**

### /create schedule

- **Who:** managers create weekly or one-off schedules; instructors create one-offs only.
- **Arguments:** name, kind (Weekly or One-off; skipped when only one is allowed), for (a group, a level, or a level's track), days (weekly; several), date (one-off; `5/12`, `2026-12-05`, `today`, `tomorrow`), start time, end time (`4`, `4:30`, `16:30`; 1–6 without am/pm read as afternoon), location (optional).
- **Behaviour:** creates the schedule with attendance marked mandatory, every chosen day at the same time (one-off: one session), then shows a toast that opens Sessions. Different times per day, several one-off dates, or optional attendance still need the Sessions page.
- **Needs update:** [ ]
- **Change:**

## /move

- **Who:** roles that can change student groups.
- **Arguments:** student, group (groups for that student's level and track, plus Unassigned).
- **Behaviour:** moves the student to the chosen group, or removes them from their group, then shows a toast.
- **Needs update:** [ ]
- **Change:**

## /suspend

- **Who:** anyone who can use at least one of the types below.
- **Arguments:** one pick from three sections: Type (student, instructor), Instructors and Students (the best matches as you type, a few per section).
- **Behaviour:** picking a type continues as that type's command below; picking a person continues with them already filled in. Typing the type straight away works too: `/suspend stud`. Backspace on the next step's first argument returns here.
- **Needs update:** [ ]
- **Change:**

### /suspend student

- **Who:** roles that can manage student suspension.
- **Arguments:** student, reason (optional).
- **Behaviour:** uses the same check and suspend steps as the students table. It refuses a student who is already suspended, and refreshes the student views afterwards.
- **Needs update:** [ ]
- **Change:**

### /suspend instructor

- **Who:** staff who can manage instructors, using the team page's rule.
- **Arguments:** instructor (only instructors you may manage who aren't already suspended).
- **Behaviour:** suspends the instructor and refreshes the team list.
- **Needs update:** [ ]
- **Change:**

## /message

- **Who:** staff in an academy. Aliases: `/msg`, `/dm`.
- **Arguments:** staff member, message (1 to 2,000 characters).
- **Behaviour:** sends a direct message to that staff member as soon as the message is entered (with no confirmation step and without opening the concerns panel), creating or reusing the private chat across shared academies, then shows a toast.
- **Needs update:** [ ]
- **Change:**

## /concern

- **Who:** academy managers (the only role that can start concerns).
- **Arguments:** title (1 to 120 characters), people (several, or Everyone).
- **Behaviour:** closes the menu and opens the concerns panel on the first-message box, with the title and people filled in. Nothing is created until that message is sent.
- **Needs update:** [ ]
- **Change:**

## /restore

- **Who:** anyone who can restore at least one of the types below.
- **Arguments:** one pick from Type (student, instructor), Instructors and Students.
- **Behaviour:** picking the type or person continues as `/restore student` or `/restore instructor` to unsuspend online access.
- **Needs update:** [ ]
- **Change:**

## /end

- **Who:** staff in an academy. It only appears while a session is live.
- **Arguments:** session (skipped when only one session is live).
- **Behaviour:** waits for Enter, ends the live session, refreshes session lists, and shows a toast.
- **Needs update:** [ ]
- **Change:**

## /present

- **Who:** staff in an academy. It only appears while a session is live.
- **Arguments:** session (skipped when only one session is live), student.
- **Behaviour:** waits for Enter, checks the student in to the live session, and shows a toast.
- **Needs update:** [ ]
- **Change:**

## /invite

- **Who:** academy staff can copy the student link. Owners, Head Admins and Admins can invite instructors.
- **Arguments:** `students` or `instructor`. Instructor invitations also require a phone number.
- **Behaviour:** `/invite students` copies the active student invite link if one is available. `/invite instructor` asks for confirmation, creates the instructor invitation, and shows a toast that opens Team.
- **Needs update:** [ ]
- **Change:**

## /start

- **Who:** staff in an academy.
- **Arguments:** the existing start-session steps.
- **Behaviour:** runs the same start-session flow as the Start session action.
- **Needs update:** [ ]
- **Change:**

## /attendance

- **Who:** staff in an academy. It only appears while a session is live.
- **Arguments:** session. It's skipped when only one session is live.
- **Behaviour:** opens that session's attendance page.
- **Limit:** it only reads the first page of live sessions.
- **Needs update:** [ ]
- **Change:**

## /mark

- **Who:** staff in an academy.
- **Arguments:** assessment (assignments and exams, labelled by type).
- **Behaviour:** closes the menu and opens the `AssessmentSheet` on its Mark tab, over the current page. Its Summary tab's View all opens the assessment workspace.
- **Limits:** it only lists the newest 96 assessments in the open year. Navigating to another page closes the sheet.
- **Needs update:** [ ]
- **Change:**

## /role

- **Who:** Owners and Head Admins.
- **Arguments:** member (only members whose role you may change), role (the roles your authority covers, other than their current one).
- **Behaviour:** waits for Enter, changes the role with the team page's action, and refreshes the team list.
- **Needs update:** [ ]
- **Change:**

## /academy

- **Who:** staff with another academy to switch to (not shown in the student portal).
- **Arguments:** none; `/academy 2` switches straight to the second academy in the switcher.
- **Behaviour:** opens the academy switcher. Its first ten academies show 1–9 and 0, and pressing the number switches at once.
- **Needs update:** [ ]
- **Change:**

## /publish

- **Who:** content managers.
- **Arguments:** lesson (published lessons in an open year with unpublished changes).
- **Behaviour:** after the lesson is chosen, shows what publishing would release (the working draft against the live version), then waits for Enter and publishes the changes, as "Publish changes" in the library does. A lesson that was never published still needs its first publication in the editor.
- **Needs update:** [ ]
- **Change:**

## /access

- **Who:** staff; Revoke is offered to managers only.
- **Arguments:** student, lesson (published lessons in an open year for the student's level and track), action (Grant or Revoke), reason (Revoke only).
- **Behaviour:** waits for Enter. Grant gives the lesson's default access period, or extends it as the lesson's access panel does; Revoke needs active access. Both read the student's current access first, so the server checks against what is live.
- **Needs update:** [ ]
- **Change:**

## /coupon

- **Who:** staff who can see coupons.
- **Arguments:** coupon type (the open year's academy-wide types).
- **Behaviour:** runs as soon as the type is chosen: copies one unused code of that type and shows it. Codes this browser already copied are skipped, so running it again gives another one.
- **Limits:** it looks through the newest 100 batches. Another staff member, or another browser, could copy the same unused code.
- **Needs update:** [ ]
- **Change:**

## /generate

- **Who:** anyone who can generate at least one of the types below.
- **Arguments:** type (coupons; student codes when the academy has codes on). Typing it straight away works too: `/generate stud`.
- **Behaviour:** picking the type continues as that type's command below. Backspace on its first argument returns to the type.
- **Needs update:** [ ]
- **Change:**

### /generate coupons

- **Who:** staff who can generate coupons.
- **Arguments:** coupon type, count (1 to 1,000).
- **Behaviour:** runs as soon as the count is entered: generates the batch, copies every code (one per line) and shows a toast that opens Coupons.
- **Needs update:** [ ]
- **Change:**

### /generate student codes

- **Who:** managers, in academies with student codes on.
- **Arguments:** for (all students, a level, or a group).
- **Behaviour:** shows how many students need a code, with example codes, and anything blocking it (a level without a format, a format out of numbers). Enter generates exactly that reviewed summary with the default numbering; a change in between is rejected as stale. Start number, step and odd/even still need the codes page.
- **Needs update:** [ ]
- **Change:**
