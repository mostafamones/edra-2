-- Shared coupon distribution: staff copy the next code of a type, and every copy is remembered across staff, devices
-- and the web so the same unused code is not handed to two students while the first one still holds it.
--
-- A coupon records when it was last copied (`copied_at`, `copied_by`). Copying the next code of a type picks, under a
-- per-type lock, an unused code (not revoked, not redeemed) that has not been copied in the current round: never
-- copied first (oldest batch, then code), then the oldest copy. When every unused code has been copied in the round,
-- the server answers `reuse_required` without changing anything; the caller confirms reuse, which starts a new round
-- and copies the code copied longest ago. Copying a specific code or a whole batch marks those codes too.
--
-- Non-destructive: two nullable columns, one check over them, one private table, one index, three new functions and a
-- replacement of the batch read that only adds `copied_at`.
begin;

alter table public.content_coupons
  add column copied_at timestamptz,
  add column copied_by uuid references public.profiles(id);
alter table public.content_coupons
  add constraint content_coupons_copied_pair check ((copied_at is null) = (copied_by is null));
create index content_coupons_rotation on public.content_coupons(type_id, copied_at nulls first) where revoked_at is null;

-- The start of a type's current copy round; codes copied before it are available again.
create table edra_private.content_coupon_rotations (
  type_id uuid primary key references public.content_coupon_types(id),
  round_started_at timestamptz not null
);
alter table edra_private.content_coupon_rotations enable row level security;
revoke all on edra_private.content_coupon_rotations from public, anon, authenticated;

