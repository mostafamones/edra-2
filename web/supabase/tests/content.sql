-- Disposable GitHub Actions database only; all fixtures roll back.
begin;

-- Fixture years start student learning when created; preparation is covered by student_booking.sql.
create function public.edra_test_start_fixture_year() returns trigger language plpgsql as $fixture$
begin
  new.student_learning_started_at := coalesce(new.student_learning_started_at, now());
  new.student_learning_start_source := coalesce(new.student_learning_start_source, 'legacy');
  return new;
end $fixture$;
create trigger edra_test_fixture_year_started before insert on public.academic_years
for each row execute function public.edra_test_start_fixture_year();
do $$ begin
  if (select count(*) from edra_db_test.target)<>1 or not exists(select 1 from edra_db_test.target where name like 'edra-db-check-%') then raise exception 'Isolated Edra test target required'; end if;
end $$;
create temporary table content_test_context(actor uuid,other_actor uuid,outsider uuid,academy uuid,other_academy uuid,year_id uuid,lesson_id uuid,asset_id uuid,copy_id uuid,assessment_id uuid);
insert into content_test_context select gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid();
grant select,update on content_test_context to authenticated;
insert into auth.users(id) select actor from content_test_context union all select other_actor from content_test_context union all select outsider from content_test_context;
insert into public.academies(id,name,slug,icon,subject,created_by)
select academy,'Content test','content-'||academy,'school','Math',actor from content_test_context
union all select other_academy,'Other content test','other-content-'||other_academy,'school','Math',outsider from content_test_context;
update content_test_context c set year_id=(select id from public.academic_years where academy_id=c.academy and closed_at is null);
insert into public.academy_memberships(academy_id,user_id,role,created_by)
select academy,actor,'instructor'::public.academy_role,actor from content_test_context
union all select academy,other_actor,'admin'::public.academy_role,actor from content_test_context
union all select other_academy,outsider,'owner'::public.academy_role,outsider from content_test_context;
insert into public.academy_levels(academy_id,level_id,sort_order) select academy,'secondary-1',0 from content_test_context;
create function pg_temp.expect_content_error(statement text,expected text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then
    if position(expected in sqlerrm)>0 then return; end if;
    raise exception 'Expected %, received %',expected,sqlerrm;
  end;
  raise exception 'Expected error % but command succeeded',expected;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub',actor::text,true) from content_test_context;
do $$ declare c record; v integer; begin
  select * into c from content_test_context;
  perform public.create_content_lesson(c.academy,c.year_id,'secondary-1',null,c.lesson_id,'Lesson');
  if not exists(select 1 from public.content_lessons where id=c.lesson_id and state='draft' and draft->'items'='[]') then raise exception 'Empty draft not created'; end if;
  perform public.save_content_lesson(c.academy,c.lesson_id,1,'{"title":"Lesson","description":"","items":[]}');
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,2,%L)',c.academy,c.lesson_id,'{"title":123,"description":"","items":[]}'),'validation');
  perform pg_temp.expect_content_error(format('select public.create_content_lesson(%L,%L,''secondary-1'',null,%L,null)',c.academy,c.year_id,gen_random_uuid()),'validation');
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,null,%L)',c.academy,c.lesson_id,'{"title":"No version","description":"","items":[]}'),'validation');
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,1,%L)',c.academy,c.lesson_id,'{"title":"Stale","description":"","items":[]}'),'content_conflict');
  perform public.change_content_lesson(c.academy,c.lesson_id,2,'submit');
  perform public.save_content_lesson(c.academy,c.lesson_id,3,'{"title":"Edited during review","description":"","items":[]}');
  perform pg_temp.expect_content_error(format('select public.change_content_lesson(%L,%L,4,''publish'')',c.academy,c.lesson_id),'forbidden');
  perform pg_temp.expect_content_error(format('select public.change_content_lesson(%L,%L,4,''archive'')',c.academy,c.lesson_id),'forbidden');
  -- New assessments inherit program/year and attach atomically.
  update content_test_context set assessment_id=public.create_content_assessment(c.academy,c.lesson_id,4,'assignment','Homework');
  if not exists(select 1 from public.assignments a where a.id=(select assessment_id from content_test_context) and a.academic_year_id=c.year_id and a.level_id='secondary-1' and a.due_at is null) then raise exception 'Assessment context not inherited'; end if;
