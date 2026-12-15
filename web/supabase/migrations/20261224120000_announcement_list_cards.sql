-- Announcement list as preview cards: each item is the full staff projection (body, author, linked class, recipient and
-- read counts, aggregate reactions with the caller's own, permitted actions) plus the audience summary, the caller's
-- unread state for received staff announcements and the keyset value. Authority, boxes, search and paging are unchanged.
begin;

create or replace function public.list_announcements(p_academy_id uuid, p_box text, p_status text, p_before timestamptz, p_before_id uuid, p_limit integer,
  p_query text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  role public.academy_role := edra_private.announcement_caller(p_academy_id);
  manager boolean := edra_private.announcement_is_manager(role);
  me uuid := auth.uid();
  size integer := least(greatest(coalesce(p_limit, 25), 1), 50);
  q text := nullif(btrim(coalesce(p_query, '')), '');
begin
  if p_box is null or p_box not in ('sent', 'drafts', 'received') or (p_before is null) <> (p_before_id is null) or char_length(coalesce(p_query, '')) > 100
    or (p_status is not null and p_status not in ('published', 'withdrawn', 'draft', 'scheduled', 'failed')) then
    perform edra_private.announcement_fail('validation');
  end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(item order by sort_at desc, id desc) from (
    select x.id, coalesce(case when p_box = 'drafts' then x.updated_at else x.published_at end, x.updated_at) as sort_at,
      edra_private.announcement_staff_json(x, me, role) || jsonb_build_object(
        'audience', (select string_agg(t.label, ', ' order by t.position) from public.announcement_targets t where t.announcement_id = x.id),
        'unread', case when p_box = 'received' then (select r.read_at is null from public.announcement_recipients r
          where r.announcement_id = x.id and r.kind = 'staff' and r.recipient_key = me) end,
        'sortAt', coalesce(case when p_box = 'drafts' then x.updated_at else x.published_at end, x.updated_at)) as item
    from public.announcements x
    where x.academy_id = p_academy_id
      and case p_box
        when 'sent' then x.state in ('published', 'withdrawn') and (manager or x.author_id = me)
        when 'drafts' then x.state in ('draft', 'scheduled', 'failed') and (manager or x.author_id = me)
        else x.state = 'published' and x.mode = 'staff' and exists (select 1 from public.announcement_recipients r
          where r.announcement_id = x.id and r.kind = 'staff' and r.recipient_key = me)
      end
      and (p_status is null or x.state = p_status)
      and (q is null or x.title ilike '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
        or exists (select 1 from public.announcement_targets t where t.announcement_id = x.id
          and t.label ilike '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%'))
      and (p_before is null or (coalesce(case when p_box = 'drafts' then x.updated_at else x.published_at end, x.updated_at), x.id) < (p_before, p_before_id))
    order by sort_at desc, x.id desc
    limit size
  ) page), '[]'::jsonb));
end $$;

commit;
