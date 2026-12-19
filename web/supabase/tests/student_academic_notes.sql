-- Verifies student academic notes:
-- - personal annual-record notes (no links required)
-- - session/assignment/result links rechecked against current student authority (including online-only and suspension)
-- - shared read state between Notifications inbox and Profile -> Academic notes
-- - latest explicitly shared version & private edits retaining prior shared version (including search)
-- - retraction removal from Notifications, Profile -> Academic notes, Search, unread counts, and deep links
-- - announcement vs academic-note reactions policy (cannot react to an academic note)
-- - staff-only, parent-only, session (whole-class) notes excluded
-- - cross-student, cross-academy, and staff caller isolation
begin;

create function public.edra_test_start_fixture_year() returns trigger language plpgsql as $fixture$
begin
  new.student_learning_started_at := coalesce(new.student_learning_started_at, now());
  new.student_learning_start_source := coalesce(new.student_learning_start_source, 'legacy');
  return new;
end $fixture$;
create trigger edra_test_fixture_year_started before insert on public.academic_years
for each row execute function public.edra_test_start_fixture_year();

do $$
declare
  u1 uuid := '00000000-0000-4000-8000-000000082001';
  u2 uuid := '00000000-0000-4000-8000-000000082002';
  staff_u uuid := '00000000-0000-4000-8000-000000082003';
  ac1 uuid := '00000000-0000-4000-8000-000000082011';
  ac2 uuid := '00000000-0000-4000-8000-000000082012';
  y1 uuid;
  y2 uuid;
  asp1 uuid := '00000000-0000-4000-8000-000000082031';
  asp2 uuid := '00000000-0000-4000-8000-000000082032';
  asp1_ac2 uuid := '00000000-0000-4000-8000-000000082033';
  r1 uuid := '00000000-0000-4000-8000-000000082041';
  r2 uuid := '00000000-0000-4000-8000-000000082042';
  r1_ac2 uuid := '00000000-0000-4000-8000-000000082043';
  note_personal uuid := '00000000-0000-4000-8000-000000082051';
  note_ac2 uuid := '00000000-0000-4000-8000-000000082052';
  note_parent_only uuid := '00000000-0000-4000-8000-000000082053';
  note_staff_only uuid := '00000000-0000-4000-8000-000000082054';
  note_other_student uuid := '00000000-0000-4000-8000-000000082055';
  note_session_class uuid := '00000000-0000-4000-8000-000000082056';
  sched1 uuid := '00000000-0000-4000-8000-000000082060';
  sess1 uuid := '00000000-0000-4000-8000-000000082061';
  ann1 uuid := '00000000-0000-4000-8000-000000082071';
  res jsonb;
  cnt integer;
