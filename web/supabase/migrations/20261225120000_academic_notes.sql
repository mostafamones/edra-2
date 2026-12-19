-- Immutable observations. Subject identity, record references and external audiences are independent.
begin;
create table edra_private.academic_notes (
  id uuid primary key,
  academy_id uuid not null,
  academic_year_id uuid not null,
  student_id uuid,
  session_id uuid,
  author_id uuid not null,
  author_name text not null,
  created_at timestamptz not null default clock_timestamp(),
  body text not null check (char_length(body) between 1 and 5000 and body ~ '[^[:space:]]'),
  student_visible boolean not null,
  parent_visible boolean not null,
  records jsonb not null check (jsonb_typeof(records) = 'array' and jsonb_array_length(records) <= 10),
  check (num_nonnulls(student_id,session_id) = 1),
  check (session_id is null or not (student_visible or parent_visible)),
  foreign key (academy_id,academic_year_id,student_id) references public.annual_student_records (academy_id,academic_year_id,id),
  foreign key (academy_id,academic_year_id,session_id) references public.sessions (academy_id,academic_year_id,id)
);
alter table edra_private.academic_notes enable row level security;
revoke all on edra_private.academic_notes from public, anon, authenticated;
create index academic_notes_student on edra_private.academic_notes (student_id,created_at desc,id desc);
create index academic_notes_session on edra_private.academic_notes (session_id,created_at desc,id desc);
create index academic_notes_links on edra_private.academic_notes using gin(records jsonb_path_ops);

-- Student picker and exact lookup both use annual record IDs, including students without a login.
create function public.academic_note_students(p_academy_id uuid,p_search text,p_id uuid default null,p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare y uuid := edra_private.announcement_open_year(p_academy_id);
begin
  perform edra_private.announcement_caller(p_academy_id);
  if p_offset < 0 or char_length(p_search)>100 then raise exception 'invalid_search'; end if;
  return coalesce((select jsonb_agg(x) from (
    select r.id,r.full_name as label,l.name as level,g.name as "groupName",c.code
    from public.annual_student_records r
    join public.global_levels l on l.id=r.level_id
    left join public.groups g on g.id=r.primary_group_id and g.academy_id=r.academy_id
    left join public.student_code_assignments c on c.annual_student_record_id=r.id and c.retired_at is null
    where r.academy_id=p_academy_id and r.academic_year_id=y and r.archived_at is null
      and (p_id is null or r.id=p_id)
      and strpos(lower(concat_ws(' ',r.full_name,c.code,g.name)),lower(btrim(p_search)))>0
    order by r.full_name,r.id limit 30 offset p_offset
  ) x),'[]'::jsonb);
end $$;

-- Snapshot only academy record titles. Never accept labels, student data, marks or destinations from the client.
create function edra_private.note_links(p_academy uuid,p_year uuid,p_session uuid,p_records jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare item jsonb; k text; ref uuid; title text; links jsonb := '[]';
begin
  if p_records is null or jsonb_typeof(p_records)<>'array' or jsonb_array_length(p_records)>10 then raise exception 'invalid_records'; end if;
  for item in select value from jsonb_array_elements(p_records) loop
    k := item->>'kind'; ref := (item->>'id')::uuid;
    title := case k
      when 'session' then (select schedule_title from public.sessions where id=ref and academy_id=p_academy
        and academic_year_id=p_year and archived_at is null and id is distinct from p_session)
      when 'assignment' then (select a.title from public.assignments a where id=ref and academy_id=p_academy
        and academic_year_id=p_year and archived_at is null)
      when 'exam' then (select e.title from public.exams e where id=ref and academy_id=p_academy
        and academic_year_id=p_year and archived_at is null)
      when 'content_lesson' then (select coalesce(nullif(btrim(draft->>'title'),''),'Untitled lesson') from public.content_lessons
        where id=ref and academy_id=p_academy and state<>'archived')
    end;
    if title is null or links @> jsonb_build_array(jsonb_build_object('kind',k,'id',ref)) then raise exception 'invalid_records'; end if;
    links := links || jsonb_build_object('kind',k,'id',ref,'label',title);
  end loop;
  return links;
end $$;
revoke all on function edra_private.note_links(uuid,uuid,uuid,jsonb) from public,anon,authenticated;

create function public.save_academic_note(p_academy_id uuid,p_id uuid,p_note jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  y uuid;
  student uuid := (p_note->>'studentId')::uuid;
  sess uuid := (p_note->>'sessionId')::uuid;
  saved edra_private.academic_notes;
  links jsonb;
begin
  perform edra_private.announcement_caller(p_academy_id);
  select id into y from public.academic_years where academy_id=p_academy_id and closed_at is null for share;
  if y is null or num_nonnulls(student,sess)<>1 or jsonb_typeof(p_note->'body') is distinct from 'string'
    or jsonb_typeof(p_note->'student') is distinct from 'boolean' or jsonb_typeof(p_note->'parent') is distinct from 'boolean'
    or (sess is not null and ((p_note->>'student')::boolean or (p_note->>'parent')::boolean))
    then raise exception 'invalid_note'; end if;
  if student is not null then
    perform 1 from public.annual_student_records where academy_id=p_academy_id and academic_year_id=y and id=student and archived_at is null for share;
  else
    perform 1 from public.sessions where academy_id=p_academy_id and academic_year_id=y and id=sess and archived_at is null for share;
  end if;
  if not found then raise exception 'invalid_subject'; end if;
  links := edra_private.note_links(p_academy_id,y,sess,p_note->'records');
  insert into edra_private.academic_notes(id,academy_id,academic_year_id,student_id,session_id,author_id,author_name,body,student_visible,parent_visible,records)
    values(p_id,p_academy_id,y,student,sess,auth.uid(),coalesce(edra_private.announcement_person(auth.uid()),'Staff'),
      btrim(p_note->>'body'),(p_note->>'student')::boolean,(p_note->>'parent')::boolean,links)
    on conflict(id) do nothing;
  if not found then
    select * into saved from edra_private.academic_notes where id=p_id and academy_id=p_academy_id and author_id=auth.uid();
    if not found or (saved.student_id,saved.session_id,saved.body,saved.student_visible,saved.parent_visible,saved.records)
      is distinct from (student,sess,btrim(p_note->>'body'),(p_note->>'student')::boolean,(p_note->>'parent')::boolean,links)
      then raise exception 'note_conflict'; end if;
  end if;
  return p_id;
end $$;

-- Read-only projection shared by portal, report and staff preview. No record IDs or staff links leave the academy.
create function edra_private.shared_notes(p_student uuid,p_parent boolean,p_offset int)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'author',n.author_name,'created',n.created_at,'body',n.body,
    'records',coalesce((select jsonb_agg(r-'id') from jsonb_array_elements(n.records) r),'[]'::jsonb))
    order by n.created_at desc,n.id desc),'[]'::jsonb)
  from (select * from edra_private.academic_notes where student_id=p_student
    and case when p_parent then parent_visible else student_visible end
    order by created_at desc,id desc limit 10 offset p_offset) n;
