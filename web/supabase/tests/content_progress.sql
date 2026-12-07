-- Disposable GitHub Actions database only; all fixtures roll back.
begin;
do $$ begin
  if (select count(*) from edra_db_test.target)<>1 or not exists(select 1 from edra_db_test.target where name like 'edra-db-check-%') then raise exception 'Isolated Edra test target required'; end if;
end $$;
create temporary table learning_ids(name text primary key,id uuid not null default gen_random_uuid());
insert into learning_ids(name) values('owner'),('instructor'),('student'),('second'),('wrong-level'),('outsider'),('academy'),('other-academy'),('lesson'),('second-lesson'),('third-lesson'),('draft'),('track-lesson'),('track'),('request'),('batch'),('redeem'),('extension'),('revoke'),('allowance'),('coupon-type');
grant select on learning_ids to authenticated;
create function pg_temp.lid(label text) returns uuid language sql as $$ select id from pg_temp.learning_ids where name=label $$;
create function pg_temp.lact(label text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims','',true);
  perform set_config('edra.verified_session','',true);
  perform set_config('request.jwt.claim.sub',pg_temp.lid(label)::text,true);
end $$;
create function pg_temp.lcheck(ok boolean,label text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'Learning access assertion: %',label; end if; end $$;
create function pg_temp.lerror(statement text,expected text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then
    if position(expected in sqlerrm)>0 then return; end if;
    raise exception 'Expected %, received %',expected,sqlerrm;
  end;
  raise exception 'Expected % but operation succeeded',expected;
end $$;

insert into auth.users(id) select id from learning_ids where name in ('owner','instructor','student','second','wrong-level','outsider');
insert into public.academies(id,name,slug,icon,subject,created_by) values
  (pg_temp.lid('academy'),'Learning access tests','learning-'||pg_temp.lid('academy'),'school','Math',pg_temp.lid('owner')),
  (pg_temp.lid('other-academy'),'Other learning','learn-b-'||pg_temp.lid('other-academy'),'school','Math',pg_temp.lid('outsider'));
insert into learning_ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.lid('academy');
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
  (pg_temp.lid('academy'),pg_temp.lid('owner'),'owner',pg_temp.lid('owner')),
  (pg_temp.lid('academy'),pg_temp.lid('instructor'),'instructor',pg_temp.lid('owner')),
  (pg_temp.lid('other-academy'),pg_temp.lid('outsider'),'owner',pg_temp.lid('outsider'));
insert into public.academy_levels(academy_id,level_id,sort_order) values(pg_temp.lid('academy'),'secondary-1',0),(pg_temp.lid('academy'),'secondary-2',1);
select pg_temp.lact('owner');
insert into learning_ids(name,id) select 'record-'||label,(public.create_student_record(pg_temp.lid('academy'),pg_temp.lid('year'),'Learning '||label,'0108817000'||n,'01188179999',level,null,null,'online_only')).id
  from (values('student',1,'secondary-1'),('second',2,'secondary-1'),('wrong-level',3,'secondary-2')) v(label,n,level);
update public.academy_student_profiles profile set user_id=pg_temp.lid(substr(ids.name,8)),linked_at=now()
  from public.annual_student_records r join learning_ids ids on ids.id=r.id and ids.name in ('record-student','record-second','record-wrong-level')
  where profile.id=r.academy_student_profile_id;
-- Adding an offering does not move the already enrolled level-wide students.
insert into public.academy_tracks(id,academy_id,level_id,name,sort_order) values(pg_temp.lid('track'),pg_temp.lid('academy'),'secondary-1','Science',0);

-- Provider-independent ready assets; no video upload or real Storage bytes are created.
do $$ declare label text; asset_id uuid; note_id uuid; doc jsonb; begin
  foreach label in array array['lesson','second-lesson','third-lesson','draft','track-lesson'] loop
    perform public.create_content_lesson(pg_temp.lid('academy'),pg_temp.lid('year'),'secondary-1',case when label='track-lesson' then pg_temp.lid('track') else null end,pg_temp.lid(label),'Lesson '||label);
    asset_id:=gen_random_uuid(); note_id:=gen_random_uuid();
    insert into public.content_assets(id,academy_id,lesson_id,created_by,kind,name,mime_type,status,playback_id)
      values(asset_id,pg_temp.lid('academy'),pg_temp.lid(label),pg_temp.lid('owner'),'video','Learning video','video/mp4','ready','test-playback');
    insert into public.content_assets(id,academy_id,lesson_id,created_by,kind,name,mime_type,status,storage_path)
      values(note_id,pg_temp.lid('academy'),pg_temp.lid(label),pg_temp.lid('owner'),'document','Learning PDF','application/pdf','ready',pg_temp.lid('academy')||'/'||pg_temp.lid(label)||'/'||note_id);
    doc:=jsonb_build_object('title','Lesson '||label,'description','','accessDays',case when label='second-lesson' then 30 else 7 end,'items',jsonb_build_array(
      jsonb_build_object('id',asset_id,'kind','explanation','title','Explanation','assetId',asset_id),
      jsonb_build_object('id',note_id,'kind','document','title','Notes','assetId',note_id)));
    perform public.save_content_lesson(pg_temp.lid('academy'),pg_temp.lid(label),1,doc);
    if label<>'draft' then perform public.change_content_lesson(pg_temp.lid('academy'),pg_temp.lid(label),2,'publish'); end if;
  end loop;
end $$;


-- Trusted provider metadata, never browser-supplied duration.
update public.content_assets set duration_seconds=100 where academy_id=pg_temp.lid('academy') and kind='video';
select pg_temp.lact('owner');
select public.issue_content_access(pg_temp.lid('academy'),pg_temp.lid('lesson'),pg_temp.lid('record-student'),gen_random_uuid());
select public.issue_content_access(pg_temp.lid('academy'),pg_temp.lid('lesson'),pg_temp.lid('record-second'),gen_random_uuid());
-- Preparation blocks learning and progress even when a content grant already exists.
set local role authenticated;
select pg_temp.lact('student');
select pg_temp.lerror(format('select public.list_my_lesson_curriculum(%L)',pg_temp.lid('academy')),'student_unavailable');
select pg_temp.lerror(format('select public.get_my_content_lesson(%L,%L)',pg_temp.lid('academy'),pg_temp.lid('lesson')),'student_unavailable');
select pg_temp.lerror(format('select public.start_my_content_progress(%L,%L,%L)',pg_temp.lid('academy'),pg_temp.lid('lesson'),gen_random_uuid()),'student_unavailable');
reset role;
select pg_temp.lact('owner');
select public.start_year_learning(pg_temp.lid('academy'),pg_temp.lid('year'));
set local role authenticated;
select pg_temp.lact('student');
do $$ declare item_id uuid; first_session uuid; newer_session uuid; response jsonb; progress jsonb; lesson jsonb; begin
 lesson:=public.get_my_content_lesson(pg_temp.lid('academy'),pg_temp.lid('lesson'));
 item_id:=(lesson->'items'->0->>'id')::uuid;
 perform pg_temp.lcheck(lesson->'progress'->>'total'='1','documents excluded from denominator');
 first_session:=(public.start_my_content_progress(pg_temp.lid('academy'),pg_temp.lid('lesson'),item_id)->>'sessionId')::uuid;
 response:=public.save_my_content_progress(pg_temp.lid('academy'),pg_temp.lid('lesson'),first_session,1,50,'[[0,50]]');
 perform pg_temp.lcheck(response->>'completed'='false' and response->>'watchedSeconds'='50','partial viewing');
 response:=public.save_my_content_progress(pg_temp.lid('academy'),pg_temp.lid('lesson'),first_session,2,70,'[[20,70]]');
 perform pg_temp.lcheck(response->>'watchedSeconds'='70','overlap counted once');
 response:=public.save_my_content_progress(pg_temp.lid('academy'),pg_temp.lid('lesson'),first_session,1,10,'[[70,100]]');
 perform pg_temp.lcheck(response->>'watchedSeconds'='70' and response->>'positionSeconds'='70','out-of-order checkpoint ignored');
 newer_session:=(public.start_my_content_progress(pg_temp.lid('academy'),pg_temp.lid('lesson'),item_id)->>'sessionId')::uuid;
 response:=public.save_my_content_progress(pg_temp.lid('academy'),pg_temp.lid('lesson'),newer_session,1,95,'[]');
 perform pg_temp.lcheck(response->>'completed'='false','seeking to end does not complete');
 response:=public.save_my_content_progress(pg_temp.lid('academy'),pg_temp.lid('lesson'),first_session,3,89,'[[70,89]]');
 perform pg_temp.lcheck(response->>'watchedSeconds'='89' and response->>'positionSeconds'='95','older device contributes coverage without rewinding resume');
 response:=public.save_my_content_progress(pg_temp.lid('academy'),pg_temp.lid('lesson'),newer_session,2,90,'[[89,90]]');
 perform pg_temp.lcheck(response->>'completed'='true','exactly ninety percent completes');
 lesson:=public.get_my_content_lesson(pg_temp.lid('academy'),pg_temp.lid('lesson'));
 perform pg_temp.lcheck(lesson->'progress'->>'completed'='1','lesson summary reads persisted activity');
 perform pg_temp.lcheck(public.list_my_lesson_curriculum(pg_temp.lid('academy'),'all') @> jsonb_build_object('lessons',jsonb_build_array(jsonb_build_object('id',pg_temp.lid('lesson'),'progress',jsonb_build_object('completed',1)))),'browse projection');
 perform pg_temp.lcheck(public.list_my_lesson_curriculum(pg_temp.lid('academy'),'mine') @> jsonb_build_object('lessons',jsonb_build_array(jsonb_build_object('id',pg_temp.lid('lesson'),'progress',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('completed',true)))))),'My lessons carries per-item completion');
 perform pg_temp.lerror(format('select public.save_my_content_progress(%L,%L,%L,3,101,''[]'')',pg_temp.lid('academy'),pg_temp.lid('lesson'),newer_session),'validation');
 perform pg_temp.lerror(format('select public.save_my_content_progress(%L,%L,%L,3,90,''[[90,101]]'')',pg_temp.lid('academy'),pg_temp.lid('lesson'),newer_session),'validation');
 perform pg_temp.lerror(format('select public.start_my_content_progress(%L,%L,%L)',pg_temp.lid('academy'),pg_temp.lid('lesson'),(lesson->'items'->1->>'id')::uuid),'material_unavailable');
 perform pg_temp.lact('second');
 perform pg_temp.lcheck(public.get_my_content_lesson(pg_temp.lid('academy'),pg_temp.lid('lesson'))->'progress'->>'completed'='0','other student isolated');
 perform pg_temp.lerror(format('select public.save_my_content_progress(%L,%L,%L,3,90,''[]'')',pg_temp.lid('academy'),pg_temp.lid('lesson'),newer_session),'material_unavailable');
 perform pg_temp.lact('outsider');
 perform pg_temp.lerror(format('select public.start_my_content_progress(%L,%L,%L)',pg_temp.lid('academy'),pg_temp.lid('lesson'),item_id),'student_unavailable');
 perform pg_temp.lact('student');
 perform pg_temp.lerror(format('select public.start_my_content_progress(%L,%L,%L)',pg_temp.lid('other-academy'),pg_temp.lid('lesson'),item_id),'student_unavailable');
 perform pg_temp.lerror(format('select public.start_my_content_progress(%L,%L,%L)',pg_temp.lid('academy'),pg_temp.lid('second-lesson'),item_id),'access_required');
 perform pg_temp.lerror('select * from edra_private.content_video_progress','permission denied');
end $$;
reset role;
-- Reusing the same asset in another lesson does not transfer progress.
select pg_temp.lact('owner');
do $$ declare u public.content_lessons; source jsonb; begin
 select * into u from public.content_lessons where id=pg_temp.lid('second-lesson');
 select document->'items' into source from public.content_revisions where lesson_id=pg_temp.lid('lesson') and revision=1;
 perform public.save_content_lesson(u.academy_id,u.id,u.version,u.draft||jsonb_build_object('items',source));
 perform public.change_content_lesson(u.academy_id,u.id,u.version+1,'publish');
end $$;
select public.issue_content_access(pg_temp.lid('academy'),pg_temp.lid('second-lesson'),pg_temp.lid('record-student'),gen_random_uuid());
set local role authenticated;
select pg_temp.lact('student');
select pg_temp.lcheck(public.get_my_content_lesson(pg_temp.lid('academy'),pg_temp.lid('second-lesson'))->'progress'->>'completed'='0','same asset in another lesson starts fresh');
reset role;
-- Title/order changes retain coverage; replacing an asset resets current completion, retaining history.
select pg_temp.lact('owner');
do $$ declare u public.content_lessons; replacement uuid:=gen_random_uuid(); begin
 select * into u from public.content_lessons where id=pg_temp.lid('lesson');
 perform public.save_content_lesson(u.academy_id,u.id,u.version,u.draft||jsonb_build_object('title','Renamed lesson'));
 perform public.change_content_lesson(u.academy_id,u.id,u.version+1,'publish');
 perform pg_temp.lact('student');
 perform pg_temp.lcheck(public.get_my_content_lesson(pg_temp.lid('academy'),u.id)->'progress'->>'completed'='1','renaming preserves completion');
 perform pg_temp.lact('owner');
 select * into u from public.content_lessons where id=u.id;
 insert into public.content_assets(id,academy_id,lesson_id,created_by,kind,name,mime_type,status,playback_id,duration_seconds)
 values(replacement,u.academy_id,u.id,pg_temp.lid('owner'),'video','Replacement','video/mp4','ready','replacement',100);
 perform public.save_content_lesson(u.academy_id,u.id,u.version,jsonb_set(u.draft,'{items,0,assetId}',to_jsonb(replacement::text)));
 perform public.change_content_lesson(u.academy_id,u.id,u.version+1,'publish');
 perform pg_temp.lact('student');
 perform pg_temp.lcheck(public.get_my_content_lesson(pg_temp.lid('academy'),u.id)->'progress'->>'completed'='0','replacement changes current completion');
 perform pg_temp.lcheck((select count(*) from edra_private.content_video_progress where lesson_id=u.id and annual_record_id=pg_temp.lid('record-student'))=1,'old progress preserved');
end $$;
-- Official attached assessment work contributes; drafts do not.
select pg_temp.lact('owner');
do $$ declare u public.content_lessons; assignment_key uuid; exam_key uuid; begin
 select * into u from public.content_lessons where id=pg_temp.lid('lesson');
 assignment_key:=public.create_content_assessment(u.academy_id,u.id,u.version,'assignment','Progress homework');
 exam_key:=public.create_content_assessment(u.academy_id,u.id,u.version+1,'exam','Progress exam');
 perform public.change_content_lesson(u.academy_id,u.id,u.version+2,'publish');
 perform pg_temp.lact('student');
 perform pg_temp.lcheck(public.get_my_content_lesson(u.academy_id,u.id)->'progress'->>'total'='3','two assessments plus explanation; no document');
 perform pg_temp.lact('owner');
 insert into public.exam_work(exam_id,annual_student_record_id,academy_id,academic_year_id)
 values(exam_key,pg_temp.lid('record-student'),u.academy_id,pg_temp.lid('year'));
 perform pg_temp.lact('student');
 perform pg_temp.lcheck(public.get_my_content_lesson(u.academy_id,u.id)->'progress'->>'completed'='0','draft exam work is incomplete');
 perform pg_temp.lact('owner');
 insert into public.assignment_recipients(assignment_id,annual_student_record_id,academy_id,academic_year_id,work_status,received_at,work_recorded_at,work_recorded_by)
 values(assignment_key,pg_temp.lid('record-student'),u.academy_id,pg_temp.lid('year'),'late',now(),now(),pg_temp.lid('owner'))
 on conflict(assignment_id,annual_student_record_id) do update set work_status='late',received_at=now(),work_recorded_at=now(),work_recorded_by=pg_temp.lid('owner');
 insert into public.exam_submissions(academy_id,academic_year_id,exam_id,annual_student_record_id,source,reason,submitted_at,processed_at,scoring_revision,confirmed_by)
 values(u.academy_id,pg_temp.lid('year'),exam_key,pg_temp.lid('record-student'),'physical','physical',now(),now(),1,pg_temp.lid('owner'));
 perform pg_temp.lact('student');
 perform pg_temp.lcheck(public.get_my_content_lesson(u.academy_id,u.id)->'progress'->>'completed'='2','official assignment and exam submissions complete');
end $$;
-- Immutable expired grant fixture on another lesson: preserved history does not authorize playback.
insert into public.content_access_accounts(academy_id,academic_year_id,annual_record_id,lesson_id)
 values(pg_temp.lid('academy'),pg_temp.lid('year'),pg_temp.lid('record-student'),pg_temp.lid('third-lesson'));
insert into public.content_access_grants(id,academy_id,academic_year_id,annual_record_id,lesson_id,kind,actor_id,issued_at,starts_at,expires_at,duration_seconds)
 values(pg_temp.lid('allowance'),pg_temp.lid('academy'),pg_temp.lid('year'),pg_temp.lid('record-student'),pg_temp.lid('third-lesson'),'staff',pg_temp.lid('owner'),now()-interval '2 days',now()-interval '2 days',now()-interval '1 day',86400);
update public.content_access_accounts set current_grant_id=pg_temp.lid('allowance') where lesson_id=pg_temp.lid('third-lesson') and annual_record_id=pg_temp.lid('record-student');
set local role authenticated;
select pg_temp.lact('student');
do $$ declare lesson jsonb; begin
 lesson:=public.get_my_content_lesson(pg_temp.lid('academy'),pg_temp.lid('third-lesson'));
 perform pg_temp.lerror(format('select public.start_my_content_progress(%L,%L,%L)',pg_temp.lid('academy'),pg_temp.lid('third-lesson'),lesson->'items'->0->>'id'),'access_required');
end $$;
reset role;
-- Revocation blocks both a previously issued progress session and fresh playback.
insert into public.content_access_revocations(id,grant_id,actor_id,reason)
 select gen_random_uuid(),current_grant_id,pg_temp.lid('owner'),'Progress test' from public.content_access_accounts
 where lesson_id=pg_temp.lid('second-lesson') and annual_record_id=pg_temp.lid('record-student');
set local role authenticated;
select pg_temp.lact('student');
do $$ declare lesson jsonb; begin
 lesson:=public.get_my_content_lesson(pg_temp.lid('academy'),pg_temp.lid('second-lesson'));
 perform pg_temp.lerror(format('select public.start_my_content_progress(%L,%L,%L)',pg_temp.lid('academy'),pg_temp.lid('second-lesson'),lesson->'items'->0->>'id'),'access_required');
end $$;
reset role;
-- YouTube lessons reuse publication, student access and watched-range authority.
set local role authenticated;
select pg_temp.lact('owner');
do $$ declare a uuid:=pg_temp.lid('academy'); u uuid:=pg_temp.lid('draft'); item uuid:=gen_random_uuid();
  unknown_item uuid:=gen_random_uuid(); existing public.content_lessons; doc jsonb; receipt jsonb; session_id uuid;
begin
  perform pg_temp.lerror(format('select public.register_youtube_lesson(%L,%L,%L,%L,%L,100)',a,u,item,'invalid','Bad video'),'validation');
  perform public.register_youtube_lesson(a,u,item,'4BUq8tldjyo','YouTube lesson',100);
  perform public.register_youtube_lesson(a,u,unknown_item,'dQw4w9WgXcQ','Video with no duration');
  select * into strict existing from public.content_lessons where id=u;
  doc:=jsonb_set(existing.draft,'{items}',jsonb_build_array(
    jsonb_build_object('id',item,'kind','explanation','title','YouTube lesson','assetId',item),
    jsonb_build_object('id',unknown_item,'kind','explanation','title','Video with no duration','assetId',unknown_item)));
  perform public.save_content_lesson(a,u,existing.version,doc);
  perform public.change_content_lesson(a,u,existing.version+1,'publish');
  perform public.issue_content_access(a,u,pg_temp.lid('record-student'),gen_random_uuid());
  perform pg_temp.lact('outsider');
  perform pg_temp.lerror(format('select public.start_my_content_progress(%L,%L,%L)',a,u,item),'student_unavailable');
  perform pg_temp.lact('second');
  perform pg_temp.lerror(format('select public.authorize_content_material(%L,%L,%L)',a,u,item),'access_required');
  perform pg_temp.lact('student');
  perform pg_temp.lcheck(public.authorize_content_material(a,u,item)->>'youtubeId'='4BUq8tldjyo','authorized YouTube embed');
  receipt:=public.start_my_content_progress(a,u,item);
  perform pg_temp.lcheck(receipt->>'youtubeId'='4BUq8tldjyo' and (receipt->>'durationSeconds')::numeric=100,'YouTube progress opens with duration');
  session_id:=(receipt->>'sessionId')::uuid;
  receipt:=public.save_my_content_progress(a,u,session_id,1,95,'[]');
  perform pg_temp.lcheck(receipt->>'completed'='false','seeking in a YouTube lesson does not complete it');
  receipt:=public.save_my_content_progress(a,u,session_id,2,90,'[[0,90]]');
  perform pg_temp.lcheck(receipt->>'completed'='true','saved YouTube coverage completes a lesson');
  perform public.start_my_content_progress(a,u,unknown_item);
  perform pg_temp.lcheck(public.get_my_content_lesson(a,u)->'progress'->'items' @> jsonb_build_array(
    jsonb_build_object('itemId',unknown_item,'opened',true,'completed',false)),'unknown duration records an open only');
end $$;
reset role;
-- Suspension and expiry deny writes without clearing history.
update public.academy_student_profiles p set access_suspended_at=clock_timestamp() from public.annual_student_records r where r.academy_student_profile_id=p.id and r.id=pg_temp.lid('record-student');
set local role authenticated;
select pg_temp.lact('student');
select pg_temp.lerror(format('select public.get_my_content_lesson(%L,%L)',pg_temp.lid('academy'),pg_temp.lid('lesson')),'student_unavailable');
reset role;
select pg_temp.lcheck(not has_function_privilege('authenticated','edra_private.content_lesson_progress(uuid,uuid,jsonb)','EXECUTE'),'private projection inaccessible');
rollback;
select 'Content progress assertions passed' as result;
