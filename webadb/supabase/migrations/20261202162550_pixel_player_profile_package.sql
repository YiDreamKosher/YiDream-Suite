-- Keep existing Pixel Player identifiers and owner choices; add the verified
-- Google Play package to the MP3 baseline inherited by Qin.
do $$
declare
  package_name constant text := 'com.theveloper.pixelplayer';
  legacy_package constant text := 'com.pixel.offlineplayer';
  previous private.yd_profile_defaults;
  body jsonb;
  entry_index integer;
  previous_video_packages text[];
begin
  -- Use the same lock as owner profile edits so no concurrent edit is lost.
  perform pg_advisory_xact_lock(673219843);
  select d.* into previous from private.yd_profile_defaults d where d.profile='mp3' for update;
  if not found then raise exception 'MP3_PROFILE_REQUIRED'; end if;

  if exists(select 1 from jsonb_array_elements(previous.entries) e
    where e->'packages' ? package_name) then return; end if;
  if exists(select 1 from private.yd_profile_defaults d
    cross join lateral jsonb_array_elements(d.entries) e
    where d.profile='qin' and e->'packages' ? package_name) then
    raise exception 'PIXEL_PACKAGE_ALREADY_IN_QIN';
  end if;

  previous_video_packages := private.yd_video_packages();
  body := previous.entries;
  select (ordinality-1)::integer into entry_index
    from jsonb_array_elements(body) with ordinality as entries(entry,ordinality)
    where entry->>'id'='pixel-player' or entry->'packages' ? legacy_package
    order by (entry->>'id'='pixel-player') desc,ordinality limit 1;

  if entry_index is null then
    if exists(select 1 from private.yd_profile_defaults d
      cross join lateral jsonb_array_elements(d.entries) e
      where d.profile='qin' and e->'packages' ? legacy_package) then
      raise exception 'PIXEL_LEGACY_PACKAGE_ALREADY_IN_QIN';
    end if;
    if jsonb_array_length(body)>=50 then raise exception 'PIXEL_PROFILE_ENTRY_LIMIT'; end if;
    body := body || jsonb_build_array(jsonb_build_object('id','pixel-player','label','Pixel Player',
      'packages',jsonb_build_array(legacy_package,package_name),'utility_family',null,
      'video_capable',false,'allow_video',true));
  else
    if jsonb_array_length(body->entry_index->'packages')>=20 then
      raise exception 'PIXEL_PROFILE_PACKAGE_LIMIT';
    end if;
    body := jsonb_set(body,array[entry_index::text,'packages'],
      (body->entry_index->'packages') || jsonb_build_array(package_name));
  end if;

  -- Both lists are managed together by USB preparation; keep their union bounded.
  if (select count(distinct package) from (
    select jsonb_array_elements_text(e->'packages') as package from jsonb_array_elements(body) e
    union all
    select jsonb_array_elements_text(e->'packages') as package
      from private.yd_profile_defaults d cross join lateral jsonb_array_elements(d.entries) e
      where d.profile<>'mp3'
  ) packages)>100 then raise exception 'PIXEL_PROFILE_PACKAGE_LIMIT'; end if;

  update private.yd_profile_defaults d set entries=body,revision=d.revision+1,updated_at=now()
    where d.profile='mp3';
  -- Preserve every explicit grant/denial, pending result, account and approval.
  -- A changed shared video registry also affects policies without a base profile.
  update private.yd_device_policy p set revision=p.revision+1
    where p.device_profile in ('mp3','qin')
      or previous_video_packages is distinct from private.yd_video_packages();
end;
$$;