end $$;

select set_config('request.jwt.claim.sub',outsider::text,true) from content_test_context;
do $$ declare c record; begin
  select * into c from content_test_context;
  if exists(select 1 from public.content_lessons where academy_id=c.academy) then raise exception 'Cross-academy read leaked'; end if;
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,5,%L)',c.academy,c.lesson_id,'{"title":"Attack","description":"","items":[]}'),'forbidden');
end $$;
reset role;
-- Fake provider metadata tests domain readiness without contacting or storing videos at the video provider.
insert into public.content_assets(id,academy_id,lesson_id,created_by,kind,name,mime_type,status,playback_id)
select asset_id,academy,lesson_id,actor,'video','Lesson.mp4','video/mp4','ready','test-only' from content_test_context;
set local role authenticated;
select set_config('request.jwt.claim.sub',other_actor::text,true) from content_test_context;
do $$ declare c record; u public.content_lessons; doc jsonb; p public.content_programs; copied_assessment uuid; begin
  select * into c from content_test_context;
  perform pg_temp.expect_content_error(format('select public.change_content_lesson(%L,%L,5,''publish'')',c.academy,c.lesson_id),'explanation_required');
  select * into u from public.content_lessons where id=c.lesson_id;
  doc:=u.draft||jsonb_build_object('items',(u.draft->'items')||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'kind','explanation','title','Explanation','assetId',c.asset_id)));
  perform public.save_content_lesson(c.academy,c.lesson_id,5,doc);
  perform public.change_content_lesson(c.academy,c.lesson_id,6,'publish');
  perform public.save_content_lesson(c.academy,c.lesson_id,7,doc||'{"title":"Unpublished edit"}');
  if (select document->>'title' from public.content_revisions where lesson_id=c.lesson_id and revision=1)='Unpublished edit' then raise exception 'Draft edit leaked into publication'; end if;
  perform public.copy_content_lesson(c.academy,c.lesson_id,c.year_id,'secondary-1',null,c.copy_id);
  if (select draft->>'title' from public.content_lessons where id=c.copy_id)<>'Edited during review' then raise exception 'Copy used unpublished source'; end if;
  select assessment_id into copied_assessment from public.content_assessments where lesson_id=c.copy_id;
  if copied_assessment=c.assessment_id or copied_assessment is null then raise exception 'Copy did not create fresh assessment'; end if;
  if exists(select 1 from public.assignment_marks where assignment_id=copied_assessment) then raise exception 'Marks copied'; end if;
  if (select due_at from public.assignments where id=copied_assessment) is not null then raise exception 'Copied dates not cleared'; end if;
  if not exists(select 1 from public.assignments where id=copied_assessment and audience='level' and level_id='secondary-1' and track_id is null) then raise exception 'Copied audience not reset'; end if;
  perform public.change_content_lesson(c.academy,c.lesson_id,8,'archive');
  perform public.change_content_lesson(c.academy,c.lesson_id,9,'restore');
  if not exists(select 1 from public.content_lessons where id=c.lesson_id and state='draft' and published_revision=1) then raise exception 'Restore did not preserve history and return draft'; end if;
  -- Fresh exams and answer videos also copy together, preserving their relationships. Quizzes are retired.
  perform pg_temp.expect_content_error(format('select public.create_content_assessment(%L,%L,10,''quiz'',''Practice quiz'')',c.academy,c.lesson_id),'quiz_retired');
  perform public.create_content_assessment(c.academy,c.lesson_id,10,'exam','Practice exam');
  select * into u from public.content_lessons where id=c.lesson_id;
  select assessment_id into copied_assessment from public.content_assessments where lesson_id=c.lesson_id and kind='exam';
  doc:=u.draft||jsonb_build_object('items',(u.draft->'items')||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'kind','answer','title','Exam solution','assetId',c.asset_id,'assessmentKind','exam','assessmentId',copied_assessment)));
  perform public.save_content_lesson(c.academy,c.lesson_id,11,doc);
  perform public.change_content_lesson(c.academy,c.lesson_id,12,'publish');
  perform public.copy_content_lesson(c.academy,c.lesson_id,c.year_id,'secondary-1',null,gen_random_uuid());
  if not exists(select 1 from public.content_lessons x where x.source_lesson_id=c.lesson_id and x.id<>c.copy_id and (select count(*) from public.content_assessments l where l.lesson_id=x.id)=2) then raise exception 'Whole-lesson copy lost assessment types'; end if;
  if exists(select 1 from public.content_lessons x join public.content_assessments l on l.lesson_id=x.id join public.exams e on e.id=l.assessment_id
    where x.source_lesson_id=c.lesson_id and x.id<>c.copy_id and (e.opens_at is not null or e.id=copied_assessment)) then raise exception 'Copied exam kept identity or availability'; end if;
  perform public.copy_content_material(c.academy,c.lesson_id,(doc->'items'->-1->>'id')::uuid,c.copy_id,2);
  if not exists(select 1 from public.content_assessments where lesson_id=c.copy_id and kind='exam' and assessment_id<>copied_assessment) then raise exception 'Answer-video reuse lost fresh assessment'; end if;
  if not exists(select 1 from public.content_lessons x, jsonb_array_elements(x.draft->'items') a, jsonb_array_elements(x.draft->'items') e
    where x.id=c.copy_id and a->>'kind'='answer' and e->>'kind'='assessment' and a->>'assessmentKind'='exam' and a->>'assessmentId'=e->>'assessmentId') then raise exception 'Answer video lost its copied exam'; end if;
  -- Even after working-draft removal, published history pins the original video.
  perform public.save_content_lesson(c.academy,c.lesson_id,13,doc||jsonb_build_object('items',(select coalesce(jsonb_agg(i),'[]'::jsonb) from jsonb_array_elements(doc->'items') i where not(i ? 'assetId'))));
  perform pg_temp.expect_content_error(format('select public.request_content_video_deletion(%L,%L)',c.academy,c.asset_id),'asset_in_use');
  perform public.save_content_lesson(c.academy,c.lesson_id,14,doc);
