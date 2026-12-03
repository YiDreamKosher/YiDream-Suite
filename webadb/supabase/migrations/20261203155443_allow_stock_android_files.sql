-- The owner explicitly allows Android's stock Files app in every base profile.
-- Qin inherits MP3. This exception does not include Files by Google or OEM apps.
do $$
declare
  stock_packages constant text[] := array['com.android.documentsui','com.google.android.documentsui'];
  previous private.yd_profile_defaults;
  body jsonb;
  collisions integer;
  previous_video_packages text[];
begin
  -- Serialize with owner edits, preserving any concurrent profile customization.
  perform pg_advisory_xact_lock(673219843);
  select d.* into previous from private.yd_profile_defaults d where d.profile='mp3' for update;
  if not found then raise exception 'MP3_PROFILE_REQUIRED'; end if;

  if exists(select 1 from private.yd_profile_defaults d
    cross join lateral jsonb_array_elements(d.entries) e
    where d.profile='qin' and (e->>'id'='android-files' or e->'packages' ?| stock_packages)) then
    raise exception 'ANDROID_FILES_QIN_COLLISION';
  end if;

  select count(*) into collisions from jsonb_array_elements(previous.entries) e
    where e->>'id'='android-files' or e->'packages' ?| stock_packages;
  if collisions>0 then
    -- A retry is a no-op only for the exact, already-approved stock entry.
    -- Keep an owner's label; never broaden a partial or differently grouped entry.
    if collisions=1 and exists(select 1 from jsonb_array_elements(previous.entries) e
      where e->>'id'='android-files' and jsonb_array_length(e->'packages')=2
        and e->'packages' ?& stock_packages and e->'utility_family'='null'::jsonb
        and e->'video_capable'='true'::jsonb and e->'allow_video'='true'::jsonb) then
      return;
    end if;
    raise exception 'ANDROID_FILES_MP3_COLLISION';
  end if;

  if jsonb_array_length(previous.entries)>=50 then raise exception 'ANDROID_FILES_PROFILE_ENTRY_LIMIT'; end if;
  body := previous.entries || jsonb_build_array(jsonb_build_object(
    'id','android-files','label','Fichiers Android','packages',to_jsonb(stock_packages),
    'utility_family',null,'video_capable',true,'allow_video',true));
  if exists(select 1 from jsonb_array_elements(body) e
    where jsonb_array_length(e->'packages')>20) then
    raise exception 'ANDROID_FILES_PROFILE_PACKAGE_LIMIT';
  end if;
  if (select count(distinct package) from (
    select jsonb_array_elements_text(e->'packages') as package from jsonb_array_elements(body) e
    union all
    select jsonb_array_elements_text(e->'packages') as package
      from private.yd_profile_defaults d cross join lateral jsonb_array_elements(d.entries) e
      where d.profile<>'mp3'
  ) packages)>100 then raise exception 'ANDROID_FILES_PROFILE_PACKAGE_LIMIT'; end if;

  previous_video_packages := private.yd_video_packages();
  update private.yd_profile_defaults d set entries=body,revision=d.revision+1,updated_at=now()
    where d.profile='mp3';
  -- Keep explicit app/video denials, USB choices, accounts and applied results.
  -- Refresh non-profile policies only if the shared video classification changes.
  update private.yd_device_policy p set revision=p.revision+1
    where p.device_profile in ('mp3','qin')
      or previous_video_packages is distinct from private.yd_video_packages();
end;
$$;
