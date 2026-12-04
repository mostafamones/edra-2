-- Parent WhatsApp messages: grants; academy setting and opt-in permissions; enqueue from official
-- effects only (absence, absence correction, recovery, results, score corrections) with frozen
-- content and duplicate suppression; no message without opt-in, for private or unchanged results, or
-- in development academies; number change, withdrawn consent and session archival stop pending
-- messages and restoration does not replay them; leased dispatch with test-recipient restriction;
-- accepted, failed, retried and uncertain attempts; lease expiry; webhook deduplication and ordering;
-- manager diagnostics and retries versus instructor status. Only the disposable GitHub Actions database.
begin;

create function public.edra_test_start_fixture_year() returns trigger language plpgsql as $fixture$
begin
  new.student_learning_started_at := coalesce(new.student_learning_started_at, now());
  new.student_learning_start_source := coalesce(new.student_learning_start_source, 'legacy');
  return new;
end $fixture$;
create trigger edra_test_fixture_year_started before insert on public.academic_years
for each row execute function public.edra_test_start_fixture_year();

create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Parent message check failed: %', label; end if; end $$;
create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected rejection: %', expected using errcode = 'XX001';
exception when sqlstate 'XX001' then raise;
  when others then if sqlerrm not like expected then raise exception 'Expected %, got %', expected, sqlerrm; end if;
end $$;

do $$ begin
  if has_function_privilege('authenticated', 'public.claim_parent_messages(integer,text[])', 'execute')
    or has_function_privilege('anon', 'public.claim_parent_messages(integer,text[])', 'execute')
    or has_function_privilege('authenticated', 'public.complete_parent_message_attempt(uuid,text,text,text,text)', 'execute')
    or has_function_privilege('authenticated', 'public.record_parent_message_status(text,text,uuid,text,text,text)', 'execute')
    or not has_function_privilege('service_role', 'public.claim_parent_messages(integer,text[])', 'execute')
    or not has_function_privilege('service_role', 'public.record_parent_message_status(text,text,uuid,text,text,text)', 'execute')
    or has_function_privilege('anon', 'public.list_parent_messages(uuid,uuid,timestamptz,uuid,integer)', 'execute')
    or not has_function_privilege('authenticated', 'public.set_parent_message_consent(uuid,uuid,boolean)', 'execute')
    or has_function_privilege('authenticated', 'edra_private.enqueue_parent_message(uuid,public.parent_message_kind,text,uuid,timestamptz,jsonb)', 'execute')
    or has_function_privilege('service_role', 'edra_private.enqueue_parent_message(uuid,public.parent_message_kind,text,uuid,timestamptz,jsonb)', 'execute')
    or has_table_privilege('authenticated', 'public.parent_messages', 'select')
    or has_table_privilege('authenticated', 'public.parent_message_consents', 'insert')
    or has_table_privilege('authenticated', 'public.parent_message_attempts', 'select') then
    raise exception 'Parent message check failed: grants';
  end if;
end $$;

create temporary table ids(name text primary key, id uuid not null default gen_random_uuid());
insert into ids(name) values ('owner'),('instructor'),('owner-b'),('academy'),('other'),('run'),('a1'),('e1'),('sub');
grant select, insert on pg_temp.ids to authenticated;
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.ids where name = label $$;
create function pg_temp.act(label text) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.id(label)::text, ''), true) $$;
create function pg_temp.message(p_record text, p_kind text) returns public.parent_messages language sql as $$
  select * from public.parent_messages where annual_student_record_id = pg_temp.id(p_record) and kind = p_kind::public.parent_message_kind
  order by created_at desc, id desc limit 1
$$;
create function pg_temp.messages(p_record text) returns bigint language sql as $$
  select count(*) from public.parent_messages where annual_student_record_id = pg_temp.id(p_record)
$$;

insert into auth.users(id) select id from ids where name in ('owner','instructor','owner-b');
insert into public.academies(id,name,slug,icon,subject,created_by) values
  (pg_temp.id('academy'),'Message fixture','messages-'||pg_temp.id('academy'),'school','Math',pg_temp.id('owner')),
  (pg_temp.id('other'),'Generated fixture','messages-'||pg_temp.id('other'),'school','Math',pg_temp.id('owner-b'));
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
  (pg_temp.id('academy'),pg_temp.id('owner'),'owner',pg_temp.id('owner')),
  (pg_temp.id('academy'),pg_temp.id('instructor'),'instructor',pg_temp.id('owner')),
  (pg_temp.id('other'),pg_temp.id('owner-b'),'owner',pg_temp.id('owner-b'));
