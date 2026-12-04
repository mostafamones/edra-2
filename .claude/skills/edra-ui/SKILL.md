---
name: edra-ui
description: Build and review Edra web UI using the current public home and Pricing, staff Home, Calendar and teaching workflows, management, Concerns, record sheets, content and Question Bank. Use for new pages, UI changes, and visual reviews.
---

Read `web/docs/ui/README.md`, choose the closest family in `web/docs/ui/patterns.md`, and inspect its source and tests. Read `web/docs/ui/data.md` for reads/writes and `web/docs/ui/record-design.md` for staff detail pages. Paths are relative to the checkout root.

Start from the user's next action. Use the public marketing shell for public routes, the staff dashboard for daily operational work, and the corresponding existing app shell for other signed-in screens. Carry forward action placement, density and responsive behavior from the chosen family. Compare two compositions briefly for a new family. Use merged code as an implementation reference and owner-reviewed examples for visual calibration.

For contextual staff work, reuse the owning sheet and its direct tab entry points. Keep the dedicated record or editor reachable. Review commands that change academic state in their owning workflow, including attendance finalization and Question Bank import.

Compose existing shadcn foundations with Edra tokens, semantic colors and Hugeicons at stroke width 1.5 for app UI. Keep copy functional and put table empty states outside the table. Apply optional frontend-design critique within this system. For Home/Calendar-style loading and entrances, use the existing delayed skeleton and motion patterns in the guide, including reduced-motion behavior.

Implement real actions and state transitions. Preserve tenant and identity authority, cached data and targeted invalidation. Follow `web/docs/ui/verification.md` and review the complete journey in the owner's running app. Record verified states and any visual checks still pending.
