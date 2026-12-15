-- Academy banner and curriculum section artwork (owner-approved vector artwork library).
--
-- * Artwork ids are `<subject>/<slug>` from the bundled library (src/lib/artwork/catalog.ts, exported from the
--   repository artwork gallery). The database checks only the id format; the application validates ids against the
--   catalog and renders an unknown id as no artwork, so retiring a piece later needs no data rewrite here.
-- * A color is a lowercase `#rrggbb` primary that recolors the artwork; null keeps the artwork's own color.
-- * Every academy has a banner. Existing academies are backfilled and new ones are filled on insert from the
--   subject: English and Arabic keywords pick an artwork subject (Abstract when nothing matches) and a stable hash of
--   the academy id picks the piece, so academies with the same subject vary. Backfilled banners keep the artwork's
--   own color. The backfill does not touch updated_at, so profile forms opened before the migration still save.
-- * Sections optionally carry artwork. It is set by managers or the section's creator, as for renaming, through a
--   revision-checked curriculum command.
begin;

-- Default artwork --------------------------------------------------------------------------------------------
create function edra_private.artwork_subject(p_subject text) returns text
language sql immutable set search_path = '' as $$
  with s as (select translate(lower(coalesce(p_subject, '')), 'أإآةى', 'اااهي') as v)
  select case
    when v ~ '(physic|فيزي)' then 'physics'
    when v ~ '(math|algebra|geometr|calculus|statistic|رياضيات|جبر|هندس|تفاضل|احصا)' then 'mathematics'
    when v ~ '(chem|كيميا|كمياء)' then 'chemistry'
    when v ~ '(biolog|\mbio\M|احيا|بيولوج)' then 'biology'
    when v ~ '(programming|coding|\mcode\M|computer|python|javascript|\mjava\M|\mict\M|برمج|حاسب|حاسوب|كمبيوتر|كومبيوتر)' then 'coding'
    when v ~ '(english|arabic|french|german|italian|spanish|language|grammar|literat|عربي|انجليز|انكليز|لغه|لغات|فرنس|الماني|ايطالي|اسباني)' then 'languages'
    else 'abstract' end
  from s
$$;

-- The approved artwork per subject at the time of this migration, in catalog order.
create function edra_private.default_artwork(p_subject text, p_seed uuid) returns text
language plpgsql immutable set search_path = '' as $$
declare ids text[] := case edra_private.artwork_subject(p_subject)
      when 'physics' then array['physics/ac-oscillator', 'physics/atom', 'physics/black-hole', 'physics/electric-circuit', 'physics/gas-piston', 'physics/hydraulic-manometer', 'physics/induction-coil', 'physics/laser-cavity', 'physics/magnetic-field', 'physics/microchip-diode', 'physics/orbit', 'physics/pendulum', 'physics/photoelectric-photon', 'physics/prism', 'physics/projectile', 'physics/pulley-system', 'physics/solar-turbine', 'physics/sound-waves', 'physics/spectral-lines', 'physics/telescope', 'physics/wave-interference']
      when 'mathematics' then array['mathematics/bell-curve', 'mathematics/binomial-pascal', 'mathematics/complex-plane', 'mathematics/force-vectors', 'mathematics/integral-area', 'mathematics/isometric-blocks', 'mathematics/log-exponential', 'mathematics/matrix-brackets', 'mathematics/mobius-strip', 'mathematics/momentum-collision', 'mathematics/parabola-roots', 'mathematics/regression-scatter', 'mathematics/similar-triangles', 'mathematics/spatial-vectors', 'mathematics/tangent-derivative', 'mathematics/unit-circle', 'mathematics/venn-diagram']
      when 'chemistry' then array['chemistry/analytical-balance', 'chemistry/benzene', 'chemistry/crystal-lattice', 'chemistry/distillation', 'chemistry/equilibrium-arrows', 'chemistry/flask', 'chemistry/galvanic-cell', 'chemistry/molecular-bond', 'chemistry/periodic-blocks', 'chemistry/polymer-chain', 'chemistry/test-tubes', 'chemistry/titration', 'chemistry/transition-alloy']
      when 'biology' then array['biology/antibody-shield', 'biology/cell', 'biology/cell-division', 'biology/double-helix', 'biology/ecosystem-cycle', 'biology/endocrine-feedback', 'biology/enzyme-substrate', 'biology/human-heart', 'biology/kidney-nephron', 'biology/leaf', 'biology/microscope', 'biology/mitochondria', 'biology/mushroom', 'biology/neuron', 'biology/skeletal-joint']
      when 'languages' then array['languages/ampersand', 'languages/calligraphy-brush', 'languages/conversation', 'languages/letterform', 'languages/manuscript-scroll', 'languages/open-book', 'languages/poetic-lyre', 'languages/quill', 'languages/reading-stack', 'languages/syntax-tree', 'languages/theater-masks']
      when 'coding' then array['coding/algorithms', 'coding/api-network', 'coding/cloud-deploy', 'coding/cpp', 'coding/cybersecurity', 'coding/data-structures', 'coding/debugging', 'coding/git-branch', 'coding/html-css', 'coding/javascript', 'coding/neural-network', 'coding/python', 'coding/recursion', 'coding/sql', 'coding/terminal-cli', 'coding/typescript']
      when 'abstract' then array['abstract/eclipse', 'abstract/ripples', 'abstract/spirograph', 'abstract/steps-up']
    end; n integer;