insert into ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.id('academy');
insert into ids(name,id) select 'other-year',id from public.academic_years where academy_id=pg_temp.id('other');
insert into public.academy_levels(academy_id,level_id,sort_order) values(pg_temp.id('academy'),'secondary-1',0),(pg_temp.id('other'),'secondary-1',0);

select pg_temp.act('owner');
insert into ids(name,id) select label,(public.create_student_record(pg_temp.id('academy'),pg_temp.id('year'),
  'Message '||label,'0108817000'||n,'0118817000'||n,'secondary-1',null,null,'in_person')).id
  from (values('r1',1),('r2',2)) v(label,n);
select pg_temp.act('owner-b');
insert into ids(name,id) select 'rb',(public.create_student_record(pg_temp.id('other'),pg_temp.id('other-year'),
  'Message rb','01088179001','01188179001','secondary-1',null,null,'in_person')).id;

-- A mandatory session in academy A (or B) where the given students are finalized with the given status.
create function pg_temp.session(academy text, label text, marks jsonb) returns uuid language plpgsql as $$
declare schedule uuid; sid uuid; year uuid := case academy when 'academy' then pg_temp.id('year') else pg_temp.id('other-year') end; begin
  schedule := public.create_schedule(pg_temp.id(academy),year,label,'recurring','level',null,'secondary-1',null,true,null,
    '[{"weekday":1,"startsAt":"17:00","endsAt":"18:00"}]','[]');
  select session_id into sid from public.start_session(pg_temp.id(academy),schedule,gen_random_uuid());
  perform public.apply_attendance_changes(pg_temp.id(academy),sid,
    (select jsonb_agg(jsonb_build_object('annual_student_record_id',pg_temp.id(key),'expected_version',0,'status',value)) from jsonb_each_text(marks)),
    'bulk',gen_random_uuid());
  perform public.publish_attendance(pg_temp.id(academy),sid,(select revision from public.attendance_sheets where session_id=sid),gen_random_uuid());
  perform public.end_session(pg_temp.id(academy),sid);
  insert into pg_temp.ids(name,id) values(label,sid);
  return sid;
end $$;

-- Settings: managers only; disabled academies enqueue nothing.
select pg_temp.act('instructor');
set local role authenticated;
select pg_temp.check(not (public.get_parent_message_settings(pg_temp.id('academy'))->>'enabled')::boolean, 'disabled by default');
select pg_temp.expect_error($s$ select public.set_parent_message_settings(pg_temp.id('academy'), true) $s$, 'forbidden');
-- Any staff member records the parent's opt-in for the current parent phone.
select pg_temp.check((public.set_parent_message_consent(pg_temp.id('academy'),pg_temp.id('r1'),true)->>'optedIn')::boolean, 'opted in');
select pg_temp.check(public.get_parent_message_consent(pg_temp.id('academy'),pg_temp.id('r1'))->>'phone' = '+201188170001', 'current parent phone');
select pg_temp.session('academy', 's0', '{"r1":"absent"}');
reset role;
select pg_temp.check(pg_temp.messages('r1') = 0, 'nothing while disabled');

select pg_temp.act('owner');
set local role authenticated;
select public.set_parent_message_settings(pg_temp.id('academy'), true);
select pg_temp.session('academy', 's1', '{"r1":"absent","r2":"absent"}');
reset role;
select pg_temp.act('owner-b');
set local role authenticated;
select pg_temp.expect_error($s$ select public.list_parent_messages(pg_temp.id('academy'),null,null,null,25) $s$, 'forbidden');
select pg_temp.expect_error($s$ select public.set_parent_message_consent(pg_temp.id('academy'),pg_temp.id('r1'),false) $s$, 'forbidden');
select pg_temp.expect_error($s$ select public.retry_parent_message(pg_temp.id('academy'),gen_random_uuid()) $s$, 'forbidden');
reset role;

