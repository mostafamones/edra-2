-- Student lesson curriculum read (migration 20261212150000): caller, open/started year, grade-wide or
-- matching-track audience and suspension are applied before search, counts, paging and ancestor projection;
-- only branches leading to visible lessons are returned; Next lesson follows authored order across visible
-- lessons; resume and spotlight open paths only on their page; private helpers stay private. The artwork read
-- (migration 20261227130000) returns only visible ancestor sections' and visible published lessons' own artwork. Upcoming and blocker values come from the publication and playback
-- streams' helpers; this suite asserts only that they never widen visibility.
-- Disposable GitHub Actions database only; all fixtures roll back.
begin;
do $$ begin
  if (select count(*) from edra_db_test.target)<>1 or not exists(select 1 from edra_db_test.target where name like 'edra-db-check-%') then raise exception 'Isolated Edra test target required'; end if;
end $$;
update edra_private.offering_release set enabled=true;

create temporary table cur_ids(name text primary key,id uuid not null default gen_random_uuid());
insert into cur_ids(name) values('owner'),('student'),('lit-student'),('other-level'),('paused'),('outsider'),('academy'),('other-academy'),
  ('sci'),('lit'),('unit1'),('empty'),('lit-unit'),('g1'),('g2'),('sci1'),('lit1'),('draft'),('foreign');
