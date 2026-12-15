# Academy profile

Staff settings page at `/<slug>/manage/academy` (EDRA-128). See [identity and staff](../../../../docs/product/domains/identity-and-staff.md) → Academy profile and contacts. Schema: migration `20261021161709_academy_profile_contacts.sql`. Database assertions: `supabase/tests/academy_profile.sql` and the Admin case in `supabase/tests/staff_access.sql`.

## Contract

- Editable: name (2–100), icon (one of `ACADEMY_ICON_IDS`), subject (1–60, free text), phone, WhatsApp and the banner: `bannerArtwork` (an id from the bundled library in `src/lib/artwork`) and `bannerColor` (lowercase `#rrggbb`, null for the artwork's own color). The slug, id, creator and timestamps are read-only; the schema rejects them rather than ignoring them, and the slug trigger still blocks direct changes.
- Phone and WhatsApp are independently optional Egyptian mobile numbers stored as `+201[0125]` plus eight digits (`normalizeEgyptianPhone`). Blank clears to null. They may match. They are not verified, not login identities and not messaging configuration, and they are not shown outside this page.
- Owner and Head Admin edit; Admin and Instructor read. The `academies_update_owner_or_head_admin` policy and the column grant (`name, icon, subject, phone, whatsapp, banner_artwork, banner_color`) enforce this for direct table access; `isAcademyProfileEditor` mirrors it for the UI and the action's early exit. `is_academy_manager` is unchanged, so Admin keeps manager authority elsewhere.
- `saveAcademyProfile(slug, expectedUpdatedAt, input)` resolves the membership from the session on every call and writes every field in one UPDATE guarded by `updated_at`. With no returned row it rereads: identical persisted values are a success (lost response or repeat), a newer `updated_at` is a `conflict` carrying the current profile, and anything else is `forbidden`. A committed save is reported even if the router refresh fails.
- The banner is required. Migration `20261222120000_academy_section_artwork.sql` backfilled existing academies (without touching `updated_at`) and a before-insert trigger fills new ones from the subject's English or Arabic keywords, Abstract otherwise, with a stable per-academy pick (`edra_private.default_artwork`). The database checks only the id and color format; a stored id that has left the catalog reads as `FALLBACK_ARTWORK` and the next save stores it.
- The Banner field (`components/banner.tsx`) edits a dialog draft with a live `ProfilePreview`; Done writes it into the form, Cancel drops it. The preview's logo tile uses the banner gradient and shows no contact buttons.
- The form keeps the draft on every failure. On conflict the user chooses "Load latest" or "Keep my edits" (adopts the newer baseline; the next save is deliberate). After a save the action refreshes the server layout and the client refetches memberships, so the header and switcher show the new name and icon.

## Verification limits

The action and validation have unit tests with a mocked Supabase client. SQL assertions cover grants, policies, constraints, atomicity and compare-and-update inside one transaction; there is no separate-session race test for two simultaneous saves.