do $$ declare m public.parent_messages := pg_temp.message('r1','absence'); begin
  perform pg_temp.check(m.status = 'queued' and m.recipient_phone = '+201188170001' and m.session_id = pg_temp.id('s1'), 'absence queued');
  perform pg_temp.check(m.content->>'academy' = 'Message fixture' and m.content->>'student' = 'Message r1' and m.content->>'title' = 's1', 'event identity frozen');
  perform pg_temp.check(pg_temp.messages('r2') = 0, 'no opt-in, no message');
  perform pg_temp.check((select processed_at is not null from public.attendance_effects where id = substr(m.source_key, 19)::uuid), 'effect claimed');
  -- Replaying the same official event never enqueues twice.
  perform edra_private.enqueue_parent_message(pg_temp.id('r1'),'absence',m.source_key,m.session_id,now(),'{"title":"again"}');
  perform pg_temp.check(pg_temp.messages('r1') = 1, 'enqueue is deduplicated');
end $$;

-- Dispatch: only authorized test recipients, one lease at a time.
set local role service_role;
select pg_temp.check(public.claim_parent_messages(10, array['+201000000000']) = '[]'::jsonb, 'other test recipients only');
select set_config('test.claim', public.claim_parent_messages(10, array['+201188170001'])::text, true);
select pg_temp.check(jsonb_array_length(current_setting('test.claim')::jsonb) = 1 and current_setting('test.claim')::jsonb->0->>'kind' = 'absence', 'claimed');
select pg_temp.check(public.claim_parent_messages(10, array['+201188170001']) = '[]'::jsonb, 'leased once');
select public.complete_parent_message_attempt((current_setting('test.claim')::jsonb->0->>'attemptId')::uuid, 'accepted', 'wamid.one', null, null);
select pg_temp.check(public.record_parent_message_status('wamid.one:delivered','wamid.one',null,'delivered',null,null), 'webhook processed');
select pg_temp.check(not public.record_parent_message_status('wamid.one:delivered','wamid.one',null,'delivered',null,null), 'webhook deduplicated');
select public.record_parent_message_status('wamid.one:sent','wamid.one',null,'sent',null,null);
reset role;
select pg_temp.check((pg_temp.message('r1','absence')).status = 'delivered', 'statuses only move forward');
select pg_temp.check((select recipient_phone = '+201188170001' and outcome = 'delivered' from public.parent_message_attempts
  where message_id = (pg_temp.message('r1','absence')).id), 'attempt keeps its recipient and outcome');

-- A reported absence corrected to Present sends a correction.
select pg_temp.act('owner');
set local role authenticated;
select public.apply_attendance_changes(pg_temp.id('academy'),pg_temp.id('s1'),
  jsonb_build_array(jsonb_build_object('annual_student_record_id',pg_temp.id('r1'),'expected_version',1,'status','present')),'bulk',gen_random_uuid());
select public.publish_attendance(pg_temp.id('academy'),pg_temp.id('s1'),(select revision from public.attendance_sheets where session_id=pg_temp.id('s1')),gen_random_uuid());
reset role;
select pg_temp.check((pg_temp.message('r1','absence_correction')).content->>'status' = 'present', 'absence correction');

-- An unsent absence that is corrected is stopped instead.
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.session('academy', 's2', '{"r1":"absent"}');
select public.apply_attendance_changes(pg_temp.id('academy'),pg_temp.id('s2'),
  jsonb_build_array(jsonb_build_object('annual_student_record_id',pg_temp.id('r1'),'expected_version',1,'status','excused')),'bulk',gen_random_uuid());
select public.publish_attendance(pg_temp.id('academy'),pg_temp.id('s2'),(select revision from public.attendance_sheets where session_id=pg_temp.id('s2')),gen_random_uuid());
reset role;
select pg_temp.check((select status = 'stopped' and status_reason = 'corrected' from public.parent_messages where session_id = pg_temp.id('s2') and kind = 'absence'), 'corrected before sending');
select pg_temp.check(not exists (select 1 from public.parent_messages where session_id = pg_temp.id('s2') and kind = 'absence_correction'), 'nothing to correct');

-- Archiving a session stops its pending messages; restoring does not replay them.
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.session('academy', 's3', '{"r1":"absent"}');
select public.archive_session(pg_temp.id('academy'),pg_temp.id('s3'),(select metadata_version from public.sessions where id=pg_temp.id('s3')),gen_random_uuid(),null);
select public.restore_session(pg_temp.id('academy'),pg_temp.id('s3'),(select metadata_version from public.sessions where id=pg_temp.id('s3')),gen_random_uuid());
reset role;
select pg_temp.check((select status = 'stopped' and status_reason = 'session_archived' from public.parent_messages where session_id = pg_temp.id('s3')), 'archived event stays stopped');