end $$;
select set_config('request.jwt.claim.sub',actor::text,true) from content_test_context;
do $$ declare c record; doc jsonb; live_doc jsonb; v integer; upload_id uuid:=gen_random_uuid(); invalid_days jsonb; begin
  select * into c from content_test_context;
  select draft,version into doc,v from public.content_lessons where id=c.lesson_id;
  select document into live_doc from public.content_revisions where lesson_id=c.lesson_id order by revision desc limit 1;
  if (doc->>'accessDays')::integer<>7 then raise exception 'New lesson duration is not seven days'; end if;
  foreach invalid_days in array array['0'::jsonb,'-1'::jsonb,'1.5'::jsonb,'null'::jsonb,'"30"'::jsonb,'2147483648'::jsonb] loop
    perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,%s,%L)',c.academy,c.lesson_id,v,(doc||jsonb_build_object('accessDays',invalid_days))::text),'validation');
  end loop;
  -- The author can maintain published working material without replacing history.
  v:=public.save_content_lesson(c.academy,c.lesson_id,v,doc||jsonb_build_object('title','Instructor revision','accessDays',45));
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,%s,%L)',c.academy,c.lesson_id,v-1,doc::text),'content_conflict');
  -- A legacy caller omitting the field must not reset the configured duration.
  v:=public.save_content_lesson(c.academy,c.lesson_id,v,(doc-'accessDays')||jsonb_build_object('title','Instructor revision'));
  if (select (draft->>'accessDays')::integer from public.content_lessons where id=c.lesson_id)<>45 then raise exception 'Legacy save reset configured duration'; end if;
  v:=public.change_content_lesson(c.academy,c.lesson_id,v,'submit');
  if not exists(select 1 from public.content_lessons where id=c.lesson_id and state='published' and review_requested_at is not null) then raise exception 'Review request hid publication or disappeared'; end if;
  if (select document from public.content_revisions where lesson_id=c.lesson_id order by revision desc limit 1)<>live_doc then raise exception 'Instructor edit changed published snapshot'; end if;
  perform public.register_content_asset(c.academy,c.lesson_id,upload_id,'document','Published author upload.pdf','application/pdf');
  if not edra_private.content_storage_write((select storage_path from public.content_assets where id=upload_id)) then raise exception 'Author cannot upload to own published lesson'; end if;
  perform pg_temp.expect_content_error(format('select public.change_content_lesson(%L,%L,%s,''publish'')',c.academy,c.lesson_id,v),'forbidden');
  perform pg_temp.expect_content_error(format('select public.change_content_lesson(%L,%L,%s,''archive'')',c.academy,c.lesson_id,v),'forbidden');
  -- The manager can request changes while keeping the live release available.
  perform set_config('request.jwt.claim.sub',c.other_actor::text,true);
  v:=public.change_content_lesson(c.academy,c.lesson_id,v,'request_changes','Review the revision.');
  if not exists(select 1 from public.content_lessons where id=c.lesson_id and state='published' and review_requested_at is null) then raise exception 'Request changes altered publication visibility'; end if;
  perform set_config('request.jwt.claim.sub',c.actor::text,true);
  v:=public.change_content_lesson(c.academy,c.lesson_id,v,'submit');
  perform set_config('request.jwt.claim.sub',c.other_actor::text,true);
  v:=public.change_content_lesson(c.academy,c.lesson_id,v,'publish');
  if not exists(select 1 from public.content_lessons where id=c.lesson_id and review_requested_at is null and published_version=v) then raise exception 'Publish did not acknowledge review'; end if;
  if (select (document->>'accessDays')::integer from public.content_revisions where lesson_id=c.lesson_id order by revision desc limit 1)<>45 then raise exception 'Published duration missing'; end if;
  perform set_config('request.jwt.claim.sub',c.actor::text,true);
