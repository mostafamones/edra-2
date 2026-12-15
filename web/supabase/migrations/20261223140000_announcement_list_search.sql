-- Announcements list search: the staff list matches a query against the title and the audience labels. Replaces
-- list_announcements with a version taking p_query (same authority, boxes, status filter and keyset paging).
begin;

drop function public.list_announcements(uuid, text, text, timestamptz, uuid, integer);

create function public.list_announcements(p_academy_id uuid, p_box text, p_status text, p_before timestamptz, p_before_id uuid, p_limit integer,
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
      jsonb_build_object('id', x.id, 'state', x.state, 'mode', x.mode, 'delivery', x.delivery, 'title', x.title,
        'authorName', edra_private.announcement_person(x.author_id), 'mine', x.author_id = me,
        'publishedAt', x.published_at, 'scheduledFor', x.scheduled_for, 'updatedAt', x.updated_at, 'failure', x.failure,
        'editedAt', x.edited_at,
        'audience', (select string_agg(t.label, ', ' order by t.position) from public.announcement_targets t where t.announcement_id = x.id),
        'recipients', case when x.state in ('published', 'withdrawn') then x.student_count + x.parent_count + x.staff_count end,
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

revoke all on function public.list_announcements(uuid, text, text, timestamptz, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.list_announcements(uuid, text, text, timestamptz, uuid, integer, text) to authenticated;

commit;