-- A number change stops pending messages for the old number; the new number needs its own opt-in.
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.session('academy', 's4', '{"r1":"absent"}');
reset role;
update public.annual_student_records set parent_phone = '+201188170009' where id = pg_temp.id('r1');
select pg_temp.check((select status = 'stopped' and status_reason = 'number_changed' from public.parent_messages where session_id = pg_temp.id('s4')), 'old number stopped');
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.check(not (public.get_parent_message_consent(pg_temp.id('academy'),pg_temp.id('r1'))->>'optedIn')::boolean, 'consent does not follow the number');
select pg_temp.session('academy', 's5', '{"r1":"absent"}');
select pg_temp.check(not exists (select 1 from public.parent_messages where session_id = pg_temp.id('s5')), 'no opt-in for the new number');
select public.set_parent_message_consent(pg_temp.id('academy'),pg_temp.id('r1'),true);
select pg_temp.session('academy', 's6', '{"r1":"absent"}');
reset role;
select pg_temp.check((select recipient_phone = '+201188170009' from public.parent_messages where session_id = pg_temp.id('s6')), 'only new events go to the new number');

-- Recheck before sending: a withdrawn opt-in stops queued messages.
select pg_temp.act('instructor');
set local role authenticated;
select public.set_parent_message_consent(pg_temp.id('academy'),pg_temp.id('r1'),false);
reset role;
select pg_temp.check((select status = 'stopped' and status_reason = 'consent_withdrawn' from public.parent_messages where session_id = pg_temp.id('s6')), 'withdrawal stops pending');
select pg_temp.act('owner');
set local role authenticated;
select public.set_parent_message_consent(pg_temp.id('academy'),pg_temp.id('r1'),true);
reset role;

-- Results: a first announcement, a score correction with both marks, unchanged and missing work without messages.
insert into public.assignments(id,academy_id,academic_year_id,title,audience,level_id,max_score,part_count,created_by,updated_by,state)
  values(pg_temp.id('a1'),pg_temp.id('academy'),pg_temp.id('year'),'Homework 1','level','secondary-1',10,1,pg_temp.id('owner'),pg_temp.id('owner'),'active');
insert into public.assignment_recipients(assignment_id,annual_student_record_id,academy_id,academic_year_id,work_status,received_at,published_revision)
  values(pg_temp.id('a1'),pg_temp.id('r1'),pg_temp.id('academy'),pg_temp.id('year'),'submitted',now(),3);
create function pg_temp.announce(revision integer, total numeric, previous numeric, status text) returns void language plpgsql as $$
declare pub uuid := gen_random_uuid(); begin
  insert into public.assignment_result_publications(id,academy_id,academic_year_id,assignment_id,annual_student_record_id,revision,total,max_score,work_status,marks,feedback,content_hash,previous_total,previous_work_status,previous_marks,published_by)
    values(pub,pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('a1'),pg_temp.id('r1'),revision,total,10,status::public.assignment_work_status,'[]','','h'||revision,
      previous,case when previous is not null then 'submitted'::public.assignment_work_status end,case when previous is not null then '[]'::jsonb end,pg_temp.id('owner'));
  insert into public.assignment_result_effects(academy_id,assignment_id,annual_student_record_id,publication_id,effect_type)
    values(pg_temp.id('academy'),pg_temp.id('a1'),pg_temp.id('r1'),pub,case when revision = 1 then 'result_published' else 'result_corrected' end::public.assignment_result_effect_type);
end $$;
select pg_temp.announce(1, 6, null, 'submitted');
select pg_temp.announce(2, 9, 6, 'submitted');
select pg_temp.announce(3, 9, 9, 'submitted');
select pg_temp.check((pg_temp.message('r1','result')).content->>'score' = '6' and (pg_temp.message('r1','result')).content->>'type' = 'assignment', 'result');
select pg_temp.check((pg_temp.message('r1','result_correction')).content->>'previousScore' = '6' and (pg_temp.message('r1','result_correction')).content->>'score' = '9', 'score correction keeps both marks');
select pg_temp.check((select count(*) = 2 from public.parent_messages where annual_student_record_id = pg_temp.id('r1') and kind in ('result','result_correction')), 'unchanged score sends nothing');
select pg_temp.check((select count(*) = 3 from public.assignment_result_effects where assignment_id = pg_temp.id('a1') and processed_at is null), 'assessment effects stay for their own consumers');

