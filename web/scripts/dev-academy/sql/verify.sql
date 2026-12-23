-- Read-only verification of one registered run. verify.mjs runs this inside `begin read only` after
-- setting edra.dev_run. The final statement returns {academy_id, counts, failures, baseline_failures,
-- projections}. `failures` are integrity violations in any state; `baseline_failures` hold only for the
-- untouched initial dataset (legitimate preview edits may change them).

-- Existing read projections, called with transaction-local actor context like their API callers.
select set_config('request.jwt.claims', (
  select jsonb_build_object('sub', a.user_id)::text from edra_private.dev_accounts a
  where a.run_id = current_setting('edra.dev_run')::uuid and a.logical_id = 'account:staff:owner'), true);
select set_config('edra.verify_staff', jsonb_build_object(
  'past_sessions', (select jsonb_array_length(public.list_past_sessions(r.academy_id, null, null, null, null, null, 100, 'all'))
    from edra_private.dev_runs r where r.id = current_setting('edra.dev_run')::uuid),
  'assignment_marks', (select to_jsonb(public.list_assignment_marks(x.academy_id, x.id, 'all', 100, 0, null))
    from public.assignments x join edra_private.dev_runs r on r.academy_id = x.academy_id
    where r.id = current_setting('edra.dev_run')::uuid and x.state = 'closed' order by x.created_at, x.id limit 1)
)::text, true);
select set_config('request.jwt.claims', (
  select jsonb_build_object('sub', a.user_id)::text from edra_private.dev_accounts a
  where a.run_id = current_setting('edra.dev_run')::uuid and a.logical_id = 'account:student:01'), true);
select set_config('edra.verify_student', jsonb_build_object(
  'my_exams', (select to_jsonb(public.list_my_exams(r.academy_id, 50, 0))
    from edra_private.dev_runs r where r.id = current_setting('edra.dev_run')::uuid)
)::text, true);
select set_config('request.jwt.claims', '', true);

