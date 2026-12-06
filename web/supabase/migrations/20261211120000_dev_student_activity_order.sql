begin;
-- Developer student shortcuts pick the most active students: order by unlocked units,
-- submitted exams and assignments, and attended sessions, most active first.
create or replace function public.dev_run_targets(p_run_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'staff',coalesce((select jsonb_agg(jsonb_build_object('logical_id',a.logical_id,'role',m.role,'display_name',coalesce(nullif(btrim(p.display_name),''),nullif(btrim(p.full_name),''),a.display_name)) order by array_position(array['owner','head_admin','admin','instructor'],m.role::text),a.logical_id)
 from edra_private.dev_accounts a join public.academy_memberships m on m.user_id=a.user_id and m.academy_id=r.academy_id left join public.profiles p on p.id=a.user_id where a.run_id=r.id and a.kind<>'student' and a.state='loaded'),'[]'::jsonb),
 'students',coalesce((select jsonb_agg(jsonb_build_object('logical_id',a.logical_id,'display_name',coalesce(nullif(btrim(p.display_name),''),nullif(btrim(p.full_name),''),a.display_name),'annual_student_record_id',a.annual_student_record_id,'participation_type',s.participation_type) order by x.activity desc,a.logical_id)
 from edra_private.dev_accounts a left join public.profiles p on p.id=a.user_id left join public.annual_student_records s on s.id=a.annual_student_record_id
 cross join lateral (select
   (select count(distinct g.unit_id) from public.content_access_grants g where g.annual_record_id=a.annual_student_record_id)
   +(select count(*) from public.exam_submissions e where e.annual_student_record_id=a.annual_student_record_id)
   +(select count(*) from public.assignment_online_submissions o where o.record_id=a.annual_student_record_id)
   +(select count(*) from public.attendance_records t where t.annual_student_record_id=a.annual_student_record_id and t.status in ('present','late'))
   as activity) x
 where a.run_id=r.id and a.kind='student' and a.state='loaded'),'[]'::jsonb)) from edra_private.dev_runs r where r.id=p_run_id and r.state='ready';
$$;
revoke all on function public.dev_run_targets(uuid) from public,anon,authenticated;
grant execute on function public.dev_run_targets(uuid) to service_role;
commit;