end $$;
reset role;
-- Exercise deferred guards too: ROLLBACK alone never fires deferred triggers.
do $$ declare c record; group_id uuid:=gen_random_uuid(); begin
  select * into c from content_test_context;
  insert into public.groups(id,academy_id,academic_year_id,level_id,name)
    values(group_id,c.academy,c.year_id,'secondary-1','Content group');
  update public.assignments set audience='groups',level_id=null,track_id=null where id=c.assessment_id;
  insert into public.assignment_audience_groups(assignment_id,academy_id,academic_year_id,group_id)
    values(c.assessment_id,c.academy,c.year_id,group_id);
  update public.groups set notes='Covered audience' where id=group_id;
end $$;
set constraints all immediate;
do $$ declare c record; begin
  select * into c from content_test_context;
  insert into public.academy_levels(academy_id,level_id,sort_order) values(c.academy,'secondary-2',1);
  perform pg_temp.expect_content_error(format('update public.groups set level_id=''secondary-2'' where academy_id=%L',c.academy),'incompatible_assessment');
end $$;
-- Ownership, closed years, duplicate attachments, and live membership removal.
update public.academy_memberships set role='instructor' where user_id=(select other_actor from content_test_context) and academy_id=(select academy from content_test_context);
set local role authenticated;
select set_config('request.jwt.claim.sub',actor::text,true) from content_test_context;
do $$ declare c record; private_draft uuid:=gen_random_uuid(); target public.content_lessons; begin
  select * into c from content_test_context;
  perform public.create_content_lesson(c.academy,c.year_id,'secondary-1',null,private_draft,'Owner draft');
  perform set_config('request.jwt.claim.sub',c.other_actor::text,true);
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,1,%L)',c.academy,private_draft,'{"title":"Another instructor","description":"","items":[]}'),'forbidden');
  select * into target from public.content_lessons where id=c.lesson_id;
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,%s,%L)',c.academy,c.lesson_id,target.version,target.draft::text),'forbidden');
  perform pg_temp.expect_content_error(format('select public.change_content_lesson(%L,%L,%s,''submit'')',c.academy,c.lesson_id,target.version),'forbidden');
  perform pg_temp.expect_content_error(format('select public.register_content_asset(%L,%L,%L,''document'',''Other author.pdf'',''application/pdf'')',c.academy,c.lesson_id,gen_random_uuid()),'forbidden');
  perform set_config('request.jwt.claim.sub',c.actor::text,true);
  select * into target from public.content_lessons where id=private_draft;
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,1,%L)',c.academy,private_draft,
    (target.draft||jsonb_build_object('items',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'kind','assessment','title','Duplicate','assessmentKind','assignment','assessmentId',c.assessment_id))))::text),'assessment_already_attached');
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,1,%L)',c.academy,private_draft,
    (target.draft||jsonb_build_object('items',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'kind','explanation','title','Unavailable','assetId',gen_random_uuid()))))::text),'invalid_asset');
  c.asset_id:=gen_random_uuid();
  perform public.register_content_asset(c.academy,private_draft,c.asset_id,'document','Policy document.pdf','application/pdf');
  update content_test_context set copy_id=private_draft,asset_id=c.asset_id;
