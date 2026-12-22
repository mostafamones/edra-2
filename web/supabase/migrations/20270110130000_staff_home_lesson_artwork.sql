-- Staff Home: a lesson task carries its artwork (the lesson's own, else its nearest ancestor curriculum section's), so
-- clients can show it in place of a generic icon. Other tasks carry null artwork. Additive; otherwise unchanged.
create or replace function public.staff_home(p_academy_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  y uuid; yr integer; role public.academy_role;
  wall timestamp := now() at time zone 'Africa/Cairo';
  result jsonb;
begin
  role := public.academy_role_for(p_academy_id);
  if auth.uid() is null or role is null then raise exception 'forbidden'; end if;
  select id,start_year into y,yr from public.academic_years where academy_id=p_academy_id and closed_at is null;
  with
  students as (
    select r.* from public.annual_student_records r where r.academy_id=p_academy_id and r.academic_year_id=y and r.archived_at is null
  ),
  levels as (
    select r.level_id, coalesce(g.name,r.level_id) as name, count(*) as total,
      count(*) filter(where r.participation_type='online_only') as online
    from students r left join public.global_levels g on g.id=r.level_id group by r.level_id,g.name
  ),
  attention as (
    select 'attendance'::text as kind,s.id,s.schedule_title as title,1::bigint as amount,sh.updated_at as at,s.level_id
    from public.attendance_sheets sh join public.sessions s on s.id=sh.session_id
    where sh.academy_id=p_academy_id and sh.academic_year_id=y and s.archived_at is null
      and s.state='ended' and sh.revision>coalesce(sh.published_revision,0)
    union all
    select 'review',u.id,u.draft->>'title',1,u.review_requested_at,p.level_id
    from public.content_lessons u join public.content_programs p on p.id=u.program_id
    where u.academy_id=p_academy_id and p.academic_year_id=y and u.state<>'archived'
      and (u.state='review' or u.review_requested_at is not null) and role in ('owner','head_admin','admin')
    union all
    select 'assignment',a.id,a.title,count(*),min(s.submitted_at),coalesce(a.level_id,(select min(g.level_id) from public.assignment_audience_groups ag join public.groups g on g.id=ag.group_id where ag.assignment_id=a.id having count(distinct g.level_id)=1))
    from public.assignment_online_submissions s join public.assignments a on a.id=s.assignment_id
    join students r on r.id=s.record_id
    where a.academy_id=p_academy_id and a.academic_year_id=y and a.state<>'archived'
      and exists (select 1 from public.assignment_parts p where p.assignment_id=a.id
        and not exists(select 1 from public.assignment_marks m where m.assignment_id=a.id and m.part_id=p.id and m.annual_student_record_id=s.record_id))
    group by a.id,a.title,a.level_id
  ),
  -- A lesson task's artwork: the lesson's own, else its nearest ancestor curriculum section's (as the web library).
  lesson_up as (
    with recursive up(lesson_id,section_id,depth) as (
      select c.lesson_id,c.parent_section_id,1 from public.content_curriculum_placements c
      where c.academy_id=p_academy_id and c.lesson_id in (select id from attention where kind='review')
      union all
      select up.lesson_id,c.parent_section_id,up.depth+1 from up
      join public.content_curriculum_placements c on c.section_id=up.section_id and c.academy_id=p_academy_id
      where up.section_id is not null and up.depth<32
    )
    select * from up
  ),
  lesson_art as (
    select u.id as lesson_id,
      coalesce(u.artwork,(select s.artwork from lesson_up x join public.content_curriculum_sections s on s.id=x.section_id
        where x.lesson_id=u.id and s.artwork is not null order by x.depth limit 1)) as artwork,
      case when u.artwork is not null then u.artwork_color else (select s.artwork_color from lesson_up x join public.content_curriculum_sections s on s.id=x.section_id
        where x.lesson_id=u.id and s.artwork is not null order by x.depth limit 1) end as artwork_color
    from public.content_lessons u where u.academy_id=p_academy_id and u.id in (select id from attention where kind='review')
  ),
  times as (
    select schedule_id,starts_at,ends_at from public.schedule_slots where academy_id=p_academy_id and academic_year_id=y and weekday=extract(isodow from wall)::integer
    union all
    select schedule_id,starts_at,ends_at from public.schedule_sessions where academy_id=p_academy_id and academic_year_id=y and occurs_on=wall::date
  ),
  today as (
    select s.id,s.title,s.location,t.starts_at,t.ends_at
    from times t join public.schedules s on s.id=t.schedule_id
    where s.academy_id=p_academy_id and s.academic_year_id=y and s.archived_at is null
    order by t.starts_at,s.id limit 12
  ),
  weeks as (
    select generate_series((date_trunc('week',wall+interval '1 day')-interval '1 day')-interval '77 days',(date_trunc('week',wall+interval '1 day')-interval '1 day'),interval '7 days')::date as week
  ),
  marks as (
    select (date_trunc('week',(s.started_at at time zone 'Africa/Cairo')+interval '1 day')-interval '1 day')::date as week,s.id as session_id,a.published_status as status
    from public.attendance_sheets sh join public.sessions s on s.id=sh.session_id
    join public.attendance_records a on a.session_id=s.id
    where sh.academy_id=p_academy_id and sh.academic_year_id=y and s.academy_id=p_academy_id and s.academic_year_id=y
      and s.archived_at is null and sh.publication_count>0 and a.published_status is not null
      and s.started_at>=((date_trunc('week',wall+interval '1 day')-interval '1 day')-interval '77 days') at time zone 'Africa/Cairo'
  ),
  trend as (
    select w.week,count(distinct m.session_id) as sessions,
      count(m.status) filter(where m.status in ('present','late')) as attended,
      count(m.status) filter(where m.status in ('present','late','absent')) as counted,
      count(m.status) filter(where m.status='present') as present,count(m.status) filter(where m.status='late') as late,
      count(m.status) filter(where m.status='absent') as absent,count(m.status) filter(where m.status='excused') as excused,
      (select count(*) from students r where (r.created_at at time zone 'Africa/Cairo')::date>=w.week and (r.created_at at time zone 'Africa/Cairo')::date<w.week+7) as added
    from weeks w left join marks m on m.week=w.week group by w.week
  ),
  -- Latest ended sessions; counts use the current sheet, flagged when not yet finalized.
  recent as (
    select s.id,s.schedule_title as title,s.started_at,
      coalesce(sh.publication_count>0 and sh.revision=sh.published_revision,false) as finalized,
      (select count(*) from public.attendance_records a where a.session_id=s.id and a.status in ('present','late')) as attended,
      (select count(*) from public.attendance_records a where a.session_id=s.id and a.status in ('present','late','absent')) as counted
    from public.sessions s left join public.attendance_sheets sh on sh.session_id=s.id
    where s.academy_id=p_academy_id and s.academic_year_id=y and s.archived_at is null and s.state='ended'
    order by s.started_at desc,s.id limit 6
  ),
  -- Per student and assignment: marked score over the maximum of marked parts; excused parts excluded.
  scored as (
    select m.assignment_id,m.annual_student_record_id as record_id,
      sum(m.score) filter(where m.kind='mark') as score,sum(p.max_score) filter(where m.kind='mark') as max
    from public.assignment_marks m
    join public.assignment_parts p on p.assignment_id=m.assignment_id and p.id=m.part_id
    join public.assignments a on a.id=m.assignment_id
    join students r on r.id=m.annual_student_record_id
    where m.academy_id=p_academy_id and a.academy_id=p_academy_id and a.academic_year_id=y and a.state<>'archived'
    group by m.assignment_id,m.annual_student_record_id
  ),
  -- Equal-weight weekly attendance and assignment percentages; missing evidence stays null.
  watch_attendance as (
    select r.id,w.week,
      100.0*count(*) filter(where a.published_status in ('present','late'))/
        nullif(count(*) filter(where a.published_status in ('present','late','absent')),0) as value
    from students r
    join public.attendance_records a on a.annual_student_record_id=r.id and a.academy_id=p_academy_id and a.academic_year_id=y
    join public.attendance_sheets sh on sh.session_id=a.session_id and sh.publication_count>0
    join public.sessions s on s.id=a.session_id and s.academy_id=p_academy_id and s.academic_year_id=y and s.archived_at is null and s.started_at<=now()
    join weeks w on (s.started_at at time zone 'Africa/Cairo')::date>=w.week and (s.started_at at time zone 'Africa/Cairo')::date<w.week+7
    group by r.id,w.week
  ),
  watch_assignments as (
    select sc.record_id as id,w.week,avg(sc.score/sc.max*100) as value
    from scored sc join public.assignments a on a.id=sc.assignment_id
    join weeks w on (coalesce(a.due_at,a.created_at) at time zone 'Africa/Cairo')::date>=w.week
      and (coalesce(a.due_at,a.created_at) at time zone 'Africa/Cairo')::date<w.week+7
    where sc.max>0 and coalesce(a.due_at,a.created_at)<=now()
    group by sc.record_id,w.week
  ),
  watch_weekly as (
    select r.id,w.week,att.value as attendance,ass.value as assignment,
      (coalesce(att.value,0)+coalesce(ass.value,0))/nullif((att.value is not null)::integer+(ass.value is not null)::integer,0) as value
    from students r cross join (select week from weeks order by week desc limit 8) w
    left join watch_attendance att on att.id=r.id and att.week=w.week
    left join watch_assignments ass on ass.id=r.id and ass.week=w.week
  ),
  watch_summary as (
    select id,
      avg(value) filter(where week>=(date_trunc('week',wall+interval '1 day')-interval '22 days')::date) as score,
      avg(value) filter(where week<(date_trunc('week',wall+interval '1 day')-interval '22 days')::date) as previous,
      count(value) filter(where week>=(date_trunc('week',wall+interval '1 day')-interval '22 days')::date) as observations,
      jsonb_agg(jsonb_build_object('week',week::text,'score',round(value,1),'attendance',round(attendance,1),'assignment',round(assignment,1)) order by week) as trend
    from watch_weekly group by id
  ),
  watch_candidates as (
    select r.id,r.full_name as name,coalesce(g.name,r.level_id) as level,
      round(ws.score,1) as score,round(ws.score-ws.previous,1) as change,ws.trend
    from watch_summary ws join students r on r.id=ws.id
    left join public.global_levels g on g.id=r.level_id
    where ws.observations>=2 and (ws.score<50 or ws.score-ws.previous<0)
  ),
  -- Independent limits prevent low averages from crowding falling students out of their tab.
  watch as (
    select * from (select * from watch_candidates where change<0 order by change,score,name,id limit 6) falling
    union
    select * from (select * from watch_candidates where score<50 order by score,change nulls last,name,id limit 6) low_average
  ),
  performance as (
    select a.id,a.title,coalesce(a.due_at,a.created_at) as at,a.recipient_count as recipients,coalesce(a.level_id,(select min(g.level_id) from public.assignment_audience_groups ag join public.groups g on g.id=ag.group_id where ag.assignment_id=a.id having count(distinct g.level_id)=1)) as level_id,
      count(*) as marked,round(avg(s.score/s.max*100),1) as average,
      count(*) filter(where s.score/s.max<0.5) as below
    from public.assignments a join scored s on s.assignment_id=a.id and s.max>0
    where a.academy_id=p_academy_id and a.academic_year_id=y and a.state<>'archived'
    group by a.id,a.title,a.due_at,a.created_at,a.recipient_count,a.level_id
    order by at desc,a.id limit 30
  )
  select jsonb_build_object(
    'year',yr,'asOf',now(),
    'students',jsonb_build_object('total',(select count(*) from students),'online',(select count(*) from students where participation_type='online_only'),
      'levels',coalesce((select jsonb_agg(jsonb_build_object('id',level_id,'name',name,'total',total,'online',online) order by name) from levels),'[]'::jsonb)),
    'attention',coalesce((select jsonb_agg(jsonb_build_object('kind',kind,'id',q.id,'title',title,'amount',amount,'level',coalesce(g.name,q.level_id),'artwork',la.artwork,'artworkColor',la.artwork_color) order by at nulls last,q.id) from (select * from attention order by at nulls last,id limit 8) q left join public.global_levels g on g.id=q.level_id left join lesson_art la on q.kind='review' and la.lesson_id=q.id),'[]'::jsonb),
    'attentionCount',(select count(*) from attention),
    'today',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'location',location,'startsAt',starts_at::text,'endsAt',ends_at::text) order by starts_at,id) from today),'[]'::jsonb),
    'attendance',(select jsonb_agg(jsonb_build_object('week',week::text,'sessions',sessions,'attended',attended,'counted',counted,
      'present',present,'late',late,'absent',absent,'excused',excused,'added',added) order by week) from trend),
    'watch',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'level',level,'score',score,'change',change,'trend',trend) order by score,change nulls last,name,id) from watch),'[]'::jsonb),
    'recent',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'startedAt',started_at,'finalized',finalized,'attended',attended,'counted',counted) order by started_at desc,id) from recent),'[]'::jsonb),
    'assignments',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'title',title,'at',at,'recipients',recipients,'marked',marked,'average',average,'below',below,'level',coalesce(g.name,f.level_id)) order by at,f.id) from performance f left join public.global_levels g on g.id=f.level_id),'[]'::jsonb)
  ) into result;
  return result;
end $function$;