-- The printed code of a coupon for an issue receipt; receipts keep only the coupon id, never the credential.
create function edra_private.coupon_issued(p_academy uuid, p_result jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p_result ? 'coupon_id' then p_result || (
    select jsonb_build_object('code', c.code, 'prefix', b.prefix, 'batch_id', c.batch_id)
    from public.content_coupons c join public.content_coupon_batches b on b.id = c.batch_id
    where c.id = (p_result->>'coupon_id')::uuid and c.academy_id = p_academy
  ) else p_result end
$$;
revoke all on function edra_private.coupon_issued(uuid, jsonb) from public, anon, authenticated;

create function public.issue_content_coupon(p_academy_id uuid, p_type_id uuid, p_reuse boolean, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare payload jsonb; retry jsonb; result jsonb; round_start timestamptz; picked record; unused integer;
begin
  perform edra_private.offering_gate();
  perform edra_private.learning_actor(p_academy_id);
  payload := jsonb_build_object('type', p_type_id, 'reuse', coalesce(p_reuse, false));
  retry := edra_private.learning_retry(p_request_id, p_academy_id, 'coupon_issue', payload);
  if retry is not null then return edra_private.coupon_issued(p_academy_id, retry); end if;
  perform edra_private.coupon_type_gate(p_academy_id, p_type_id);
  perform pg_advisory_xact_lock(hashtextextended('coupon-issue:' || p_type_id::text, 0));
  select round_started_at into round_start from edra_private.content_coupon_rotations where type_id = p_type_id;
  select c.id, c.copied_at into picked
    from public.content_coupons c join public.content_coupon_batches b on b.id = c.batch_id
   where c.academy_id = p_academy_id and c.type_id = p_type_id and c.revoked_at is null
     and not exists (select 1 from public.content_coupon_redemptions r where r.coupon_id = c.id)
   order by c.copied_at asc nulls first, b.created_at, c.code
   limit 1
   for update of c;
  if not found then raise exception 'code_unavailable'; end if;
  if picked.copied_at is not null and picked.copied_at >= coalesce(round_start, '-infinity'::timestamptz) then
    if not coalesce(p_reuse, false) then
      select count(*) into unused from public.content_coupons c
       where c.academy_id = p_academy_id and c.type_id = p_type_id and c.revoked_at is null
         and not exists (select 1 from public.content_coupon_redemptions r where r.coupon_id = c.id);
      -- Nothing changed, so no receipt: the confirmed reuse is a new request.
      return jsonb_build_object('reuse_required', true, 'unused', unused);
    end if;
    insert into edra_private.content_coupon_rotations(type_id, round_started_at) values (p_type_id, clock_timestamp())
      on conflict (type_id) do update set round_started_at = excluded.round_started_at;
  end if;
  update public.content_coupons set copied_at = clock_timestamp(), copied_by = auth.uid() where id = picked.id;
  result := jsonb_build_object('coupon_id', picked.id, 'reused', picked.copied_at is not null);
  perform edra_private.learning_receipt(p_request_id, p_academy_id, 'coupon_issue', payload, result);
  return edra_private.coupon_issued(p_academy_id, result);
end $$;

create function public.mark_content_coupons_copied(p_academy_id uuid, p_coupon_ids uuid[], p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare payload jsonb; retry jsonb; result jsonb; marked integer;
begin
  perform edra_private.offering_gate();
  perform edra_private.learning_actor(p_academy_id);
  if p_coupon_ids is null or cardinality(p_coupon_ids) not between 1 and 1000 then raise exception 'validation'; end if;
  payload := jsonb_build_object('coupons', (select jsonb_agg(id order by id) from (select distinct unnest(p_coupon_ids) as id) ids));
  retry := edra_private.learning_retry(p_request_id, p_academy_id, 'coupon_copied', payload);
  if retry is not null then return retry; end if;
  update public.content_coupons c set copied_at = clock_timestamp(), copied_by = auth.uid()
   where c.academy_id = p_academy_id and c.id = any(p_coupon_ids) and c.revoked_at is null
     and not exists (select 1 from public.content_coupon_redemptions r where r.coupon_id = c.id);
  get diagnostics marked = row_count;
  result := jsonb_build_object('copied', marked);
  return edra_private.learning_receipt(p_request_id, p_academy_id, 'coupon_copied', payload, result);
end $$;

-- Per type of a year: unused codes and those still available in the current copy round.
create function public.get_content_coupon_stock(p_academy_id uuid, p_year_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform edra_private.learning_actor(p_academy_id);
  select coalesce(jsonb_agg(jsonb_build_object('type_id', s.type_id, 'unused', s.unused, 'available', s.available)), '[]'::jsonb) into result from (
    select t.id as type_id,
      count(c.id) filter (where c.id is not null) as unused,
      count(c.id) filter (where c.id is not null and (c.copied_at is null or c.copied_at < coalesce(rot.round_started_at, '-infinity'::timestamptz))) as available
    from public.content_coupon_types t
    left join edra_private.content_coupon_rotations rot on rot.type_id = t.id
    left join public.content_coupons c on c.type_id = t.id and c.academy_id = t.academy_id and c.revoked_at is null
      and not exists (select 1 from public.content_coupon_redemptions r where r.coupon_id = c.id)
    where t.academy_id = p_academy_id and t.academic_year_id = p_year_id
    group by t.id, rot.round_started_at) s;
  return result;
end $$;

create or replace function public.get_content_coupon_batch(p_academy_id uuid,p_batch_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform edra_private.learning_actor(p_academy_id);
 perform 1 from public.content_coupon_batches where id=p_batch_id and academy_id=p_academy_id;
 if not found then raise exception 'validation'; end if;
 select jsonb_build_object('manager',public.is_academy_manager(p_academy_id),'codes',coalesce(jsonb_agg(to_jsonb(x) order by x.code),'[]'::jsonb)) into result from (
  select c.id,c.code,b.prefix,case when r.coupon_id is not null then 'redeemed' when c.revoked_at is not null then 'revoked' else 'unused' end as status,
   r.redeemed_at,ar.full_name as student_name,cr.document->>'title' as unit_title,c.copied_at
  from public.content_coupons c join public.content_coupon_batches b on b.id=c.batch_id
  left join public.content_coupon_redemptions r on r.coupon_id=c.id
  left join public.annual_student_records ar on ar.id=r.annual_record_id
  left join public.content_units u on u.id=r.unit_id
  left join public.content_revisions cr on cr.unit_id=u.id and cr.revision=u.published_revision
  where c.batch_id=p_batch_id and c.academy_id=p_academy_id) x;
 return result;
end $$;

revoke all on function public.issue_content_coupon(uuid, uuid, boolean, uuid), public.mark_content_coupons_copied(uuid, uuid[], uuid),
  public.get_content_coupon_stock(uuid, uuid) from public, anon;
grant execute on function public.issue_content_coupon(uuid, uuid, boolean, uuid), public.mark_content_coupons_copied(uuid, uuid[], uuid),
  public.get_content_coupon_stock(uuid, uuid) to authenticated;

commit;