grant select on cur_ids to authenticated;
create function pg_temp.cid(label text) returns uuid language sql as $$ select id from pg_temp.cur_ids where name=label $$;
create function pg_temp.act(label text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims','',true);
  perform set_config('edra.verified_session','',true);
  perform set_config('request.jwt.claim.sub',coalesce(pg_temp.cid(label)::text,''),true);
end $$;
create function pg_temp.check(ok boolean,label text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'Student curriculum assertion: %',label; end if; end $$;
create function pg_temp.fails_with(statement text,expected text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then
    if position(expected in sqlerrm)>0 then return; end if;
    raise exception 'Expected %, received %',expected,sqlerrm;
  end;
  raise exception 'Expected % but operation succeeded',expected;
end $$;
create function pg_temp.list(scope text,search text default '',lim integer default 100,off integer default 0) returns jsonb language sql as $$
  select public.list_my_lesson_curriculum(pg_temp.cid('academy'),scope,search,off,lim)
$$;
-- Lesson labels of a read, in returned order.
create function pg_temp.titles(result jsonb) returns text language sql as $$
  select coalesce(string_agg(l->>'title',',' order by n),'') from jsonb_array_elements(result->'lessons') with ordinality x(l,n)
$$;
-- Every section id projected anywhere in a read.
create function pg_temp.sections(result jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg(distinct (s->>'id')::uuid),'{}') from jsonb_array_elements(result->'lessons') l, jsonb_array_elements(l->'path') s
$$;

-- Grants: only the two reads are callable, by signed-in users only.
do $$ begin
  if has_function_privilege('anon','public.list_my_lesson_curriculum(uuid,text,text,integer,integer)','execute')
    or not has_function_privilege('authenticated','public.list_my_lesson_curriculum(uuid,text,text,integer,integer)','execute')
    or has_function_privilege('anon','public.get_my_lesson_place(uuid,uuid)','execute')
    or not has_function_privilege('authenticated','public.get_my_lesson_place(uuid,uuid)','execute')
    or has_function_privilege('authenticated','edra_private.my_curriculum_rows(uuid,uuid,boolean)','execute')
    or has_function_privilege('anon','edra_private.my_curriculum_rows(uuid,uuid,boolean)','execute')
    or has_function_privilege('anon','public.list_my_curriculum_artwork(uuid,text)','execute')
    or not has_function_privilege('authenticated','public.list_my_curriculum_artwork(uuid,text)','execute') then raise exception 'Student curriculum assertion: grants'; end if;
end $$;

-- Fixtures: Secondary 1 with Science and Literature tracks, a Secondary 2 student and a separate academy.
insert into auth.users(id) select id from cur_ids where name in ('owner','student','lit-student','other-level','paused','outsider');
insert into public.academies(id,name,slug,icon,subject,created_by) values
  (pg_temp.cid('academy'),'Curriculum students','cur-students-'||pg_temp.cid('academy'),'school','Math',pg_temp.cid('owner')),
  (pg_temp.cid('other-academy'),'Other students','cur-other-'||pg_temp.cid('other-academy'),'school','Math',pg_temp.cid('outsider'));
insert into cur_ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.cid('academy');
insert into cur_ids(name,id) select 'other-year',id from public.academic_years where academy_id=pg_temp.cid('other-academy');
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
  (pg_temp.cid('academy'),pg_temp.cid('owner'),'owner',pg_temp.cid('owner')),
  (pg_temp.cid('other-academy'),pg_temp.cid('outsider'),'owner',pg_temp.cid('outsider'));
insert into public.academy_levels(academy_id,level_id,sort_order) values(pg_temp.cid('academy'),'secondary-1',0),(pg_temp.cid('academy'),'secondary-2',1),(pg_temp.cid('other-academy'),'secondary-1',0);
insert into public.academy_tracks(id,academy_id,level_id,name,sort_order) values
  (pg_temp.cid('sci'),pg_temp.cid('academy'),'secondary-1','Science',0),(pg_temp.cid('lit'),pg_temp.cid('academy'),'secondary-1','Literature',1);
select pg_temp.act('owner');
insert into cur_ids(name,id) select 'record-'||label,(public.create_student_record(p_academy_id=>pg_temp.cid('academy'),p_academic_year_id=>pg_temp.cid('year'),
    p_full_name=>'Curriculum '||label,p_student_phone=>'0108817100'||n,p_parent_phone=>'01188179999',p_level_id=>level,p_track_id=>pg_temp.cid(track),
    p_primary_group_id=>null,p_participation_type=>'online_only')).id
  from (values('student',1,'secondary-1','sci'),('lit-student',2,'secondary-1','lit'),('other-level',3,'secondary-2',null),('paused',4,'secondary-1','sci')) v(label,n,level,track);
update public.academy_student_profiles profile set user_id=pg_temp.cid(substr(ids.name,8)),linked_at=now()
  from public.annual_student_records r join cur_ids ids on ids.id=r.id and ids.name like 'record-%'
  where profile.id=r.academy_student_profile_id;

-- Lessons: g1 and g2 grade-wide, sci1 Science, lit1 Literature, an unpublished draft; each published one has a ready video.
do $$ declare label text; track text; asset_id uuid; begin
  foreach label in array array['g1','g2','sci1','lit1','draft'] loop
    track:=case label when 'sci1' then 'sci' when 'lit1' then 'lit' end;
    perform public.create_content_lesson(pg_temp.cid('academy'),pg_temp.cid('year'),'secondary-1',pg_temp.cid(track),pg_temp.cid(label),'Lesson '||label);
    asset_id:=gen_random_uuid();
    insert into public.content_assets(id,academy_id,lesson_id,created_by,kind,name,mime_type,status,playback_id,duration_seconds)
      values(asset_id,pg_temp.cid('academy'),pg_temp.cid(label),pg_temp.cid('owner'),'video','Video','video/mp4','ready','test-playback',100);
    perform public.save_content_lesson(pg_temp.cid('academy'),pg_temp.cid(label),1,jsonb_build_object('title','Lesson '||label,'description','','accessDays',7,
      'items',jsonb_build_array(jsonb_build_object('id',asset_id,'kind','explanation','title','Explanation','assetId',asset_id))));
    if label<>'draft' then perform public.change_content_lesson(pg_temp.cid('academy'),pg_temp.cid(label),2,'publish'); end if;
  end loop;
end $$;
insert into cur_ids(name,id) select 'p-'||c.name,u.program_id from public.content_lessons u join cur_ids c on c.id=u.id where c.name in ('g1','sci1','lit1');
-- Grade-wide tree: Unit 1[g1], Empty[], g2, draft. Literature tree: Lit unit[lit1].
create function pg_temp.rev(program text) returns integer language sql as $$
  select (public.get_content_curriculum(pg_temp.cid('academy'),pg_temp.cid(program))->>'revision')::integer
$$;
select public.create_curriculum_section(pg_temp.cid('academy'),pg_temp.cid('p-g1'),pg_temp.rev('p-g1'),pg_temp.cid('unit1'),'Unit 1',null,0);
select public.create_curriculum_section(pg_temp.cid('academy'),pg_temp.cid('p-g1'),pg_temp.rev('p-g1'),pg_temp.cid('empty'),'Empty',null,1);
select public.move_curriculum_item(pg_temp.cid('academy'),pg_temp.cid('p-g1'),pg_temp.rev('p-g1'),'lesson',pg_temp.cid('g1'),pg_temp.cid('unit1'),0);
select public.create_curriculum_section(pg_temp.cid('academy'),pg_temp.cid('p-lit1'),pg_temp.rev('p-lit1'),pg_temp.cid('lit-unit'),'Lit unit',null,0);
select public.move_curriculum_item(pg_temp.cid('academy'),pg_temp.cid('p-lit1'),pg_temp.rev('p-lit1'),'lesson',pg_temp.cid('lit1'),pg_temp.cid('lit-unit'),0);
select public.issue_content_access(pg_temp.cid('academy'),pg_temp.cid('g1'),pg_temp.cid('record-student'),gen_random_uuid());
select public.issue_content_access(pg_temp.cid('academy'),pg_temp.cid('lit1'),pg_temp.cid('record-lit-student'),gen_random_uuid());

-- Artwork on every section and lesson, so the read's filtering is what keeps it out.
update public.content_curriculum_sections set artwork='physics/ac-oscillator',artwork_color='#123456' where id in (pg_temp.cid('unit1'),pg_temp.cid('empty'),pg_temp.cid('lit-unit'));
update public.content_lessons set artwork='physics/ac-oscillator' where id in (pg_temp.cid('g1'),pg_temp.cid('g2'),pg_temp.cid('sci1'),pg_temp.cid('lit1'),pg_temp.cid('draft'));
create function pg_temp.art(scope text) returns jsonb language sql as $$ select public.list_my_curriculum_artwork(pg_temp.cid('academy'),scope) $$;
-- Ids listed under one key of an artwork read.
create function pg_temp.art_ids(result jsonb,key text) returns uuid[] language sql as $$
  select coalesce(array_agg((x->>'id')::uuid order by x->>'id'),'{}') from jsonb_array_elements(result->key) x
$$;

-- Before learning starts nothing is readable.
set local role authenticated;
select pg_temp.act('student');
select pg_temp.fails_with($q$select pg_temp.list('mine')$q$,'student_unavailable');
select pg_temp.fails_with($q$select pg_temp.art('mine')$q$,'student_unavailable');
reset role;
select pg_temp.act('owner');
select public.start_year_learning(pg_temp.cid('academy'),pg_temp.cid('year'));
set local role authenticated;

-- My lessons: held access only, with its ancestor branch.
select pg_temp.act('student');
select pg_temp.check(pg_temp.titles(pg_temp.list('mine'))='Lesson g1','My lessons keeps held lessons only');
select pg_temp.check(pg_temp.list('mine')#>'{lessons,0,path}'=jsonb_build_array(jsonb_build_object('id',pg_temp.cid('unit1'),'name','Unit 1')),'a lesson carries its ancestor path');
select pg_temp.check((pg_temp.list('mine')->>'total')::integer=1,'counts follow authorization');

-- Resume is the most recently watched unfinished lesson; its path opens only on the page that holds it.
select pg_temp.check(pg_temp.list('mine')->'resume'='null'::jsonb and pg_temp.list('mine')->'spotlight'='null'::jsonb,'nothing to resume or spotlight yet');
select public.start_my_content_progress(pg_temp.cid('academy'),pg_temp.cid('g1'),(public.get_my_content_lesson(pg_temp.cid('academy'),pg_temp.cid('g1'))#>>'{items,0,id}')::uuid);
select pg_temp.check(pg_temp.list('mine')->'resume' @> jsonb_build_object('id',pg_temp.cid('g1'),'expand',jsonb_build_array(pg_temp.cid('unit1'))),'resume opens its path');
select pg_temp.check(pg_temp.list('mine','nothing')->'resume' @> jsonb_build_object('id',pg_temp.cid('g1'),'expand','[]'::jsonb),'off the page, resume opens nothing');
select pg_temp.check(pg_temp.list('all')->'spotlight'->>'upcoming'='false','Show all spotlights a recent publication');

-- Show all: every eligible publication in authored order (grade-wide program first, then the matching track).
select pg_temp.check(pg_temp.titles(pg_temp.list('all')) like 'Lesson g1,Lesson g2,Lesson sci1%','Show all follows authored order across eligible programs');
select pg_temp.check(position('lit1' in pg_temp.titles(pg_temp.list('all')))=0 and position('draft' in pg_temp.titles(pg_temp.list('all')))=0,
  'other tracks and unpublished drafts stay hidden');
select pg_temp.check(not (pg_temp.sections(pg_temp.list('all')) && array[pg_temp.cid('empty'),pg_temp.cid('lit-unit')]),'only branches leading to visible lessons are projected');
select pg_temp.check(not exists(select 1 from jsonb_array_elements(pg_temp.list('all')->'lessons') l
  where l->'upcoming' <> 'null'::jsonb and (select array_agg(k order by k) from jsonb_object_keys(l) k)<>array['id','path','title','upcoming']),
  'upcoming rows carry public metadata only');
select pg_temp.check(not exists(select 1 from jsonb_array_elements(pg_temp.list('all')->'lessons') l where l->>'id' in (pg_temp.cid('lit1')::text,pg_temp.cid('draft')::text)
  and l->'upcoming' = 'null'::jsonb),'no unauthorized lesson appears as published');

-- Search runs after authorization, matching titles or ancestor names; paging and counts follow it.
select pg_temp.check(pg_temp.titles(pg_temp.list('all','unit 1'))='Lesson g1','search matches ancestor section names');
select pg_temp.check(pg_temp.titles(pg_temp.list('all','lit'))='' and (pg_temp.list('all','lit')->>'total')::integer=0
  and pg_temp.sections(pg_temp.list('all','lit'))='{}','hidden branches never match a search');
select pg_temp.check(pg_temp.titles(pg_temp.list('all','',1))='Lesson g1' and (pg_temp.list('all','',1)->>'hasMore')::boolean
  and pg_temp.titles(pg_temp.list('all','',1,1))='Lesson g2','pages follow authored order');

-- Next lesson follows authored order through visible lessons; invisible lessons have no place.
select pg_temp.check(public.get_my_lesson_place(pg_temp.cid('academy'),pg_temp.cid('g1'))#>>'{next,id}'=pg_temp.cid('g2')::text,'next lesson in authored order');
select pg_temp.check(public.get_my_lesson_place(pg_temp.cid('academy'),pg_temp.cid('g2'))#>>'{next,id}'=pg_temp.cid('sci1')::text,'next lesson crosses into the track program');
select pg_temp.check(public.get_my_lesson_place(pg_temp.cid('academy'),pg_temp.cid('g1'))->'path'->0->>'name'='Unit 1','place carries the path');
select pg_temp.fails_with(format('select public.get_my_lesson_place(%L,%L)',pg_temp.cid('academy'),pg_temp.cid('lit1')),'not_found');
select pg_temp.fails_with(format('select public.get_my_lesson_place(%L,%L)',pg_temp.cid('academy'),pg_temp.cid('draft')),'not_found');

-- Artwork follows the same visibility: held lessons and their ancestors in My lessons, eligible ones in Show all.
select pg_temp.check(pg_temp.art_ids(pg_temp.art('mine'),'sections')=array[pg_temp.cid('unit1')]
  and pg_temp.art_ids(pg_temp.art('mine'),'lessons')=array[pg_temp.cid('g1')],'My lessons artwork covers held lessons only');
select pg_temp.check(pg_temp.art('mine')->'sections'->0=jsonb_build_object('id',pg_temp.cid('unit1'),'artwork','physics/ac-oscillator','color','#123456'),'section artwork carries its color');
select pg_temp.check(pg_temp.art_ids(pg_temp.art('all'),'lessons')=(select array_agg(x order by x::text) from unnest(array[pg_temp.cid('g1'),pg_temp.cid('g2'),pg_temp.cid('sci1')]) x),
  'Show all artwork covers eligible publications');
select pg_temp.check(not (pg_temp.art_ids(pg_temp.art('all'),'sections') && array[pg_temp.cid('empty'),pg_temp.cid('lit-unit')])
  and not (pg_temp.art_ids(pg_temp.art('all'),'lessons') && array[pg_temp.cid('lit1'),pg_temp.cid('draft')]),'hidden sections, other tracks and drafts keep their artwork private');
select pg_temp.check(pg_temp.art('all')->'academy' ? 'artwork','the academy banner artwork is returned');
select pg_temp.fails_with($q$select pg_temp.art('everything')$q$,'validation');

-- Validation.
select pg_temp.fails_with($q$select pg_temp.list('everything')$q$,'validation');
select pg_temp.fails_with($q$select pg_temp.list('all','',0)$q$,'validation');
select pg_temp.fails_with($q$select pg_temp.list('all',repeat('x',101))$q$,'validation');

-- The Literature student sees their own track and section, never Science.
select pg_temp.act('lit-student');
select pg_temp.check(pg_temp.titles(pg_temp.list('mine'))='Lesson lit1' and pg_temp.sections(pg_temp.list('mine'))=array[pg_temp.cid('lit-unit')],'matching track only');
select pg_temp.check(position('sci1' in pg_temp.titles(pg_temp.list('all')))=0,'other tracks stay hidden');
select pg_temp.check(pg_temp.art_ids(pg_temp.art('mine'),'sections')=array[pg_temp.cid('lit-unit')]
  and pg_temp.art_ids(pg_temp.art('mine'),'lessons')=array[pg_temp.cid('lit1')],'My lessons artwork follows held matching-track access');
select pg_temp.check(pg_temp.art_ids(pg_temp.art('all'),'sections')=(select array_agg(x order by x::text) from unnest(array[pg_temp.cid('unit1'),pg_temp.cid('lit-unit')]) x)
  and pg_temp.art_ids(pg_temp.art('all'),'lessons')=(select array_agg(x order by x::text) from unnest(array[pg_temp.cid('g1'),pg_temp.cid('g2'),pg_temp.cid('lit1')]) x),
  'artwork follows the matching track');
select pg_temp.fails_with(format('select public.get_my_lesson_place(%L,%L)',pg_temp.cid('academy'),pg_temp.cid('sci1')),'not_found');

-- Another grade sees nothing of Secondary 1.
select pg_temp.act('other-level');
select pg_temp.check(pg_temp.titles(pg_temp.list('all'))='' and pg_temp.sections(pg_temp.list('all'))='{}','other grades see nothing');
select pg_temp.check(pg_temp.art_ids(pg_temp.art('all'),'sections')='{}' and pg_temp.art_ids(pg_temp.art('all'),'lessons')='{}','other grades see no artwork');

-- Suspension, other academies and anonymous callers are refused.
reset role;
update public.academy_student_profiles set access_suspended_at=now() where user_id=pg_temp.cid('paused');
set local role authenticated;
select pg_temp.act('paused');
select pg_temp.fails_with($q$select pg_temp.list('all')$q$,'student_unavailable');
select pg_temp.fails_with($q$select pg_temp.art('all')$q$,'student_unavailable');
select pg_temp.act('student');
select pg_temp.fails_with(format('select public.list_my_lesson_curriculum(%L)',pg_temp.cid('other-academy')),'student_unavailable');
select pg_temp.fails_with(format('select public.list_my_curriculum_artwork(%L)',pg_temp.cid('other-academy')),'student_unavailable');
select pg_temp.fails_with(format('select public.get_my_lesson_place(%L,%L)',pg_temp.cid('other-academy'),pg_temp.cid('g1')),'student_unavailable');
select pg_temp.act('outsider');
select pg_temp.fails_with($q$select pg_temp.list('all')$q$,'student_unavailable');
select pg_temp.fails_with($q$select pg_temp.art('all')$q$,'student_unavailable');
select pg_temp.act('');
select pg_temp.fails_with($q$select pg_temp.list('all')$q$,'student_unavailable');
select pg_temp.fails_with($q$select pg_temp.art('all')$q$,'student_unavailable');

rollback;