end $$;
reset role;
insert into storage.objects(bucket_id,name)
  select 'content-documents',a.storage_path from public.content_assets a join content_test_context c on a.id=c.asset_id;
set local role authenticated;
do $$ begin
  if not exists(select 1 from storage.objects where bucket_id='content-documents' and name=(select storage_path from public.content_assets where id=(select asset_id from content_test_context))) then raise exception 'Staff cannot read their private document object'; end if;
end $$;
-- Answers may be documents; explanations may not. Documents attach only directly after an explanation video.
select set_config('request.jwt.claim.sub',actor::text,true) from content_test_context;
do $$ declare c record; lesson_id uuid:=gen_random_uuid(); document_id uuid:=gen_random_uuid(); notes_id uuid:=gen_random_uuid(); video_id uuid:=gen_random_uuid(); u public.content_lessons; quiz jsonb; video jsonb; notes jsonb; begin
  select * into c from content_test_context;
  perform public.create_content_lesson(c.academy,c.year_id,'secondary-1',null,lesson_id,'Answer document draft');
  perform public.register_content_asset(c.academy,lesson_id,document_id,'document','Solutions.pdf','application/pdf');
  perform public.register_content_asset(c.academy,lesson_id,notes_id,'document','Notes.pdf','application/pdf');
  perform public.register_content_asset(c.academy,lesson_id,video_id,'video','Lesson.mp4','video/mp4');
  video:=jsonb_build_object('id',gen_random_uuid(),'kind','explanation','title','Lesson','assetId',video_id);
  notes:=jsonb_build_object('id',gen_random_uuid(),'kind','document','title','Notes','assetId',notes_id,'attached',true);
  perform public.create_content_assessment(c.academy,lesson_id,1,'exam','Answer document exam');
  select * into u from public.content_lessons where id=lesson_id;
  select i into strict quiz from jsonb_array_elements(u.draft->'items') i where i->>'kind'='assessment';
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,%s,%L)',c.academy,lesson_id,u.version,
    (u.draft||jsonb_build_object('items',(u.draft->'items')||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'kind','explanation','title','Not a video','assetId',document_id))))::text),'invalid_asset');
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,%s,%L)',c.academy,lesson_id,u.version,
    (u.draft||jsonb_build_object('items',(u.draft->'items')||jsonb_build_array(notes)))::text),'invalid_attachment');
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,%s,%L)',c.academy,lesson_id,u.version,
    (u.draft||jsonb_build_object('items',(u.draft->'items')||jsonb_build_array(video,notes||'{"attached":false}')))::text),'validation');
  perform public.save_content_lesson(c.academy,lesson_id,u.version,u.draft||jsonb_build_object('items',(u.draft->'items')||jsonb_build_array(
    jsonb_build_object('id',gen_random_uuid(),'kind','answer','title','Solutions','assetId',document_id,'assessmentKind','exam','assessmentId',quiz->>'assessmentId'),
    video,notes)));