begin
  n := array_length(ids, 1);
  return ids[1 + (((hashtext(p_seed::text)::bigint % n) + n) % n)::integer];
end $$;

-- Academy banner ----------------------------------------------------------------------------------------------
alter table public.academies
  add column banner_artwork text constraint academies_banner_artwork_format check (banner_artwork ~ '^[a-z]+/[a-z0-9-]+$'),
  add column banner_color text constraint academies_banner_color_format check (banner_color ~ '^#[0-9a-f]{6}$');

alter table public.academies disable trigger academies_set_updated_at;
update public.academies set banner_artwork = edra_private.default_artwork(subject, id);
alter table public.academies enable trigger academies_set_updated_at;
alter table public.academies alter column banner_artwork set not null;

create function edra_private.academy_default_banner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.banner_artwork is null then new.banner_artwork := edra_private.default_artwork(new.subject, new.id); end if;
  return new;
end $$;
create trigger academies_default_banner before insert on public.academies
  for each row execute function edra_private.academy_default_banner();

-- The profile editors (Owner, Head Admin) already update the other profile columns under the same policy.
grant update (banner_artwork, banner_color) on table public.academies to authenticated;

-- Section artwork -----------------------------------------------------------------------------------------------
alter table public.content_curriculum_sections
  add column artwork text constraint content_curriculum_sections_artwork_format check (artwork ~ '^[a-z]+/[a-z0-9-]+$'),
  add column artwork_color text constraint content_curriculum_sections_artwork_color_format check (artwork_color ~ '^#[0-9a-f]{6}$'),
  add constraint content_curriculum_sections_artwork_color_check check (artwork_color is null or artwork is not null);

-- Sets or clears a section's artwork and color (managers or its creator). Null artwork removes both.
create function public.set_curriculum_section_artwork(p_academy_id uuid, p_program_id uuid, p_expected_revision integer,
  p_section_id uuid, p_artwork text, p_color text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.content_programs := edra_private.curriculum_program(p_academy_id, p_program_id, true);
  manager boolean := public.academy_role_for(p_academy_id) in ('owner', 'head_admin', 'admin'); s public.content_curriculum_sections;
begin
  if p_expected_revision is distinct from p.curriculum_revision then raise exception 'curriculum_conflict'; end if;
  if (p_artwork is not null and p_artwork !~ '^[a-z]+/[a-z0-9-]+$') or (p_color is not null and (p_artwork is null or p_color !~ '^#[0-9a-f]{6}$')) then
    raise exception 'validation';
  end if;
  select * into s from public.content_curriculum_sections where id = p_section_id and program_id = p.id for update;
  if not found then raise exception 'not_found'; end if;
  if not manager and s.created_by is distinct from auth.uid() then raise exception 'forbidden'; end if;
  update public.content_curriculum_sections set artwork = p_artwork, artwork_color = p_color where id = s.id;
  return jsonb_build_object('revision', edra_private.curriculum_bump(p.id));
end $$;

revoke all on function public.set_curriculum_section_artwork(uuid, uuid, integer, uuid, text, text) from public, anon;
grant execute on function public.set_curriculum_section_artwork(uuid, uuid, integer, uuid, text, text) to authenticated;
revoke all on function edra_private.artwork_subject(text), edra_private.default_artwork(text, uuid), edra_private.academy_default_banner()
  from public, anon, authenticated;

commit;
