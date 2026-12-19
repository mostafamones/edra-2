-- Student exam review gate (web and native) and authored points in the active answering document.
--
-- Confirmed policy (student assessment policy for web and mobile, 15 December 2026): exam review needs
-- qualifying accepted work, actual closure (solution release) and publication of that student's complete
-- official result, for online and physical work alike. Before this migration accepted online work
-- qualified at actual closure without a published result.
--
-- edra_private.exam_solutions_available is the one live predicate behind get_my_exam_review,
-- authorize_my_exam_review_images, the legacy direct-RPC projection (exam_student_state /
-- exam_public_state), attached lesson answer material (exam_answer_qualified) and
-- refresh_exam_qualification, so redefining it gates every route and asset authorization together.
-- settle_exam_closure records the staff-visible "solutions qualified" stamp with an inline copy of the
-- rule; it now records only published results, and refresh_exam_qualification records the rest when
-- a result is published after closure. Existing stamps and effects stay as history; no data is rewritten.
--
-- Review reasons are unchanged: awaiting_closure before actual closure, awaiting_result after it
-- without a published result. An authorized active attempt still receives its questions, now with
-- each question's authored maximum as `points` (decimal text). Review keeps no maxima or marks.
-- Non-destructive: function replacements only.

begin;

create or replace function edra_private.exam_solutions_available(
  p_target public.exams, p_record_id uuid, p_at timestamptz
)
returns boolean language sql stable security definer set search_path = '' as $$
  select least(p_target.actual_closes_at, p_target.offering_closed_at) is not null
    and p_at >= least(p_target.actual_closes_at, p_target.offering_closed_at)
    and exists (
      select 1 from public.exam_work w
      where w.exam_id = p_target.id and w.annual_student_record_id = p_record_id
        and w.accepted_submission_id is not null
        and w.published_revision > 0
    );
$$;

create or replace function edra_private.settle_exam_closure(p_exam_id uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  target public.exams%rowtype;
  settled integer;
  t_now timestamptz;
  qualifying record;
begin
  perform edra_private.offering_gate();
  -- Year share lock first (the lock order shared with year closure), then the exclusive exam lock.
  select z.* into target from public.exams z where z.id = p_exam_id;
  if not found or least(target.actual_closes_at,target.offering_closed_at) is null then return 0; end if;
  perform 1 from public.academic_years y where y.id = target.academic_year_id for share;
  select z.* into target from public.exams z where z.id = p_exam_id for update;
  if not found then return 0; end if;
  perform 1 from public.academic_years y where y.id = target.academic_year_id and y.closed_at is null;
  if not found then return 0; end if;
  settled := edra_private.settle_exam_attempts(target);
  t_now := clock_timestamp();
  if t_now < least(target.actual_closes_at,target.offering_closed_at) then return settled; end if;
  insert into public.exam_closures (exam_id, academy_id, closed_at, settled_at)
  values (target.id, target.academy_id, least(target.actual_closes_at,target.offering_closed_at), t_now)
  on conflict do nothing;
  for qualifying in
    select w.annual_student_record_id from public.exam_work w
    where w.exam_id = target.id and w.solutions_qualified_at is null
      and w.accepted_submission_id is not null and w.published_revision > 0
    order by w.annual_student_record_id
  loop
    perform 1 from public.exam_work w where w.exam_id = target.id and w.annual_student_record_id = qualifying.annual_student_record_id for update;
    perform edra_private.qualify_exam_solutions(target, qualifying.annual_student_record_id, t_now);
  end loop;
  return settled;
end;
$$;

create or replace function edra_private.exam_answering_json(p_exam_id uuid, p_record_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'account_id', auth.uid(),
    'server_now', clock_timestamp(),
    'title', s->'title', 'instructions', s->'instructions',
    'attempt', edra_private.exam_attempt_summary_json(a, z),
    'editor', jsonb_build_object('generation', c.generation, 'expires_at', c.expires_at,
      'heartbeat_seconds', edra_private.exam_editor_heartbeat_seconds(),
      'lease_seconds', extract(epoch from edra_private.exam_editor_lease())::integer),
    'parts', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p->'id', 'title', p->'title', 'instructions', p->'instructions', 'kind', p->'kind',
        'questions', coalesce((select jsonb_agg(jsonb_build_object(
            'id', q->'id', 'number', q->'number', 'prompt', q->'prompt', 'points', q->'max_score', 'excluded', q->'excluded',
            'choices', coalesce((select jsonb_agg(jsonb_build_object('id', ch->'id', 'label', ch->'label') order by co)
              from jsonb_array_elements(q->'choices') with ordinality ch_list(ch, co)), '[]'::jsonb)
          ) order by qo) from jsonb_array_elements(p->'questions') with ordinality q_list(q, qo)), '[]'::jsonb)
      ) order by po) from jsonb_array_elements(s->'parts') with ordinality p_list(p, po)), '[]'::jsonb),
    'excluded_question_ids', s->'excluded_question_ids',
    'answers', coalesce(s->'attempt'->'answers', '[]'::jsonb),
    'departures', coalesce(s->'attempt'->'departures', '[]'::jsonb)
  )
  from public.exams z
  join public.exam_attempts a on a.exam_id = z.id and a.annual_student_record_id = p_record_id
  join public.exam_editor_claims c on c.attempt_id = a.id
  cross join lateral (select edra_private.exam_student_state(z.id, p_record_id) as s) state
  where z.id = p_exam_id;
$$;

revoke all on function edra_private.exam_solutions_available(public.exams, uuid, timestamptz) from public, anon, authenticated;
revoke all on function edra_private.settle_exam_closure(uuid) from public, anon, authenticated;
revoke all on function edra_private.exam_answering_json(uuid, uuid) from public, anon, authenticated;

commit;
