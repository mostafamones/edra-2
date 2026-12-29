-- Corrects get_content_coupon_batch from 20270109120000_coupon_distribution, which was written against the old
-- content names: it joined public.content_units and unit_id, renamed to content_lessons and lesson_id by
-- 20261212120000_content_lesson_rename, so opening a batch failed with "relation public.content_units does not exist".
-- The redeemed lesson title is returned as lesson_title, the post-rename name the web already reads.
--
-- Non-destructive: replaces one function with the same signature, behavior and privileges.

begin;

create or replace function public.get_content_coupon_batch(p_academy_id uuid,p_batch_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform edra_private.learning_actor(p_academy_id);
 perform 1 from public.content_coupon_batches where id=p_batch_id and academy_id=p_academy_id;
 if not found then raise exception 'validation'; end if;
 select jsonb_build_object('manager',public.is_academy_manager(p_academy_id),'codes',coalesce(jsonb_agg(to_jsonb(x) order by x.code),'[]'::jsonb)) into result from (
  select c.id,c.code,b.prefix,case when r.coupon_id is not null then 'redeemed' when c.revoked_at is not null then 'revoked' else 'unused' end as status,
   r.redeemed_at,ar.full_name as student_name,cr.document->>'title' as lesson_title,c.copied_at
  from public.content_coupons c join public.content_coupon_batches b on b.id=c.batch_id
  left join public.content_coupon_redemptions r on r.coupon_id=c.id
  left join public.annual_student_records ar on ar.id=r.annual_record_id
  left join public.content_lessons u on u.id=r.lesson_id
  left join public.content_revisions cr on cr.lesson_id=u.id and cr.revision=u.published_revision
  where c.batch_id=p_batch_id and c.academy_id=p_academy_id) x;
 return result;
end $$;

commit;