with run as (
  select r.* from edra_private.dev_runs r where r.id = current_setting('edra.dev_run')::uuid
), acc as (
  select a.* from edra_private.dev_accounts a where a.run_id = (select id from run)
), counts as (
  select jsonb_build_object(
    'accounts', (select count(*) from acc),
    'accounts_loaded', (select count(*) from acc where state = 'loaded'),
    'shared_students', (select count(*) from acc where source_run_id is not null),
    'auth_users', (select count(*) from auth.users u join acc on acc.user_id = u.id),
    'open_years', (select count(*) from public.academic_years y, run where y.academy_id = run.academy_id and y.closed_at is null),
    'years', (select count(*) from public.academic_years y, run where y.academy_id = run.academy_id),
    'memberships', (select count(*) from public.academy_memberships m, run where m.academy_id = run.academy_id),
    'groups', (select count(*) from public.groups g, run where g.academy_id = run.academy_id),
    'schedules', (select count(*) from public.schedules x, run where x.academy_id = run.academy_id),
    'schedule_slots', (select count(*) from public.schedule_slots x, run where x.academy_id = run.academy_id),
    'student_records', (select count(*) from public.annual_student_records x, run where x.academy_id = run.academy_id),
    'linked_records', (select count(*) from public.annual_student_records x
      join public.academy_student_profiles p on p.id = x.academy_student_profile_id
      join acc on acc.user_id = p.user_id and acc.kind = 'student', run where x.academy_id = run.academy_id),
    'sessions_ended', (select count(*) from public.sessions x, run where x.academy_id = run.academy_id and x.state = 'ended'),
    'sessions_live', (select count(*) from public.sessions x, run where x.academy_id = run.academy_id and x.state = 'live'),
    'roster_entries', (select count(*) from public.session_roster_entries x, run where x.academy_id = run.academy_id),
    'attendance_sheets', (select count(*) from public.attendance_sheets x, run where x.academy_id = run.academy_id),
    'attendance_publications', (select count(*) from public.attendance_publications x, run where x.academy_id = run.academy_id),
    'attendance_publication_items', (select count(*) from public.attendance_publication_items i
      join public.attendance_publications x on x.id = i.publication_id, run where x.academy_id = run.academy_id),
    'attendance_records', (select count(*) from public.attendance_records x, run where x.academy_id = run.academy_id),
    'attendance_effects', (select count(*) from public.attendance_effects x, run where x.academy_id = run.academy_id),
    'assignments', (select count(*) from public.assignments x, run where x.academy_id = run.academy_id),
    'assignments_closed', (select count(*) from public.assignments x, run where x.academy_id = run.academy_id and x.state = 'closed'),
    'assignment_parts', (select count(*) from public.assignment_parts x, run where x.academy_id = run.academy_id),
    'assignment_questions', (select count(*) from public.assignment_part_questions x, run where x.academy_id = run.academy_id),
    'assignment_choices', (select count(*) from public.assignment_question_choices x, run where x.academy_id = run.academy_id),
    'assignment_answers', (select count(*) from public.assignment_question_answers x, run where x.academy_id = run.academy_id),
    'assignment_derived_marks', (select count(*) from public.assignment_marks x, run where x.academy_id = run.academy_id and x.from_answers),
    'assignment_max_total', (select coalesce(sum(x.max_score), 0) from public.assignments x, run where x.academy_id = run.academy_id),
    'assignment_recipients', (select count(*) from public.assignment_recipients x, run where x.academy_id = run.academy_id),
    'assignment_marks', (select count(*) from public.assignment_marks x, run where x.academy_id = run.academy_id),
    'assignment_publications', (select count(*) from public.assignment_result_publications x, run where x.academy_id = run.academy_id),
    'exams', (select count(*) from public.exams x, run where x.academy_id = run.academy_id),
    'exam_parts', (select count(*) from public.exam_parts x, run where x.academy_id = run.academy_id),
    'exam_questions', (select count(*) from public.exam_questions x, run where x.academy_id = run.academy_id),
    'exam_choices', (select count(*) from public.exam_choices x, run where x.academy_id = run.academy_id),
    'exam_max_total', (select coalesce(sum(x.max_score), 0) from public.exams x, run where x.academy_id = run.academy_id),
    'exam_closures', (select count(*) from public.exam_closures x, run where x.academy_id = run.academy_id),
    'exam_work', (select count(*) from public.exam_work x, run where x.academy_id = run.academy_id),
    'exam_submissions', (select count(*) from public.exam_submissions x, run where x.academy_id = run.academy_id),
    'exam_attempts', (select count(*) from public.exam_attempts x, run where x.academy_id = run.academy_id),
    'exam_online_answers', (select count(*) from public.exam_online_answers x, run where x.academy_id = run.academy_id),
    'exam_submission_answers', (select count(*) from public.exam_submission_answers x, run where x.academy_id = run.academy_id),
    'exam_marks', (select count(*) from public.exam_marks x, run where x.academy_id = run.academy_id)
  ) || jsonb_build_object(
    'content_lessons', (select count(*) from public.content_lessons x, run where x.academy_id = run.academy_id),
    'content_placeholder_videos', (select count(*) from public.content_assets x, run where x.academy_id = run.academy_id and x.placeholder),
    'content_attachments', (select count(*) from public.content_assessments x, run where x.academy_id = run.academy_id),
    'content_revisions', (select count(*) from public.content_revisions x, run where x.academy_id = run.academy_id),
    'content_grants', (select count(*) from public.content_access_grants x, run where x.academy_id = run.academy_id),
    'content_revocations', (select count(*) from public.content_access_revocations x join public.content_access_grants g on g.id = x.grant_id, run where g.academy_id = run.academy_id),
    'content_video_progress', (select count(*) from edra_private.content_video_progress x join public.annual_student_records r on r.id = x.annual_record_id, run where r.academy_id = run.academy_id),
    'exam_publications', (select count(*) from public.exam_result_publications x, run where x.academy_id = run.academy_id),
    -- edra-dev-v8 curriculum and learning activity (zero for earlier recipes).
    'content_sections', (select count(*) from public.content_curriculum_sections x, run where x.academy_id = run.academy_id),
    'roster_unexpected', (select count(*) from public.session_roster_entries x, run where x.academy_id = run.academy_id and x.origin = 'unexpected'),
    'taught_sessions', (select count(*) from public.session_content_sets x, run where x.academy_id = run.academy_id),
    'taught_items', (select count(*) from public.session_content_items x, run where x.academy_id = run.academy_id),
    'replacements', (select count(*) from public.attendance_replacements x, run where x.academy_id = run.academy_id),
    'counted_replacements', (select count(*) from public.counted_replacements x, run where x.academy_id = run.academy_id),
    'attendance_grants', (select count(*) from public.content_access_grants x, run where x.academy_id = run.academy_id and x.kind = 'attendance'),
    'attendance_outcomes', (select count(*) from edra_private.attendance_learning_outcomes o join public.attendance_effects x on x.id = o.effect_id, run where x.academy_id = run.academy_id),
    'content_progress_sessions', (select count(*) from edra_private.content_progress_sessions x join public.annual_student_records r on r.id = x.annual_record_id, run where r.academy_id = run.academy_id),
    -- Present only where the student progress schema is installed; null otherwise.
    'content_finishes', case when to_regclass('edra_private.content_lesson_finishes') is not null then
      (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from edra_private.content_lesson_finishes f join public.annual_student_records r on r.id = f.annual_record_id where r.academy_id = %L',
        (select academy_id from run)), false, true, '')))[1]::text::bigint end,
    'effects', (select count(*) from (
      select x.id from public.attendance_effects x, run where x.academy_id = run.academy_id
      union all select x.id from public.assignment_result_effects x, run where x.academy_id = run.academy_id
      union all select x.id from public.exam_result_effects x, run where x.academy_id = run.academy_id) e),
    'effects_suppressed', (select count(*) from edra_private.dev_effect_suppressions d, run where d.run_id = run.id)
  ) as value
), failures as (
  select array_remove(array[
    case when (select count(*) from run) <> 1 then 'run is not registered' end,
    case when exists (
      select 1 from public.session_roster_entries r
      join public.sessions s on s.id = r.session_id
      join public.annual_student_records st on st.id = r.annual_student_record_id, run
      where r.academy_id = run.academy_id and s.started_at < st.created_at
    ) then 'a roster entry precedes student enrollment' end,
    case when exists (
      select 1 from public.assignment_recipients r
      join public.assignments a on a.id = r.assignment_id
      join public.annual_student_records st on st.id = r.annual_student_record_id, run
      where r.academy_id = run.academy_id and a.created_at < st.created_at
    ) then 'an assignment recipient precedes student enrollment' end,
    case when (select academy_id from run) is null
      or not exists (select 1 from public.academies a, run where a.id = run.academy_id) then 'run academy is missing' end,
    case when (select count(*) from public.academic_years y, run where y.academy_id = run.academy_id and y.closed_at is null) <> 1
      then 'academy does not have exactly one open year' end,
    case when exists (select 1 from acc left join auth.users u on u.id = acc.user_id
      where u.id is null or ltrim(coalesce(u.phone, ''), '+') <> ltrim(acc.phone, '+')) then 'a generated account is missing or its phone differs' end,
    case when exists (select 1 from public.academy_memberships m join acc on acc.user_id = m.user_id, run
      where m.academy_id <> run.academy_id) then 'a generated account has a membership outside the synthetic academy' end,
    case when exists (select 1 from public.academy_student_profiles p join acc on acc.user_id = p.user_id, run
      where p.academy_id <> run.academy_id and not (
        acc.kind = 'student' and exists (
          select 1 from edra_private.dev_accounts other
          join edra_private.dev_runs orun on orun.id = other.run_id
          where other.user_id = acc.user_id and other.kind = 'student' and other.state = 'loaded'
            and orun.academy_id = p.academy_id and orun.state = 'ready'
            and orun.developer_id = run.developer_id and orun.project_ref = run.project_ref
            and coalesce(other.source_run_id, other.run_id) = coalesce(acc.source_run_id, acc.run_id)
        )
      )) then 'a generated account is linked to a student outside the synthetic academy' end,
    case when exists (select 1 from acc, run
      where acc.source_run_id is not null and (
        acc.kind <> 'student' or not exists (
          select 1 from edra_private.dev_accounts src
          join edra_private.dev_runs srun on srun.id = src.run_id
          where src.run_id = acc.source_run_id and src.user_id = acc.user_id
            and src.source_run_id is null and src.kind = 'student' and src.state in ('created', 'loaded')
            and src.phone = acc.phone and srun.state = 'ready'
            and srun.developer_id = run.developer_id and srun.project_ref = run.project_ref
        )
      )) then 'a shared synthetic student references an invalid or non-ready source run' end,
    case when exists (select 1 from acc, run
      where acc.kind = 'student' and acc.annual_student_record_id is not null and not exists (
        select 1 from public.annual_student_records sr
        join public.academy_student_profiles sp on sp.id = sr.academy_student_profile_id
        where sr.id = acc.annual_student_record_id and sr.academy_id = run.academy_id and sp.user_id = acc.user_id
      )) then 'a generated student registry record does not match its academy profile' end,
    case when exists (select 1 from public.academy_student_profiles p, run
      where p.academy_id = run.academy_id and p.user_id is not null
        and p.user_id not in (select user_id from acc where kind = 'student')) then 'a synthetic student is linked to a non-generated account' end,
    case when exists (select 1 from edra_private.dev_contacts c join auth.users u on ltrim(u.phone, '+') = ltrim(c.phone, '+'), run
      where c.run_id = run.id and u.id not in (select user_id from acc)) then 'a reserved synthetic contact belongs to another Auth user' end,
    case when exists (select 1 from public.attendance_records x
      join public.attendance_publications p on p.id = x.published_publication_id, run
      where x.academy_id = run.academy_id and p.session_id <> x.session_id) then 'an official attendance value references another session' end,
    case when exists (select 1 from public.attendance_records x, run
      where x.academy_id = run.academy_id and x.published_publication_id is not null
        and x.published_status is distinct from (
          select i.status from public.attendance_publication_items i join public.attendance_publications p on p.id = i.publication_id
          where i.session_id = x.session_id and i.annual_student_record_id = x.annual_student_record_id
          order by p.sequence desc limit 1)) then 'an official attendance value differs from its latest publication' end,
    case when exists (select 1 from public.attendance_sheets x, run
      where x.academy_id = run.academy_id and x.publication_count <> (
        select count(*) from public.attendance_publications p where p.session_id = x.session_id)) then 'an attendance sheet publication count is wrong' end,
    case when exists (select 1 from public.assignment_question_answers a
      join public.assignment_part_questions q on q.id = a.question_id
      join public.assignment_parts pt on pt.id = a.part_id
      left join public.assignment_question_choices c on c.id = a.choice_id, run
      where a.academy_id = run.academy_id and not q.excluded
        and (a.score > q.max_score or (pt.kind in ('online_questions','answer_sheet')
          and a.score <> case when coalesce(c.is_correct,false) then q.max_score else 0 end)))
      then 'an assignment question answer differs from its scoring basis' end,
    case when exists (select 1 from public.assignment_marks m, run
      where m.academy_id = run.academy_id and m.from_answers and not m.requires_remark
        and m.score <> (select coalesce(sum(a.score),0) from public.assignment_question_answers a
          join public.assignment_part_questions q on q.id = a.question_id and not q.excluded
          where a.assignment_id = m.assignment_id and a.annual_student_record_id = m.annual_student_record_id and a.part_id = m.part_id))
      then 'an assignment part mark differs from its question answers' end,
    case when exists (select 1 from public.assignment_result_publications p, run
      where p.academy_id = run.academy_id and p.total <> (select coalesce(sum((m->>'score')::numeric), 0) from jsonb_array_elements(p.marks) m))
      then 'an assignment result total differs from its marks' end,
    case when exists (select 1 from public.assignment_recipients x, run
      where x.academy_id = run.academy_id and x.published_revision <> coalesce((select max(p.revision) from public.assignment_result_publications p
        where p.assignment_id = x.assignment_id and p.annual_student_record_id = x.annual_student_record_id), 0))
      then 'an assignment recipient published revision differs from its publications' end,
    case when exists (select 1 from public.exam_result_publications p
      join public.exam_work w on w.exam_id = p.exam_id and w.annual_student_record_id = p.annual_student_record_id, run
      where p.academy_id = run.academy_id and w.accepted_submission_id is null) then 'an exam result exists without accepted work' end,
    case when exists (select 1 from public.exam_work w, run
      where w.academy_id = run.academy_id and w.published_revision <> coalesce((select max(p.revision) from public.exam_result_publications p
        where p.exam_id = w.exam_id and p.annual_student_record_id = w.annual_student_record_id), 0))
      then 'an exam published revision differs from its publications' end,
    case when exists (select 1 from (
        select 'attendance_effects' t, x.id, x.processed_at from public.attendance_effects x, run where x.academy_id = run.academy_id
        union all select 'assignment_result_effects', x.id, x.processed_at from public.assignment_result_effects x, run where x.academy_id = run.academy_id
        union all select 'exam_result_effects', x.id, x.processed_at from public.exam_result_effects x, run where x.academy_id = run.academy_id) e
      where (e.processed_at is not null and not (e.t='attendance_effects' and exists (
        select 1 from public.attendance_effects a where a.id=e.id and a.effect_type='explanation_access'
          and exists(select 1 from edra_private.attendance_learning_outcomes o where o.effect_id=a.id)))) or not exists (
        select 1 from edra_private.dev_effect_suppressions d where d.source_table = e.t and d.effect_id = e.id))
      then 'a synthetic outbox effect is unsuppressed or processed without an internal learning outcome' end,
    case when exists (select 1 from public.session_taught_content t join public.content_revisions v on v.lesson_id = t.lesson_id and v.revision = t.content_revision
        join public.sessions x on x.id = t.session_id, run
      where t.academy_id = run.academy_id and v.published_at > x.started_at) then 'a session taught a lesson before it was published' end,
    case when exists (select 1 from edra_private.content_progress_sessions o join public.annual_student_records r on r.id = o.annual_record_id, run
      where r.academy_id = run.academy_id and not exists (select 1 from public.content_access_grants g
        where g.annual_record_id = o.annual_record_id and g.lesson_id = o.lesson_id and g.starts_at <= o.created_at
          and o.created_at < least(g.expires_at, coalesce((select x.revoked_at from public.content_access_revocations x where x.grant_id = g.id), 'infinity'))))
      then 'a playback session has no active access' end
  ], null) as value
), baseline as (
  select array_remove(array[
    case when exists (select 1 from acc join public.profiles p on p.id = acc.user_id where p.full_name is distinct from acc.display_name)
      then 'a generated profile name differs from the registry' end,
    case when exists (select 1 from acc left join public.academy_memberships m on m.user_id = acc.user_id
        and m.academy_id = (select academy_id from run)
      where acc.kind <> 'student' and (m.role is null or m.role::text <> acc.kind)) then 'a generated staff membership role differs' end,
    case when not exists (select 1 from public.academy_memberships m, run
      where m.academy_id = run.academy_id and m.user_id = run.developer_id and m.role <> 'owner') then 'the developer is not non-owner staff of the academy' end,
    case when exists (select 1 from public.student_profiles sp join acc on acc.user_id = sp.user_id
      where sp.level_id is null or sp.parent_phone is null or sp.parent_phone_verified_at is null)
      or (select count(*) from public.student_profiles sp join acc on acc.user_id = sp.user_id) <> (select count(*) from acc where kind = 'student')
      then 'a generated student has not completed onboarding' end,
    case when exists (select 1 from public.attendance_records x, run
      where x.academy_id = run.academy_id and x.status is distinct from x.published_status) then 'an attendance draft differs from its official value' end,
    case when exists (select 1 from public.attendance_publications x, run where x.academy_id = run.academy_id and x.sequence <> 1)
      then 'an attendance correction exists' end,
    case when exists (select 1 from public.assignment_result_publications p, run
      where p.academy_id = run.academy_id and p.content_hash <> md5(edra_private.assignment_result_content(p.assignment_id, p.annual_student_record_id)::text))
      then 'an assignment result hash differs from its canonical content' end,
    case when exists (select 1 from public.assignment_result_publications p
      join public.assignment_recipients x on x.assignment_id = p.assignment_id and x.annual_student_record_id = p.annual_student_record_id, run
      where p.academy_id = run.academy_id and x.work_status not in ('submitted', 'late')) then 'an assignment result exists without received work' end,
    case when exists (select 1 from public.exam_result_publications p, run
      where p.academy_id = run.academy_id
        and p.content_hash <> edra_private.exam_result_hash(edra_private.exam_result_content(p.exam_id, p.annual_student_record_id)))
      then 'an exam result hash differs from its canonical content' end,
    case when exists (select 1 from public.exam_submissions s
      join public.exam_attempts a on a.id = s.attempt_id, run
      where s.academy_id = run.academy_id and s.source = 'online'
        and (s.reason <> a.finalization_reason or s.submitted_at <> a.finalized_at
          or s.original_deadline_at <> a.deadline_at))
      then 'an online submission differs from its finalized attempt' end,
    case when exists (select 1 from public.exam_submissions s
      join public.exam_online_answers a on a.attempt_id = s.attempt_id
      left join public.exam_submission_answers frozen on frozen.submission_id = s.id and frozen.question_id = a.question_id, run
      where s.academy_id = run.academy_id and (frozen.question_id is null
        or (frozen.choice_id, frozen.text_answer) is distinct from (a.choice_id, a.text_answer)))
      then 'accepted online answers differ from the saved draft' end,
    case when exists (select 1 from public.exam_work w join public.exams z on z.id = w.exam_id, run
      where w.academy_id = run.academy_id and not exists (select 1 from public.exam_closures c where c.exam_id = z.id))
      then 'current exams already have work' end,
    case when exists (select 1 from public.exams z, run where z.academy_id = run.academy_id
        and not exists (select 1 from public.exam_closures c where c.exam_id = z.id) and edra_private.exam_issues(z.id) <> '[]'::jsonb)
      then 'a current exam is not ready to start' end,
    case when (select count(*) from public.attendance_replacements x, run where x.academy_id = run.academy_id)
      <> (select count(*) from public.counted_replacements x, run where x.academy_id = run.academy_id) then 'a replacement does not count' end
  ], null) as value
)
select jsonb_build_object(
  'run_state', (select state from run),
  'academy_id', (select academy_id from run),
  'counts', (select value from counts),
  'failures', to_jsonb((select value from failures)),
  'baseline_failures', to_jsonb((select value from baseline)),
  'projections', jsonb_build_object(
    'staff', current_setting('edra.verify_staff', true)::jsonb,
    'student', current_setting('edra.verify_student', true)::jsonb)
) as result;
