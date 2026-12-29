-- Coupon type colors: managers pick one of a fixed palette per academy type, shown on the web and in the instructor
-- companion (tickets, batch rows). A type without a color keeps the clients' alternating default.
--
-- Non-destructive: one nullable column with a palette check, the options read gains `color`, and one manager-only
-- function sets it (idempotent: it stores a value, so a retry needs no receipt).
begin;

alter table public.content_coupon_types
  add column color text check (color in ('green', 'lilac', 'blue', 'amber', 'rose', 'teal'));

do $$ declare definition text; updated text;
begin
  definition := pg_get_functiondef('public.get_content_coupon_options(uuid)'::regprocedure);
  updated := replace(definition, '''isDefault'',t.is_default,''allTracks'',true)', '''isDefault'',t.is_default,''allTracks'',true,''color'',t.color)');
  if updated = definition then raise exception 'Coupon options contract changed'; end if;
  execute updated;
end $$;

-- A null type is the year's academy Regular, created on first use like a prefix change.
create function public.set_content_coupon_type_color(p_academy_id uuid, p_type_id uuid, p_year_id uuid, p_color text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  perform edra_private.offering_gate();
  perform edra_private.learning_actor(p_academy_id, true);
  if p_color is not null and p_color not in ('green', 'lilac', 'blue', 'amber', 'rose', 'teal') then raise exception 'validation'; end if;
  if p_type_id is null then
    perform edra_private.academy_coupon_year(p_academy_id, p_year_id);
    target := edra_private.academy_coupon_default(p_academy_id, p_year_id);
  else
    target := p_type_id;
  end if;
  perform edra_private.coupon_type_gate(p_academy_id, target);
  update public.content_coupon_types set color = p_color where id = target and academy_id = p_academy_id and not retired;
  if not found then raise exception 'validation'; end if;
  return jsonb_build_object('id', target, 'color', p_color);
end $$;
revoke all on function public.set_content_coupon_type_color(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.set_content_coupon_type_color(uuid, uuid, uuid, text) to authenticated;

commit;
