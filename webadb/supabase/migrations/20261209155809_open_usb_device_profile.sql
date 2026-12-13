begin;

alter table private.yd_device_policy
  drop constraint if exists yd_device_policy_device_profile_check,
  add constraint yd_device_policy_device_profile_check
    check (device_profile in ('mp3', 'qin', 'open'));

create or replace function public.yd_open_profile_supported() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.yd_require_live_admin();
  return true;
end;
$$;

create or replace function public.yd_admin_set_usb_open_profile(target_device uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  device public.devices;
begin
  perform private.yd_require_live_admin();
  perform pg_advisory_xact_lock(673219843);
  device := private.yd_lock_admin_device(target_device);
  if device.configuration_status not in ('needs_configuration', 'configured') then
    raise exception 'DEVICE_NOT_AVAILABLE';
  end if;
  perform 1 from private.yd_usb_registrations where device_id = device.id for share;
  if not found then
    raise exception 'USB_REGISTRATION_REQUIRED';
  end if;

  insert into private.yd_device_policy(device_id) values (device.id) on conflict do nothing;
  -- Discard the previous USB allow-list and its derived exclusions. Per-device
  -- rules, scoped approvals and video exceptions are stored separately.
  update private.yd_device_policy p
  set device_profile = 'open',
      usb_app_overrides = '{}'::jsonb,
      usb_managed_packages = '{}'::text[],
      usb_default_packages = '{}'::text[],
      usb_disabled_families = '{}'::text[],
      profile_sources_version = 1,
      web_enabled = case when p.device_profile is distinct from 'open' then null else p.web_enabled end,
      app_store_enabled = case when p.device_profile is distinct from 'open' then null else p.app_store_enabled end,
      revision = p.revision + 1,
      apply_failed = false
  where p.device_id = device.id and (
    p.device_profile is distinct from 'open'
    or p.usb_app_overrides <> '{}'::jsonb
    or cardinality(p.usb_managed_packages) <> 0
    or cardinality(p.usb_default_packages) <> 0
    or cardinality(p.usb_disabled_families) <> 0
    or p.profile_sources_version <> 1
  );
  return private.yd_policy_json_v2(device.id);
end;
$$;

create or replace function public.yd_admin_set_device_controls(
  target_device uuid, profile text, app_requests_enabled boolean, site_requests_enabled boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  device public.devices;
begin
  if (profile is not null and profile not in ('mp3', 'qin', 'open'))
    or app_requests_enabled is null or site_requests_enabled is null then
    raise exception 'INVALID_DEVICE_CONTROLS';
  end if;
  perform pg_advisory_xact_lock(673219843);
  device := private.yd_lock_admin_device(target_device);
  -- A compatible APK must be verified by USB before first applying this profile.
  if profile = 'open' and not exists (
    select 1 from private.yd_device_policy p where p.device_id = device.id and p.device_profile = 'open'
  ) then
    raise exception 'OPEN_PROFILE_USB_REQUIRED';
  end if;
  perform private.yd_write_device_controls(device.id, profile, true, app_requests_enabled, site_requests_enabled);
  return private.yd_policy_json_v2(device.id);
end;
$$;

revoke all on function public.yd_open_profile_supported(), public.yd_admin_set_usb_open_profile(uuid),
  public.yd_admin_set_device_controls(uuid, text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.yd_open_profile_supported(), public.yd_admin_set_usb_open_profile(uuid),
  public.yd_admin_set_device_controls(uuid, text, boolean, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
