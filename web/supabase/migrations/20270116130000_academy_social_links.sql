-- Academy profile links: optional Facebook, Instagram, TikTok and Google Maps location URLs beside the
-- existing phone and WhatsApp. Stored in canonical https form (the app normalizes input first); the checks
-- below are the authority, so a direct write can't store another site or a non-https link.

alter table public.academies
  add column facebook_url text default null,
  add column instagram_url text default null,
  add column tiktok_url text default null,
  add column location_url text default null,
  add constraint academies_facebook_url_format check (
    facebook_url is null or (length(facebook_url) <= 300 and facebook_url ~ '^https://((www|m)\.)?(facebook|fb)\.com/[^[:space:]]+$')),
  add constraint academies_instagram_url_format check (
    instagram_url is null or (length(instagram_url) <= 300 and instagram_url ~ '^https://(www\.)?instagram\.com/[^[:space:]]+$')),
  add constraint academies_tiktok_url_format check (
    tiktok_url is null or (length(tiktok_url) <= 300 and tiktok_url ~ '^https://((www|vm|vt)\.)?tiktok\.com/[^[:space:]]+$')),
  add constraint academies_location_url_format check (
    location_url is null or (length(location_url) <= 300 and location_url ~ '^https://((www\.)?google\.[a-z.]+/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl/maps)(/[^[:space:]]*)?$'));

-- Editors write the links through the existing Owner/Head Admin update policy.
grant update (facebook_url, instagram_url, tiktok_url, location_url) on table public.academies to authenticated;