$$;
revoke all on function edra_private.shared_notes(uuid,boolean,int) from public,anon,authenticated;

create function public.my_academic_notes(p_academy_id uuid,p_offset int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records := edra_private.my_current_record(p_academy_id);
begin
  if r.id is null or r.archived_at is not null then return '[]'; end if;
  return edra_private.shared_notes(r.id,false,p_offset);
end $$;

create function public.parent_academic_notes(p_token text,p_offset int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records := edra_private.parent_report_record(p_token);
begin
  if r.id is null then return null; end if;
  return edra_private.shared_notes(r.id,true,p_offset);
end $$;

create function public.staff_academic_notes(p_academy_id uuid,p_kind text,p_id uuid,p_offset int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform edra_private.announcement_caller(p_academy_id);
  if p_kind='preview' then
    if not exists(select 1 from public.annual_student_records where academy_id=p_academy_id and id=p_id) then return null; end if;
    return edra_private.shared_notes(p_id,true,p_offset);
  end if;
  if p_kind not in ('student','session','exam','assignment','content_lesson') then raise exception 'invalid_subject'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'author',n.author_name,'created',n.created_at,'body',n.body,
    'student',n.student_visible,'parent',n.parent_visible,'subject',coalesce(s.full_name,'Whole class'),
    'records',coalesce((select jsonb_agg(edra_private.concern_record_json(n.academy_id,r->>'kind',(r->>'id')::uuid))
      from jsonb_array_elements(n.records) r),'[]'::jsonb)) order by n.created_at desc,n.id desc),'[]'::jsonb)
  from (select * from edra_private.academic_notes where academy_id=p_academy_id and
    ((p_kind='student' and student_id=p_id) or (p_kind='session' and session_id=p_id)
      or records @> jsonb_build_array(jsonb_build_object('kind',p_kind,'id',p_id)))
    order by created_at desc,id desc limit 10 offset p_offset) n
    left join public.annual_student_records s on s.id=n.student_id);
end $$;

revoke all on function public.academic_note_students(uuid,text,uuid,int), public.save_academic_note(uuid,uuid,jsonb),
  public.staff_academic_notes(uuid,text,uuid,int), public.my_academic_notes(uuid,int), public.parent_academic_notes(text,int) from public,anon,authenticated;
grant execute on function public.academic_note_students(uuid,text,uuid,int), public.save_academic_note(uuid,uuid,jsonb),
  public.staff_academic_notes(uuid,text,uuid,int), public.my_academic_notes(uuid,int) to authenticated;
grant execute on function public.parent_academic_notes(text,int) to anon,authenticated;
commit;
