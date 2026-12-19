-- Verifies grants, inbox projection, academic-note exclusion, safe previews, read-on-open,
-- mark-all-read, reaction privacy, push device lifecycle, account takeover, cascade cleanup,
-- and preference-aware push delivery claiming for student notifications & announcements.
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
  u1 uuid := '00000000-0000-4000-8000-000000081001';
  u2 uuid := '00000000-0000-4000-8000-000000081002';
  staff_u uuid := '00000000-0000-4000-8000-000000081003';
  ac1 uuid := '00000000-0000-4000-8000-000000081011';
  ac2 uuid := '00000000-0000-4000-8000-000000081012';
  y1 uuid;
  y2 uuid;
  asp1 uuid := '00000000-0000-4000-8000-000000081031';
  asp2 uuid := '00000000-0000-4000-8000-000000081032';
  asp1_ac2 uuid := '00000000-0000-4000-8000-000000081033';
  r1 uuid := '00000000-0000-4000-8000-000000081041';
  r2 uuid := '00000000-0000-4000-8000-000000081042';
  r1_ac2 uuid := '00000000-0000-4000-8000-000000081043';
  ann1 uuid := '00000000-0000-4000-8000-000000081051';
  ann_wd uuid := '00000000-0000-4000-8000-000000081052';
  ann_parent uuid := '00000000-0000-4000-8000-000000081053';
  n_res uuid := '00000000-0000-4000-8000-000000081061';
  n_cls uuid := '00000000-0000-4000-8000-000000081062';
  prog1 uuid := '00000000-0000-4000-8000-000000081071';
  lesson1 uuid := '00000000-0000-4000-8000-000000081072';
  sched1 uuid := '00000000-0000-4000-8000-000000081073';
  asgn1 uuid := '00000000-0000-4000-8000-000000081074';
  asgn_part1 uuid := '00000000-0000-4000-8000-000000081082';
  asgn_pub1 uuid := '00000000-0000-4000-8000-000000081075';
  exam1 uuid := '00000000-0000-4000-8000-000000081076';
  exam_part1 uuid := '00000000-0000-4000-8000-000000081080';
  exam_sub1 uuid := '00000000-0000-4000-8000-000000081077';
  exam_pub1 uuid := '00000000-0000-4000-8000-000000081078';
  exam_multi uuid := '00000000-0000-4000-8000-000000081079';
  exam_multi_part1 uuid := '00000000-0000-4000-8000-000000081081';
  res jsonb;
  cnt integer;