end $$;
reset role;
create temporary table content_deletion_test(academy uuid,id uuid,token uuid);
grant select,insert on content_deletion_test to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub',actor::text,true) from content_test_context;
do $$ declare c record; lesson_id uuid:=gen_random_uuid(); video_id uuid:=gen_random_uuid(); token uuid; doc jsonb; begin
  select * into c from content_test_context;
  perform public.create_content_lesson(c.academy,c.year_id,'secondary-1',null,lesson_id,'Deletion draft');
  perform public.register_content_asset(c.academy,lesson_id,video_id,'video','Delete me.mp4','video/mp4');
  select draft into doc from public.content_lessons where id=lesson_id;
  perform public.save_content_lesson(c.academy,lesson_id,1,doc||jsonb_build_object('items',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'kind','explanation','title','Delete me','assetId',video_id))));
  perform pg_temp.expect_content_error(format('select public.request_content_video_deletion(%L,%L)',c.academy,video_id),'asset_in_use');
  perform public.save_content_lesson(c.academy,lesson_id,2,doc);
  perform set_config('request.jwt.claim.sub',c.other_actor::text,true);
  perform pg_temp.expect_content_error(format('select public.request_content_video_deletion(%L,%L)',c.academy,video_id),'forbidden');
  perform set_config('request.jwt.claim.sub',c.outsider::text,true);
  perform pg_temp.expect_content_error(format('select public.request_content_video_deletion(%L,%L)',c.academy,video_id),'forbidden');
  perform set_config('request.jwt.claim.sub',c.actor::text,true);
  token:=public.request_content_video_deletion(c.academy,video_id);
  if token is null or public.request_content_video_deletion(c.academy,video_id)<>token then raise exception 'Deletion retry lost reservation'; end if;
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,3,%L)',c.academy,lesson_id,(doc||jsonb_build_object('items',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'kind','explanation','title','Race deletion','assetId',video_id))))::text),'asset_deleting');
  insert into content_deletion_test values(c.academy,video_id,token);
end $$;
reset role;
do $$ declare c record; begin
  select * into c from content_deletion_test;
  if has_function_privilege('authenticated','public.complete_content_video_deletion(uuid,uuid,uuid)','EXECUTE') then raise exception 'Client can bypass provider deletion'; end if;
  perform pg_temp.expect_content_error(format('select public.complete_content_video_deletion(%L,%L,%L)',c.academy,c.id,gen_random_uuid()),'forbidden');
  perform public.complete_content_video_deletion(c.academy,c.id,c.token);
  perform public.complete_content_video_deletion(c.academy,c.id,c.token);
  if exists(select 1 from public.content_assets where id=c.id) then raise exception 'Deleted upload metadata remains'; end if;
end $$;
update public.academic_years set closed_at=now() where id=(select year_id from content_test_context);
set local role authenticated;
select set_config('request.jwt.claim.sub',actor::text,true) from content_test_context;
do $$ declare c record; begin
  select * into c from content_test_context;
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,1,%L)',c.academy,c.copy_id,'{"title":"Closed year","description":"","items":[]}'),'year_closed');
end $$;
reset role;
update public.academy_memberships set suspended_at=now() where user_id=(select actor from content_test_context) and academy_id=(select academy from content_test_context);
set local role authenticated;
select set_config('request.jwt.claim.sub',actor::text,true) from content_test_context;
do $$ declare c record; begin
  select * into c from content_test_context;
  if exists(select 1 from public.content_lessons where academy_id=c.academy) then raise exception 'Suspended membership retained content reads'; end if;
  if exists(select 1 from storage.objects where bucket_id='content-documents' and name like c.academy::text||'/%') then raise exception 'Suspended membership retained document reads'; end if;
  perform pg_temp.expect_content_error(format('select public.save_content_lesson(%L,%L,1,%L)',c.academy,c.copy_id,'{"title":"Suspended actor","description":"","items":[]}'),'forbidden');
end $$;
reset role;
do $$ begin
  if has_table_privilege('authenticated','public.content_lessons','UPDATE') or has_table_privilege('anon','public.content_lessons','SELECT') then raise exception 'Unsafe content grants'; end if;
end $$;
rollback;
select 'Content lifecycle, ownership, isolation, publication and copy checks passed' as result;
