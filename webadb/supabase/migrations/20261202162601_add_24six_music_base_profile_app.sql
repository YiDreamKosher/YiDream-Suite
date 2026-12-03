-- Add the owner-approved music-only package as a distinct MP3 base entry.
-- Official listing: https://play.google.com/store/apps/details?id=app.tfs.music
-- The existing app.tfs.prod entry and all owner choices remain unchanged.
do $$
declare
  package_name constant text := 'app.tfs.music';
  previous private.yd_profile_defaults;
  body jsonb;
  entry_index integer;
  previous_video_packages text[];
begin
  perform pg_advisory_xact_lock(673219843);
  select d.* into previous from private.yd_profile_defaults d where d.profile='mp3' for update;
  if not found then raise exception 'MP3_PROFILE_REQUIRED'; end if;

  if exists(select 1 from jsonb_array_elements(previous.entries) e
    where e->'packages' ? package_name) then return; end if;
  if exists(select 1 from private.yd_profile_defaults d
    cross join lateral jsonb_array_elements(d.entries) e
    where d.profile='qin' and e->'packages' ? package_name) then
    raise exception 'MUSIC24SIX_PACKAGE_ALREADY_IN_QIN';
  end if;

  previous_video_packages := private.yd_video_packages();
  body := previous.entries;
  select (ordinality-1)::integer into entry_index
    from jsonb_array_elements(body) with ordinality as entries(entry,ordinality)
    where entry->>'id'='24six-music' limit 1;
  if entry_index is null then
    if jsonb_array_length(body)>=50 then raise exception 'MUSIC24SIX_PROFILE_ENTRY_LIMIT'; end if;
    body := body || jsonb_build_array(jsonb_build_object('id','24six-music','label','24Six Music',
      'packages',jsonb_build_array(package_name),'utility_family',null,
      'video_capable',false,'allow_video',true));
  else
    if jsonb_array_length(body->entry_index->'packages')>=20 then
      raise exception 'MUSIC24SIX_PROFILE_PACKAGE_LIMIT';
    end if;
    body := jsonb_set(body,array[entry_index::text,'packages'],
      (body->entry_index->'packages') || jsonb_build_array(package_name));
  end if;

  if (select count(distinct package) from (
    select jsonb_array_elements_text(e->'packages') as package from jsonb_array_elements(body) e
    union all
    select jsonb_array_elements_text(e->'packages') as package
      from private.yd_profile_defaults d cross join lateral jsonb_array_elements(d.entries) e
      where d.profile<>'mp3'
  ) packages)>100 then raise exception 'MUSIC24SIX_PROFILE_PACKAGE_LIMIT'; end if;

  update private.yd_profile_defaults d set entries=body,revision=d.revision+1,updated_at=now()
    where d.profile='mp3';
  -- Keep per-device decisions, application failures, accounts and approvals.
  update private.yd_device_policy p set revision=p.revision+1
    where p.device_profile in ('mp3','qin')
      or previous_video_packages is distinct from private.yd_video_packages();
end;
$$;
