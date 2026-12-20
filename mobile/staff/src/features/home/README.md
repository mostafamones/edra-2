# Home

Home replaces Overview as the first tab for the selected academy. Every figure comes from the server; nothing is counted from a first page or invented.

| Part | Source | Opens |
| --- | --- | --- |
| Header | academies, `GET /api/v1/me` | Settings from the picture (start), academy picker (far end; unsaved-marks guard) |
| Recent chats | `GET /api/v1/academies/{id}/concerns?status=ongoing&limit=20` for every academy | The conversation, pushed on Home |
| Live Sessions / Assessments | live sessions, active assignments | The Teaching / Assessments tab; counts only from complete lists |
| Happening now | live sessions, `today` of `/home` | Live: the session. Planned today (not finished, not live): listed only |
| Academy overview | `/home` attendance, students, assignments | Not links (no mobile attendance history or student pages yet) |
| Needs attention | `/home` attention (oldest eight, "Showing n of m") | Finalize attendance: the session. Online submissions: the assignment workspace. Lessons: listed only |
| Students to watch | `/home` watch | Listed only |

- `GET /api/v1/academies/{id}/home` is the web Staff Home projection (`staff_home`): live academy role, academy and open-year isolation, manager-only tasks omitted for instructors, no contact details. Sections the server omits are hidden rather than zero; no open year shows its status. An uncoded 404 means a server without the endpoint.
- The chat row shows the selected academy's chats (its staff room first, named **Staff**) and private chats from the account's other academies, ordered by latest activity (`OtherChats`). Each other academy's inbox is read under its own membership; one that fails adds nothing. A chat opens under its own academy and closes on an academy switch like the others.
- Chat avatars follow the web inbox `Entry`, scaled to 50 pt cells: a private chat shows the other person; others the first two participants as overlapping 33 pt circles (top-start, bottom-end) with a 2 pt background ring; initials when a picture is missing or fails. The academy staff room is one Edra green circle with the academy's icon. Names are centred and wrap to two lines. Unread chats get the green ring and a primary-coloured name; no message previews are read or kept.
- Shortcuts sit on the same elevated tile surface as the sections (charcoal on black in dark mode, white on grouped grey in light), with green icons and counts in secondary text. Text uses the platform font and tracking and scales with Dynamic Type.
- Overview cards port `web/src/modules/home/components/stats.tsx` (`present.ts`): last four Sunday weeks against the four before, latest four marked assignments against the four before, same labels and signed changes. Sparklines use `react-native-svg`: a monotone curve (recharts `type="monotone"`) over a continuous 0.28 → 0 area gradient, masked in from the left as on the web. Typography uses the platform font at the web sizes; Figtree/Poppins are not bundled.
- `AcademyRead` commits only the newest load of the current academy selection; a context change drops the previous academy's data at once; 401 signs out the scope, 403 revalidates academies, a failed refresh keeps the last value.
- Settings has Appearance (System, Light, Dark). The choice is stored on the device and applied with `Appearance.setColorScheme` before the first render.
- Conversations (`ConversationModel`) are owned by the account scope and academy selection they were opened in and close on an academy change. They load the newest 50 messages (earlier on request), record reads, and send text with a `message_id` kept until acknowledged: an uncertain outcome offers Retry (same id, the server treats it as the same message) or Discard; a refused send returns the text to the composer. Attachments are labelled but not opened; reactions, edits, mentions, participants and settlement remain web features.

## Checks

`node --test src/features/home/*.test.ts src/app/*.test.ts`. Native rendering, Liquid Glass, gestures, Dynamic Type, VoiceOver/TalkBack and devices need device validation.