-- Exam solutions are not results.
insert into public.exams(id,academy_id,academic_year_id,title,audience,level_id,time_limit_minutes,max_score,question_count,created_by,updated_by)
  values(pg_temp.id('e1'),pg_temp.id('academy'),pg_temp.id('year'),'Exam 1','level','secondary-1',30,20,1,pg_temp.id('owner'),pg_temp.id('owner'));
insert into public.exam_work(exam_id,annual_student_record_id,academy_id,academic_year_id) values(pg_temp.id('e1'),pg_temp.id('r1'),pg_temp.id('academy'),pg_temp.id('year'));
insert into public.exam_submissions(id,academy_id,academic_year_id,exam_id,annual_student_record_id,source,reason,submitted_at,processed_at,scoring_revision,confirmed_by)
  values(pg_temp.id('sub'),pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('e1'),pg_temp.id('r1'),'physical','physical',now(),now(),1,pg_temp.id('owner'));
update public.exam_work set accepted_source='physical', accepted_submission_id=pg_temp.id('sub'), solutions_qualified_at=now() where exam_id=pg_temp.id('e1');
insert into public.exam_result_effects(academy_id,exam_id,annual_student_record_id,publication_id,effect_type)
  values(pg_temp.id('academy'),pg_temp.id('e1'),pg_temp.id('r1'),null,'solutions_qualified');
select pg_temp.check(not exists (select 1 from public.parent_messages where content->>'type' = 'exam'), 'solutions send nothing');

-- Recovery of a finalized absence.
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.session('academy', 's7', '{"r1":"present"}');
reset role;
insert into public.attendance_replacements(academy_id,academic_year_id,annual_student_record_id,original_session_id,replacement_session_id,unit_ids,recorded_by,idempotency_key,fingerprint)
  values(pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('r1'),pg_temp.id('s6'),pg_temp.id('s7'),array[gen_random_uuid()],pg_temp.id('owner'),gen_random_uuid(),'f');
select pg_temp.check((pg_temp.message('r1','recovery')).content->>'title' = 's6' and (pg_temp.message('r1','recovery')).session_id = pg_temp.id('s7'), 'recovery');

-- Failures, retries and uncertain delivery.
update public.parent_messages set status = 'stopped', status_reason = 'test' where status = 'queued' and annual_student_record_id = pg_temp.id('r1') and kind not in ('result', 'result_correction');
-- Hold the correction back so the result is exercised alone first.
update public.parent_messages set next_attempt_at = now() + interval '1 day' where id = (pg_temp.message('r1','result_correction')).id;
set local role service_role;
select set_config('test.claim', public.claim_parent_messages(10, array['+201188170009'])::text, true);
select pg_temp.check(jsonb_array_length(current_setting('test.claim')::jsonb) = 1, 'one result claimed');
select public.complete_parent_message_attempt((current_setting('test.claim')::jsonb->0->>'attemptId')::uuid, 'retry', null, '130429', 'throughput');
select pg_temp.check(public.claim_parent_messages(10, array['+201188170009']) = '[]'::jsonb, 'retry waits for backoff');
reset role;
select pg_temp.check((pg_temp.message('r1','result')).status = 'queued' and (pg_temp.message('r1','result')).attempts = 1, 'requeued');
update public.parent_messages set next_attempt_at = now() - interval '1 second' where id = (pg_temp.message('r1','result')).id;
set local role service_role;
select set_config('test.claim', public.claim_parent_messages(10, array['+201188170009'])::text, true);
select public.complete_parent_message_attempt((current_setting('test.claim')::jsonb->0->>'attemptId')::uuid, 'failed', null, '131026', 'Undeliverable');
-- A late report for the same attempt changes nothing.
select public.complete_parent_message_attempt((current_setting('test.claim')::jsonb->0->>'attemptId')::uuid, 'accepted', 'wamid.late', null, null);
reset role;
select pg_temp.check((pg_temp.message('r1','result')).status = 'failed' and (pg_temp.message('r1','result')).status_reason = '131026', 'failed');