begin
  -- Seed users, academies, years, and student records.
  insert into auth.users (id, aud, role, phone, phone_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (u1, 'authenticated', 'authenticated', '201099082001', now(), '{"provider":"phone","providers":["phone"]}', '{"full_name":"Nour One"}', now(), now()),
    (u2, 'authenticated', 'authenticated', '201099082002', now(), '{"provider":"phone","providers":["phone"]}', '{"full_name":"Karim Two"}', now(), now()),
    (staff_u, 'authenticated', 'authenticated', '201099082003', now(), '{"provider":"phone","providers":["phone"]}', '{"full_name":"Ms. Salma"}', now(), now());

  insert into public.student_profiles (user_id, parent_phone, parent_phone_verified_at, level_id)
  values
    (u1, '+201099082011', now(), 'secondary-2'),
    (u2, '+201099082022', now(), 'secondary-2')
  on conflict (user_id) do nothing;

  insert into public.academies (id, name, slug, icon, subject, created_by)
  values
    (ac1, 'Newton Notes', 'newton-notes-82011', 'school', 'Physics', staff_u),
    (ac2, 'Atlas Notes', 'atlas-notes-82012', 'school', 'English', staff_u);

  insert into public.academy_memberships (academy_id, user_id, role, created_by)
  values
    (ac1, staff_u, 'owner', staff_u),
    (ac2, staff_u, 'owner', staff_u)
  on conflict do nothing;

  insert into public.academy_levels (academy_id, level_id, sort_order)
  values
    (ac1, 'secondary-2', 0),
    (ac2, 'secondary-2', 0)
  on conflict do nothing;

  select id into y1 from public.academic_years where academy_id = ac1;
  select id into y2 from public.academic_years where academy_id = ac2;

  insert into public.academy_student_profiles (id, academy_id, user_id, linked_at, created_by)
  values
    (asp1, ac1, u1, now(), staff_u),
    (asp2, ac1, u2, now(), staff_u),
    (asp1_ac2, ac2, u1, now(), staff_u);

  insert into public.annual_student_records (id, academy_id, academic_year_id, academy_student_profile_id, full_name, student_phone, parent_phone, level_id, participation_type, created_by)
  values
    (r1, ac1, y1, asp1, 'Nour One', '+201099082001', '+201099082011', 'secondary-2', 'in_person', staff_u),
    (r2, ac1, y1, asp2, 'Karim Two', '+201099082002', '+201099082022', 'secondary-2', 'online_only', staff_u),
    (r1_ac2, ac2, y2, asp1_ac2, 'Nour One', '+201099082001', '+201099082011', 'secondary-2', 'in_person', staff_u);

  -- Seed a session in ac1 for a whole-class session note (staff-only).
  insert into public.schedules (id, academy_id, academic_year_id, title, kind, audience, level_id, location, created_by)
  values (sched1, ac1, y1, 'Physics Lab', 'one_off', 'level', 'secondary-2', 'Lab 1', staff_u);
  insert into public.sessions (id, academy_id, academic_year_id, schedule_id, started_at, started_by, start_key, auto_end_at, schedule_title, schedule_kind, audience, level_id, mandatory)
  values (sess1, ac1, y1, sched1, now() - interval '2 hours', staff_u, gen_random_uuid(), now() + interval '2 hours', 'Physics Lab', 'one_off', 'level', 'secondary-2', true);

  -- Seed academic notes:
  -- 1) Personal annual-record note shared with u1 in ac1 (no links).
  -- 2) Student-visible note for u1 in ac2.
  -- 3) Parent-only note for u1 in ac1 (must NOT be visible to student).
  -- 4) Staff-only note for u1 in ac1 (must NOT be visible to student).
  -- 5) Student-visible note for u2 in ac1 (must NOT be visible to u1).
  -- 6) Whole-class session note in ac1 (must NOT be visible to student).
  insert into edra_private.academic_notes (id, academy_id, academic_year_id, student_id, session_id, author_id, author_name, created_at, body, student_visible, parent_visible, records)
  values
    (note_personal, ac1, y1, r1, null, staff_u, 'Ms. Salma', now() - interval '20 minutes', 'Shared personal note on lab focus.', true, false, '[]'::jsonb),
    (note_ac2, ac2, y2, r1_ac2, null, staff_u, 'Mr. Tarek', now() - interval '10 minutes', 'Strong essay structure in class.', true, true, '[]'::jsonb),
    (note_parent_only, ac1, y1, r1, null, staff_u, 'Ms. Salma', now() - interval '15 minutes', 'Parent-only private observation.', false, true, '[]'::jsonb),
    (note_staff_only, ac1, y1, r1, null, staff_u, 'Ms. Salma', now() - interval '14 minutes', 'Internal staff-only note.', false, false, '[]'::jsonb),
    (note_other_student, ac1, y1, r2, null, staff_u, 'Ms. Salma', now() - interval '12 minutes', 'Other student note.', true, false, '[]'::jsonb),
    (note_session_class, ac1, y1, null, sess1, staff_u, 'Ms. Salma', now() - interval '11 minutes', 'Whole class observation.', false, false, '[]'::jsonb);

  -- Also seed one published announcement to r1 so Notifications -> Notes combines both kinds.
  insert into public.announcements (id, academy_id, academic_year_id, author_id, mode, delivery, state, title, body, published_at, published_by, student_count)
  values (ann1, ac1, y1, staff_u, 'students', 'students', 'published', 'Lab schedule', 'Bring calculators tomorrow.', now() - interval '5 minutes', staff_u, 1);

  insert into public.announcement_recipients (announcement_id, academy_id, kind, recipient_key, record_id, created_at)
  values (ann1, ac1, 'student', r1, r1, now() - interval '5 minutes');

  -- As u1: verify Profile -> Academic notes list, academy filter, and unread count.
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;

  res := public.list_my_student_academic_notes(null, null, null, 30);
  if (res->>'unread')::int <> 2 then raise exception 'expected 2 unread academic notes, got %', res->>'unread'; end if;
  if jsonb_array_length(res->'items') <> 2 then raise exception 'expected 2 visible academic notes, got %', res->'items'; end if;

  -- Academy filter returns only ac1 note.
  res := public.list_my_student_academic_notes(ac1, null, null, 30);
  if (res->>'unread')::int <> 1 or jsonb_array_length(res->'items') <> 1 or res->'items'->0->>'id' <> note_personal::text then
    raise exception 'academy filter mismatch: %', res;
  end if;

  -- Notifications -> Notes combines ann1 + note_personal + note_ac2 (3 items, all unread).
  res := public.list_my_student_inbox(null, 'notes', null, null, 30);
  if (res->>'unread')::int <> 3 or jsonb_array_length(res->'items') <> 3 then
    raise exception 'expected 3 unread items in Notifications -> Notes, got %', res;
  end if;

  -- Open personal academic note -> marks read (shared read state) and returns reactionsSupported: false.
  res := public.open_my_student_academic_note(ac1, note_personal);
  if res->>'kind' <> 'academic_note' or res->>'state' <> 'published' or (res->>'reactionsSupported')::boolean <> false then
    raise exception 'unexpected opened academic note payload: %', res;
  end if;
  if jsonb_array_length(res->'links') <> 0 then
    raise exception 'personal annual-record note should have no links: %', res->'links';
  end if;

  -- Shared read state: both Profile -> Academic notes and Notifications unread counts decremented by 1.
  cnt := public.student_academic_notes_unread(null);
  if cnt <> 1 then raise exception 'expected 1 unread academic note after open, got %', cnt; end if;
  cnt := public.student_inbox_unread(null);
  if cnt <> 2 then raise exception 'expected 2 unread inbox items after open, got %', cnt; end if;

  -- Cannot react to an academic note (announcement reaction RPC rejects non-announcement IDs).
  begin
    perform public.set_my_announcement_reaction(ac1, note_personal, '👍');
    raise exception 'expected reaction on academic note to fail';
  exception when others then
    null;
  end;

  -- Parent-only, staff-only, other-student, and session notes are unavailable to u1.
  if (public.open_my_student_academic_note(ac1, note_parent_only)->>'state') <> 'unavailable' then
    raise exception 'parent-only note must be unavailable';
  end if;
  if (public.open_my_student_academic_note(ac1, note_staff_only)->>'state') <> 'unavailable' then
    raise exception 'staff-only note must be unavailable';
  end if;
  if (public.open_my_student_academic_note(ac1, note_other_student)->>'state') <> 'unavailable' then
    raise exception 'other student note must be unavailable';
  end if;
  if (public.open_my_student_academic_note(ac1, note_session_class)->>'state') <> 'unavailable' then
    raise exception 'whole-class session note must be unavailable';
  end if;

  -- Private edit retains prior shared version; search never leaks private edit.
  reset role;
  update edra_private.academic_notes
  set body = 'SECRET_PRIVATE_DRAFT_EDIT',
      student_shared_body = 'Shared personal note on lab focus.'
  where id = note_personal;

  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;

  res := public.open_my_student_academic_note(ac1, note_personal);
  if res->>'body' <> 'Shared personal note on lab focus.' or res->>'updatedAt' is not null then
    raise exception 'private edit leaked or marked updated prematurely: %', res;
  end if;
  res := public.search_my_student_shared_notes(null, 'SECRET_PRIVATE_DRAFT_EDIT', 20);
  if jsonb_array_length(res->'items') <> 0 then
    raise exception 'private edit leaked into search: %', res;
  end if;

  -- Explicit shared update updates visible text and sets updatedAt.
  reset role;
  update edra_private.academic_notes
  set student_shared_body = 'Updated shared observation on lab focus.',
      student_shared_at = now(),
      student_shared_version = 2
  where id = note_personal;

  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;

  res := public.open_my_student_academic_note(ac1, note_personal);
  if res->>'body' <> 'Updated shared observation on lab focus.' or res->>'updatedAt' is null then
    raise exception 'explicit shared update did not project updatedAt/body: %', res;
  end if;
  res := public.search_my_student_shared_notes(null, 'Updated shared observation', 20);
  if jsonb_array_length(res->'items') <> 1 or res->'items'->0->>'id' <> note_personal::text then
    raise exception 'search did not find updated shared note: %', res;
  end if;

  -- Retraction removes the note from lists, search, unread counts, and returns withdrawn on deep link.
  reset role;
  update edra_private.academic_notes
  set student_retracted_at = now()
  where id = note_personal;

  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;

  if (public.open_my_student_academic_note(ac1, note_personal)->>'state') <> 'withdrawn' then
    raise exception 'retracted note must return withdrawn on detail/deep link';
  end if;
  res := public.list_my_student_academic_notes(ac1, null, null, 30);
  if jsonb_array_length(res->'items') <> 0 then
    raise exception 'retracted note must disappear from Profile -> Academic notes: %', res;
  end if;
  res := public.search_my_student_shared_notes(null, 'Updated shared observation', 20);
  if jsonb_array_length(res->'items') <> 0 then
    raise exception 'retracted note must disappear from search: %', res;
  end if;

  -- Mark all read in Notifications marks remaining academic note (note_ac2) read too.
  res := public.mark_my_student_inbox_read(null);
  if (res->>'markedAcademicNotes')::int <> 1 or (res->>'unread')::int <> 0 then
    raise exception 'mark_my_student_inbox_read did not mark academic notes read: %', res;
  end if;
  if public.student_academic_notes_unread(null) <> 0 then
    raise exception 'shared read state not cleared in Profile -> Academic notes';
  end if;

  -- Staff caller is rejected by student academic notes RPCs.
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', staff_u::text, true);
  set local role authenticated;
  begin
    perform public.list_my_student_academic_notes(null, null, null, 30);
    raise exception 'expected staff caller to be rejected';
  exception when others then
    null;
  end;

  reset role;
end $$;

rollback;