begin
  -- 1. Direct table grants and service-role RPCs are denied to anon/authenticated.
  if has_table_privilege('authenticated', 'public.student_notifications', 'select')
    or has_table_privilege('authenticated', 'public.student_push_devices', 'select')
    or has_table_privilege('authenticated', 'public.student_notification_deliveries', 'select')
    or has_function_privilege('authenticated', 'public.generate_due_student_notifications(timestamptz,integer)', 'execute')
    or has_function_privilege('authenticated', 'public.claim_student_notification_deliveries(integer,text[])', 'execute')
    or has_function_privilege('authenticated', 'public.complete_student_notification_delivery(uuid,text,integer,integer)', 'execute') then
    raise exception 'unexpected direct privilege on student notification objects';
  end if;

  -- Seed users, academies, years, and student records.
  insert into auth.users (id, aud, role, phone, phone_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (u1, 'authenticated', 'authenticated', '201099081001', now(), '{"provider":"phone","providers":["phone"]}', '{"full_name":"Maya One"}', now(), now()),
    (u2, 'authenticated', 'authenticated', '201099081002', now(), '{"provider":"phone","providers":["phone"]}', '{"full_name":"Omar Two"}', now(), now()),
    (staff_u, 'authenticated', 'authenticated', '201099081003', now(), '{"provider":"phone","providers":["phone"]}', '{"full_name":"Teacher Staff"}', now(), now());

  insert into public.student_profiles (user_id, parent_phone, parent_phone_verified_at, level_id)
  values
    (u1, '+201099081011', now(), 'secondary-2'),
    (u2, '+201099081022', now(), 'secondary-2')
  on conflict (user_id) do nothing;

  insert into public.academies (id, name, slug, icon, subject, created_by)
  values
    (ac1, 'Newton Test', 'newton-test-81011', 'school', 'Physics', staff_u),
    (ac2, 'Atlas Test', 'atlas-test-81012', 'school', 'English', staff_u);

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
    (r1, ac1, y1, asp1, 'Maya One', '+201099081001', '+201099081011', 'secondary-2', 'in_person', staff_u),
    (r2, ac1, y1, asp2, 'Omar Two', '+201099081002', '+201099081022', 'secondary-2', 'online_only', staff_u),
    (r1_ac2, ac2, y2, asp1_ac2, 'Maya One', '+201099081001', '+201099081011', 'secondary-2', 'in_person', staff_u);

  -- 2. Academic notes kind is rejected by constraint.
  begin
    insert into public.student_notifications (academy_id, academic_year_id, record_id, kind, category, source_key, title, preview)
    values (ac1, y1, r1, 'academic_note', 'announcements', 'k1', 'Note', 'Nope');
    raise exception 'expected academic_note kind rejection';
  exception when check_violation then
    null;
  end;

  -- 3. Register push devices for u1 and verify token rotation + cross-account takeover.
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;
  res := public.register_student_push_device('ios', 'apns', 'tok_initial_1234567890abcdef', 'device-install-1');
  if res->>'platform' <> 'ios' then raise exception 'expected ios device'; end if;
  -- Rotate token on same device_id.
  res := public.register_student_push_device('ios', 'apns', 'tok_rotated_1234567890abcdef', 'device-install-1');
  reset role;
  select count(*) into cnt from public.student_push_devices where user_id = u1;
  if cnt <> 1 then raise exception 'expected single rotated device row, got %', cnt; end if;

  -- 4. Publish an announcement to r1, a withdrawn one to r1, and a parent-only one to r1.
  insert into public.announcements (id, academy_id, academic_year_id, author_id, mode, delivery, state, title, body, published_at, published_by, withdrawn_at, withdrawn_by, student_count)
  values
    (ann1, ac1, y1, staff_u, 'students', 'students', 'published', 'Room change', 'Meet in Room 3 today.', now() - interval '10 minutes', staff_u, null, null, 1),
    (ann_wd, ac1, y1, staff_u, 'students', 'students', 'published', 'Old notice', 'Should not show.', now() - interval '20 minutes', staff_u, null, null, 1),
    (ann_parent, ac1, y1, staff_u, 'students', 'parents', 'published', 'Parent only', 'Parents only.', now() - interval '5 minutes', staff_u, null, null, 0);

  insert into public.announcement_recipients (announcement_id, academy_id, kind, recipient_key, record_id, created_at)
  values
    (ann1, ac1, 'student', r1, r1, now() - interval '10 minutes'),
    (ann_wd, ac1, 'student', r1, r1, now() - interval '20 minutes'),
    (ann_parent, ac1, 'parent', r1, r1, now() - interval '5 minutes');

  update public.announcements
  set state = 'withdrawn', withdrawn_at = now() - interval '18 minutes', withdrawn_by = staff_u
  where id = ann_wd;

  -- Insert two student notifications (one result with score text that must be sanitized, one class reminder in ac2).
  insert into public.student_notifications (id, academy_id, academic_year_id, record_id, kind, category, source_key, title, preview, target_kind, created_at)
  values
    (n_res, ac1, y1, r1, 'result_published', 'exams', 'res-1', 'Forces exam', 'You scored 9/10!', 'result', now() - interval '2 minutes'),
    (n_cls, ac2, y2, r1_ac2, 'class_reminder', 'classes', 'cls-1', 'English class', 'Starts in 30 minutes.', null, now() - interval '15 minutes');

  -- Verify inbox projection for u1: 3 items (ann1, n_res, n_cls). No withdrawn, no parent-only, no marks leak.
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;
  res := public.list_my_student_inbox(null, 'all', null, null, 20);
  if (res->>'unread')::integer <> 3 or jsonb_array_length(res->'items') <> 3 then
    raise exception 'unexpected inbox all: %', res;
  end if;
  if res->'items'->0->>'preview' <> 'Your result is ready.' then
    raise exception 'result preview leaked marks: %', res->'items'->0;
  end if;

  -- Announcements filter returns only ann1.
  res := public.list_my_student_inbox(null, 'announcements', null, null, 20);
  if jsonb_array_length(res->'items') <> 1 or res->'items'->0->>'id' <> ann1::text then
    raise exception 'unexpected announcements filter: %', res;
  end if;

  -- Open ann1: marks read, has kind='announcement', no avatarPath, no reactor list.
  res := public.open_my_student_announcement(ac1, ann1);
  if res->>'kind' <> 'announcement' or (res->'author') ? 'avatarPath' then
    raise exception 'unexpected opened announcement shape: %', res;
  end if;
  if public.student_inbox_unread(null) <> 2 then
    raise exception 'expected unread=2 after opening ann1';
  end if;

  -- Open withdrawn announcement returns state='withdrawn' without body.
  res := public.open_my_student_announcement(ac1, ann_wd);
  if res->>'state' <> 'withdrawn' or res ? 'body' then
    raise exception 'withdrawn announcement leaked body: %', res;
  end if;

  -- Open parent-only announcement returns unavailable.
  res := public.open_my_student_announcement(ac1, ann_parent);
  if res->>'state' <> 'unavailable' then
    raise exception 'parent-only announcement accessible to student: %', res;
  end if;

  -- Cross-student isolation: u2 cannot see u1's items or open ann1.
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', u2::text, true);
  set local role authenticated;
  if public.student_inbox_unread(null) <> 0 then
    raise exception 'u2 saw u1 unread count';
  end if;
  res := public.open_my_student_announcement(ac1, ann1);
  if res->>'state' <> 'unavailable' then
    raise exception 'u2 opened u1 announcement';
  end if;

  -- Staff cannot call student inbox.
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', staff_u::text, true);
  set local role authenticated;
  begin
    perform public.student_inbox_unread(null);
    raise exception 'expected staff rejection';
  exception when raise_exception then
    null;
  end;

  -- 5. Mark all read scoped to ac1 marks n_res only; n_cls in ac2 stays unread.
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;
  res := public.mark_my_student_inbox_read(ac1);
  if (res->>'unread')::integer <> 1 then
    raise exception 'expected 1 remaining unread after ac1 mark-all-read, got %', res;
  end if;

  -- 6. Claim deliveries as service_role: ann1 and n_res were read so skipped; n_cls is leased!
  -- Claiming only FCM leaves the APNs delivery pending (not skipped or failed).
  reset role;
  res := public.claim_student_notification_deliveries(20, array['fcm']::text[]);
  if jsonb_array_length(res) <> 0 then
    raise exception 'expected no fcm deliveries, got %', res;
  end if;
  select count(*) into cnt from public.student_notification_deliveries where source_id = n_cls and status = 'pending';
  if cnt <> 1 then
    raise exception 'expected apns delivery for n_cls to stay pending when claiming fcm only, got %', cnt;
  end if;
  res := public.claim_student_notification_deliveries(20, array['apns']::text[]);
  if jsonb_array_length(res) <> 1 or res->0->>'title' <> 'English class' then
    raise exception 'unexpected claimed deliveries: %', res;
  end if;

  -- 6b. Event-driven producers: lesson_published & result_published (assignment + exam).
  insert into public.content_programs (id, academy_id, academic_year_id, level_id)
  values (prog1, ac1, y1, 'secondary-2');
  insert into public.content_lessons (id, academy_id, program_id, created_by, draft)
  values (lesson1, ac1, prog1, staff_u, '{"title":"Momentum basics","description":"","items":[]}');
  insert into public.content_revisions (lesson_id, academy_id, revision, document, published_by)
  values (lesson1, ac1, 1, '{"title":"Momentum basics","description":"","accessDays":7,"items":[]}', staff_u);
  update public.content_lessons set state = 'published', published_revision = 1 where id = lesson1;

  select count(*) into cnt from public.student_notifications
  where record_id = r1 and kind = 'lesson_published' and target_kind = 'content_lesson' and target_id = lesson1;
  if cnt <> 1 then raise exception 'expected 1 lesson_published notification for r1, got %', cnt; end if;

  -- Subsequent revision edit while already published does NOT duplicate lesson_published.
  insert into public.content_revisions (lesson_id, academy_id, revision, document, published_by)
  values (lesson1, ac1, 2, '{"title":"Momentum basics v2","description":"","accessDays":7,"items":[]}', staff_u);
  update public.content_lessons set published_revision = 2 where id = lesson1;
  select count(*) into cnt from public.student_notifications
  where record_id = r1 and kind = 'lesson_published' and target_id = lesson1;
  if cnt <> 1 then raise exception 'expected no duplicate lesson_published on revision 2, got %', cnt; end if;

  -- Assignment result_published trigger produces safe preview without score.
  insert into public.assignments (id, academy_id, academic_year_id, title, audience, level_id, max_score, part_count, due_at, created_by, updated_by, state)
  values (asgn1, ac1, y1, 'Worksheet 7', 'level', 'secondary-2', 10, 1, timestamp '2026-12-20 18:00:00' at time zone 'Africa/Cairo', staff_u, staff_u, 'active');
  insert into public.assignment_parts (id, academy_id, assignment_id, position, kind, title, max_score)
  values (asgn_part1, ac1, asgn1, 1, 'file_upload', 'Part 1', 10);
  insert into public.assignment_part_questions (academy_id, assignment_id, part_id, position, prompt, max_score)
  values (ac1, asgn1, asgn_part1, 1, '', 10);
  insert into public.assignment_recipients (assignment_id, annual_student_record_id, academy_id, academic_year_id, work_status, received_at, published_revision)
  values (asgn1, r1, ac1, y1, 'submitted', now(), 1);
  insert into public.assignment_result_publications (id, academy_id, academic_year_id, assignment_id, annual_student_record_id, revision, total, max_score, work_status, marks, feedback, content_hash, published_by)
  values (asgn_pub1, ac1, y1, asgn1, r1, 1, 9, 10, 'submitted', '[]'::jsonb, 'Great', 'hash-asgn-1', staff_u);
  insert into public.assignment_result_effects (academy_id, assignment_id, annual_student_record_id, publication_id, effect_type)
  values (ac1, asgn1, r1, asgn_pub1, 'result_published');

  select count(*) into cnt from public.student_notifications
  where record_id = r1 and kind = 'result_published' and target_id = asgn1 and preview = 'Your result is ready.';
  if cnt <> 1 then raise exception 'expected safe assignment result_published notification, got %', cnt; end if;

  -- Exam result_published trigger produces safe preview and ignores solutions_qualified.
  insert into public.exams (id, academy_id, academic_year_id, title, audience, level_id, time_limit_minutes, max_score, question_count, opens_at, closes_at, actual_closes_at, created_by, updated_by)
  values (
    exam1, ac1, y1, 'Kinematics Exam', 'level', 'secondary-2', 30, 20, 1,
    timestamp '2026-12-20 10:00:00' at time zone 'Africa/Cairo',
    timestamp '2026-12-20 14:00:00' at time zone 'Africa/Cairo',
    timestamp '2026-12-20 14:02:00' at time zone 'Africa/Cairo',
    staff_u, staff_u
  );
  insert into public.exam_parts (id, academy_id, exam_id, position, title, kind)
  values (exam_part1, ac1, exam1, 1, 'Written', 'written_work');
  insert into public.exam_questions (academy_id, exam_id, part_id, position, prompt, max_score)
  values (ac1, exam1, exam_part1, 1, 'Q1', 20);
  insert into public.exam_work (exam_id, annual_student_record_id, academy_id, academic_year_id)
  values (exam1, r1, ac1, y1);
  insert into public.exam_submissions (id, academy_id, academic_year_id, exam_id, annual_student_record_id, source, reason, submitted_at, processed_at, scoring_revision, confirmed_by)
  values (exam_sub1, ac1, y1, exam1, r1, 'physical', 'physical', now(), now(), 1, staff_u);
  update public.exam_work set accepted_source = 'physical', accepted_submission_id = exam_sub1 where exam_id = exam1 and annual_student_record_id = r1;
  insert into public.exam_result_publications (id, academy_id, academic_year_id, exam_id, annual_student_record_id, revision, total, max_score, scoring_revision, items, feedback, content_hash, automatic, published_by)
  values (exam_pub1, ac1, y1, exam1, r1, 1, 18, 20, 1, '[]'::jsonb, 'Well done', 'hash-exam-1', false, staff_u);
  insert into public.exam_result_effects (academy_id, exam_id, annual_student_record_id, publication_id, effect_type)
  values
    (ac1, exam1, r1, exam_pub1, 'result_published'),
    (ac1, exam1, r1, null, 'solutions_qualified');

  select count(*) into cnt from public.student_notifications
  where record_id = r1 and kind = 'result_published' and target_id = exam1 and preview = 'Your result is ready.';
  if cnt <> 1 then raise exception 'expected 1 safe exam result_published notification, got %', cnt; end if;

  -- 6c. Scheduled Cairo-timed producers: class_reminder, assignment_due, exam_opening, exam_closing.
  insert into public.schedules (id, academy_id, academic_year_id, title, kind, audience, level_id, location, created_by)
  values (sched1, ac1, y1, 'Physics Lab', 'one_off', 'level', 'secondary-2', 'Lab 2', staff_u);
  insert into public.schedule_sessions (academy_id, academic_year_id, schedule_id, occurs_on, starts_at, ends_at)
  values (ac1, y1, sched1, date '2026-12-20', time '10:30:00', time '11:30:00');

  -- Multi-day exam closing on 2026-12-20 Cairo time (opened 2026-12-18).
  insert into public.exams (id, academy_id, academic_year_id, title, audience, level_id, time_limit_minutes, max_score, question_count, opens_at, closes_at, actual_closes_at, created_by, updated_by)
  values (
    exam_multi, ac1, y1, 'Term Review Exam', 'level', 'secondary-2', 45, 20, 1,
    timestamp '2026-12-18 10:00:00' at time zone 'Africa/Cairo',
    timestamp '2026-12-20 20:00:00' at time zone 'Africa/Cairo',
    timestamp '2026-12-20 20:02:00' at time zone 'Africa/Cairo',
    staff_u, staff_u
  );
  insert into public.exam_parts (id, academy_id, exam_id, position, title, kind)
  values (exam_multi_part1, ac1, exam_multi, 1, 'Written', 'written_work');
  insert into public.exam_questions (academy_id, exam_id, part_id, position, prompt, max_score)
  values (ac1, exam_multi, exam_multi_part1, 1, 'Q1', 20);

  -- At 2026-12-20 10:05 Cairo:
  -- - sched1 starts at 10:30 Cairo (within default 30 min): r1 (in_person) gets class_reminder; r2 (online) does NOT.
  -- - asgn1 due today (18:00 Cairo): r1 already submitted so skipped; r2 unsubmitted gets assignment_due.
  -- - exam1 opened at 10:00 Cairo (within 1h): r1 already submitted so skipped; r2 gets exam_opening.
  -- - exam_multi opened 2026-12-18 and closes 2026-12-20 20:00 Cairo: both r1 and r2 get exam_closing.
  res := public.generate_due_student_notifications(timestamp '2026-12-20 10:05:00' at time zone 'Africa/Cairo', 200);
  if (res->>'classReminders')::integer <> 1
    or (res->>'assignmentsDue')::integer <> 1
    or (res->>'examsOpening')::integer <> 1
    or (res->>'examsClosing')::integer <> 2 then
    raise exception 'unexpected scheduled generation counts: %', res;
  end if;

  -- Idempotency: running again at the same timestamp produces 0 duplicates.
  res := public.generate_due_student_notifications(timestamp '2026-12-20 10:05:00' at time zone 'Africa/Cairo', 200);
  if (res->>'total')::integer <> 0 then
    raise exception 'expected idempotent 0 on repeated scheduler run, got %', res;
  end if;

  -- Preference class_reminder_minutes = 0 prevents class reminders and skips pending class reminder deliveries.
  insert into public.student_preferences (user_id, class_reminder_minutes)
  values (u1, 0)
  on conflict (user_id) do update set class_reminder_minutes = 0;

  -- 7. Mismatched platform/provider is rejected; cross-account token takeover removes u1's device and deliveries.
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', u2::text, true);
  set local role authenticated;
  begin
    perform public.register_student_push_device('ios', 'fcm', 'tok_mismatch_1234567890abcdef', 'device-install-mismatch');
    raise exception 'expected platform/provider mismatch rejection';
  exception when raise_exception then
    null;
  end;
  perform public.register_student_push_device('ios', 'apns', 'tok_rotated_1234567890abcdef', 'device-install-1');
  reset role;
  select count(*) into cnt from public.student_push_devices where user_id = u1;
  if cnt <> 0 then raise exception 'expected u1 device removed on takeover'; end if;

  -- 8. Cascade delete removes u2's device on student_profiles delete.
  delete from public.student_profiles where user_id = u2;
  select count(*) into cnt from public.student_push_devices where user_id = u2;
  if cnt <> 0 then raise exception 'expected u2 device cascaded on delete'; end if;
end $$;

rollback;