select pg_temp.act('instructor');
set local role authenticated;
select pg_temp.expect_error($s$ select public.retry_parent_message(pg_temp.id('academy'),(pg_temp.message('r1','result')).id) $s$, 'forbidden');
select pg_temp.check(not (public.list_parent_messages(pg_temp.id('academy'),null,null,null,25)->'items'->0 ? 'recipient')
  and not (public.list_parent_messages(pg_temp.id('academy'),null,null,null,25)->'items'->0 ? 'attempts'), 'instructors see status only');
reset role;
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.check(exists (select 1 from jsonb_array_elements(public.list_parent_messages(pg_temp.id('academy'),null,null,null,25)->'items') i
  where (i->>'retryable')::boolean and jsonb_array_length(i->'attempts') = 2 and i->'attempts'->1->>'errorCode' = '131026'), 'manager diagnostics');
select pg_temp.check(public.retry_parent_message(pg_temp.id('academy'),(pg_temp.message('r1','result')).id), 'manager retry');
select pg_temp.check(not public.retry_parent_message(pg_temp.id('academy'),(pg_temp.message('r1','result')).id), 'only failed messages retry');
reset role;

set local role service_role;
select set_config('test.claim', public.claim_parent_messages(10, array['+201188170009'])::text, true);
select public.complete_parent_message_attempt((current_setting('test.claim')::jsonb->0->>'attemptId')::uuid, 'uncertain', null, 'network', null);
reset role;
select pg_temp.check((pg_temp.message('r1','result')).status = 'uncertain', 'uncertain');
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.check(not public.retry_parent_message(pg_temp.id('academy'),(pg_temp.message('r1','result')).id), 'uncertain is not retried');
reset role;
-- The provider's callback data reconciles the uncertain attempt.
set local role service_role;
select public.record_parent_message_status('wamid.u:sent','wamid.u',(current_setting('test.claim')::jsonb->0->>'attemptId')::uuid,'sent',null,null);
reset role;
select pg_temp.check((pg_temp.message('r1','result')).status = 'sent', 'reconciled by webhook');

-- An expired lease is uncertain, never assumed unsent.
update public.parent_messages set next_attempt_at = now() - interval '1 second' where id = (pg_temp.message('r1','result_correction')).id;
set local role service_role;
select set_config('test.claim', public.claim_parent_messages(10, array['+201188170009'])::text, true);
reset role;
select pg_temp.check((pg_temp.message('r1','result_correction')).status = 'sending', 'correction sending');
update public.parent_messages set lease_until = now() - interval '1 second' where id = (pg_temp.message('r1','result_correction')).id;
set local role service_role;
select public.claim_parent_messages(10, array['+201188170009']);
reset role;
select pg_temp.check((pg_temp.message('r1','result_correction')).status = 'uncertain'
  and (select outcome = 'uncertain' from public.parent_message_attempts where message_id = (pg_temp.message('r1','result_correction')).id), 'lease expiry is uncertain');

-- Disabling the academy stops queued messages at dispatch.
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.session('academy', 's8', '{"r1":"absent"}');
select public.set_parent_message_settings(pg_temp.id('academy'), false);
reset role;
set local role service_role;
select pg_temp.check(public.claim_parent_messages(10, array['+201188170009']) = '[]'::jsonb, 'disabled sends nothing');
reset role;
select pg_temp.check((select status = 'stopped' and status_reason = 'disabled' from public.parent_messages where session_id = pg_temp.id('s8')), 'disabled stops');

-- Development academies never message parents, even when enabled and opted in.
insert into edra_private.dev_runs(id,project_ref,recipe_version,seed,reference_date,student_count,scenario_hash,developer_id,academy_id,state,ready_at)
  values(pg_temp.id('run'),repeat('a',20),'test','test',current_date,20,repeat('a',64),pg_temp.id('owner-b'),pg_temp.id('other'),'ready',now());
select pg_temp.act('owner-b');
set local role authenticated;
select public.set_parent_message_settings(pg_temp.id('other'), true);
select public.set_parent_message_consent(pg_temp.id('other'),pg_temp.id('rb'),true);
select pg_temp.check((public.get_parent_message_settings(pg_temp.id('other'))->>'development')::boolean, 'development academy flagged');
select pg_temp.session('other', 'sb', '{"rb":"absent"}');
reset role;
select pg_temp.check(pg_temp.messages('rb') = 0, 'development academy sends nothing');

select pg_temp.expect_error($s$ delete from public.parent_messages $s$, 'validation');
select pg_temp.expect_error($s$ delete from public.parent_message_attempts $s$, 'validation');

rollback;
