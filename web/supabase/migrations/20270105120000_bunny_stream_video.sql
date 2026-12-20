-- Bunny Stream replaces Mux as the video provider (clean development replacement; no provider media is kept).
-- One Bunny video GUID is both the TUS upload target and the playback identity, so the separate direct-upload
-- id goes: `provider_asset_id` holds the GUID from the moment an upload starts, and `playback_id` repeats it once
-- the provider reports the video playable. Previously uploaded Mux videos are not converted and must be
-- uploaded again. The constraints that named the removed column are recreated without it.
begin;

alter table public.content_assets drop constraint content_assets_youtube_source;
alter table public.content_assets drop constraint content_assets_placeholder_shape;
alter table public.content_assets drop column provider_upload_id;

alter table public.content_assets add constraint content_assets_youtube_source check (
  youtube_id is null or (youtube_id ~ '^[A-Za-z0-9_-]{11}$' and kind = 'video'
    and provider_asset_id is null and playback_id is null and storage_path is null)
);
alter table public.content_assets add constraint content_assets_placeholder_shape check (
  not placeholder or (kind = 'video' and status = 'ready'
    and provider_asset_id is null and playback_id is null and duration_seconds is not null));

comment on column public.content_assets.provider_asset_id is 'Bunny Stream video GUID, set when a video upload starts.';
comment on column public.content_assets.playback_id is 'Bunny Stream video GUID once the video is playable; null while uploading, processing or failed.';

commit;
