-- Short parent report links: <marketing host>/report/<12 base62 characters> (~71 bits).
-- Older 43-character tokens stay valid; every open long link is reissued as a short one, closing the
-- old link as replaced (closed by the manager who created it) so link history is preserved.


create function edra_private.new_parent_report_token() returns text
language sql volatile set search_path = '' as $$
  -- byte % 62 has a negligible bias (8 of 256 values); the space stays far beyond online guessing.
  select string_agg(substr('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', get_byte(b, i) % 62 + 1, 1), '' order by i)
  from (select extensions.gen_random_bytes(12) as b) x, generate_series(0, 11) i;
$$;
revoke all on function edra_private.new_parent_report_token() from public, anon, authenticated;

alter table public.parent_report_links drop constraint parent_report_links_token_check;
alter table public.parent_report_links add constraint parent_report_links_token_check
  check (token ~ '^([A-Za-z0-9]{12}|[A-Za-z0-9_-]{43})$');

create or replace function edra_private.parent_report_record(p_token text) returns public.annual_student_records
language sql stable security definer set search_path = '' as $$
  select r.* from public.parent_report_links l
  join public.annual_student_records r on r.id = l.annual_student_record_id
    and r.academy_id = l.academy_id and r.academic_year_id = l.academic_year_id
  join public.academic_years y on y.id = r.academic_year_id
  where p_token ~ '^([A-Za-z0-9]{12}|[A-Za-z0-9_-]{43})$' and l.token = p_token and l.closed_at is null
    and r.archived_at is null and y.closed_at is null;
$$;

create or replace function public.change_parent_report_link(p_academy_id uuid, p_record_id uuid, p_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.annual_student_records; current_link public.parent_report_links;
begin
  if auth.uid() is null or not public.is_academy_manager(p_academy_id) then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  if p_action is null or p_action not in ('create', 'replace', 'revoke') then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  select * into r from public.annual_student_records where id = p_record_id and academy_id = p_academy_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'not_found'; end if;
  select * into current_link from public.parent_report_links where annual_student_record_id = r.id and closed_at is null for update;

  if p_action = 'revoke' then
    if current_link.id is not null then
      update public.parent_report_links set closed_at = clock_timestamp(), closed_by = auth.uid(), closed_reason = 'revoked'
      where id = current_link.id;
    end if;
    return edra_private.parent_report_link_json(r.id);
  end if;
  if p_action = 'create' and current_link.id is not null then return edra_private.parent_report_link_json(r.id); end if;

  -- New links only for records a parent can open now.
  if r.archived_at is not null then raise exception using errcode = 'P0001', message = 'archived_record'; end if;
  perform 1 from public.academic_years where id = r.academic_year_id and closed_at is null for share;
  if not found then raise exception using errcode = 'P0001', message = 'year_unavailable'; end if;
  if current_link.id is not null then
    update public.parent_report_links set closed_at = clock_timestamp(), closed_by = auth.uid(), closed_reason = 'replaced'
    where id = current_link.id;
  end if;
  insert into public.parent_report_links (academy_id, academic_year_id, annual_student_record_id, token, created_by)
  values (r.academy_id, r.academic_year_id, r.id, edra_private.new_parent_report_token(), auth.uid());
  return edra_private.parent_report_link_json(r.id);
end $$;

create temporary table reissued as
  select academy_id, academic_year_id, annual_student_record_id, created_by
  from public.parent_report_links where closed_at is null and length(token) = 43;
update public.parent_report_links set closed_at = clock_timestamp(), closed_by = created_by, closed_reason = 'replaced'
where closed_at is null and length(token) = 43;
insert into public.parent_report_links (academy_id, academic_year_id, annual_student_record_id, token, created_by)
select academy_id, academic_year_id, annual_student_record_id, edra_private.new_parent_report_token(), created_by from reissued;
drop table reissued;
