-- Store only bounded, structured policy-apply results from the current device session.
begin;

alter table private.yd_device_policy add column if not exists apply_diagnostics jsonb;

-- Unknown fields and free-form messages never enter the private policy row.
create or replace function private.yd_normalize_policy_diagnostics(diagnostics jsonb, applied boolean)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  item jsonb;
  failure jsonb;
  failures jsonb := '[]'::jsonb;
  normalized jsonb := '{}'::jsonb;
  field text;
  value text;
begin
  if diagnostics is null or jsonb_typeof(diagnostics) is distinct from 'object'
    or octet_length(diagnostics::text) > 8192 then
    raise exception 'INVALID_POLICY_DIAGNOSTICS';
  end if;
  if exists (select 1 from jsonb_object_keys(diagnostics) k
    where k not in ('app_version', 'app_version_code', 'android_sdk', 'failures'))
    or jsonb_typeof(diagnostics->'failures') is distinct from 'array' then
    raise exception 'INVALID_POLICY_DIAGNOSTICS';
  end if;
  if jsonb_array_length(diagnostics->'failures') > 12 then
    raise exception 'INVALID_POLICY_DIAGNOSTICS';
  end if;
  if diagnostics ? 'app_version' then
    value := diagnostics->>'app_version';
    if jsonb_typeof(diagnostics->'app_version') is distinct from 'string'
      or length(value) not between 1 and 24 or value !~ '^v?[0-9]+[.][0-9]+[.][0-9]+$' then
      raise exception 'INVALID_POLICY_DIAGNOSTICS';
    end if;
    normalized := normalized || jsonb_build_object('app_version', value);
  end if;
  if diagnostics ? 'app_version_code' then
    value := diagnostics->>'app_version_code';
    if jsonb_typeof(diagnostics->'app_version_code') is distinct from 'number'
      or value !~ '^[0-9]{1,10}$' then
      raise exception 'INVALID_POLICY_DIAGNOSTICS';
    end if;
    if value::bigint not between 1 and 2147483647 then
      raise exception 'INVALID_POLICY_DIAGNOSTICS';
    end if;
    normalized := normalized || jsonb_build_object('app_version_code', value::integer);
  end if;
  if diagnostics ? 'android_sdk' then
    value := diagnostics->>'android_sdk';
    if jsonb_typeof(diagnostics->'android_sdk') is distinct from 'number'
      or value !~ '^[0-9]{1,3}$' then
      raise exception 'INVALID_POLICY_DIAGNOSTICS';
    end if;
    if value::integer not between 26 and 100 then
      raise exception 'INVALID_POLICY_DIAGNOSTICS';
    end if;
    normalized := normalized || jsonb_build_object('android_sdk', value::integer);
  end if;
  for item in select * from jsonb_array_elements(diagnostics->'failures') loop
    if jsonb_typeof(item) is distinct from 'object' then
      raise exception 'INVALID_POLICY_DIAGNOSTICS';
    end if;
    if exists (select 1 from jsonb_object_keys(item) k where k not in ('code', 'package_name', 'permission'))
      or jsonb_typeof(item->'code') is distinct from 'string'
      or item->>'code' not in (
        'not_device_owner', 'critical_package_conflict', 'installation_channel_conflict',
        'unmanaged_package_conflict', 'visibility_state_failed', 'hide_refused', 'restore_refused',
        'permission_identity_rejected', 'permission_state_unavailable', 'permission_grant_refused',
        'local_cache_failed', 'debugging_not_blocked', 'unknown_sources_not_blocked',
        'app_updates_blocked', 'maintenance_key_missing', 'security_state_unavailable'
      ) then
      raise exception 'INVALID_POLICY_DIAGNOSTICS';
    end if;
    failure := jsonb_build_object('code', item->>'code');
    foreach field in array array['package_name', 'permission'] loop
      if item ? field then
        value := item->>field;
        if jsonb_typeof(item->field) is distinct from 'string'
          or length(value) not between 1 and 200
          or value !~ '^[A-Za-z][A-Za-z0-9_]*([.][A-Za-z][A-Za-z0-9_]*)+$' then
          raise exception 'INVALID_POLICY_DIAGNOSTICS';
        end if;
        failure := failure || jsonb_build_object(field, value);
      end if;
    end loop;
    if not exists (select 1 from jsonb_array_elements(failures) f where f = failure) then
      failures := failures || jsonb_build_array(failure);
    end if;
  end loop;
  if applied and jsonb_array_length(failures) <> 0 then
    raise exception 'INVALID_POLICY_DIAGNOSTICS';
  end if;
  return normalized || jsonb_build_object('failures', failures);
end;
$$;

-- This remains an invoker-only private helper called by the guarded RPCs.
-- Keep the v2 device/account/session gate, lock order and timed-site capability check.
create or replace function private.yd_record_device_policy(
  device_token text, policy_revision bigint, applied boolean, supports_windows boolean, diagnostics jsonb
) returns void language plpgsql set search_path = '' as $$
declare
  device uuid := public.yd_require_device(device_token);
  normalized jsonb;
begin
  if policy_revision is null or policy_revision < 0 or applied is null then
    raise exception 'INVALID_POLICY_REPORT';
  end if;
  if diagnostics is not null then
    normalized := private.yd_normalize_policy_diagnostics(diagnostics, applied);
  end if;

  perform 1 from public.yd_device_links l where l.device_id = device and l.token_hash = public.yd_token_hash(device_token) for update;
  if not found then
    raise exception 'APP_ACCESS_DENIED';
  end if;
  perform public.yd_require_device(device_token);
  insert into private.yd_device_policy(device_id) values (device) on conflict do nothing;
  perform 1 from private.yd_device_policy p where p.device_id = device for update;
  if not supports_windows and exists (
    select 1 from private.yd_active_temporary_site_rules(device)
  ) then
    return;
  end if;
  update private.yd_device_policy p set
    applied_revision = case when applied then policy_revision else p.applied_revision end,
    last_sync_at = now(),
    apply_failed = not applied,
    apply_diagnostics = normalized
  where p.device_id = device and p.revision = policy_revision;
end;
$$;

-- Legacy reports clear obsolete diagnostics only when they acknowledge the current revision.
create or replace function private.yd_record_device_policy(
  device_token text, policy_revision bigint, applied boolean, supports_windows boolean
) returns void language plpgsql set search_path = '' as $$
begin
  perform private.yd_record_device_policy(device_token, policy_revision, applied, supports_windows, null);
end;
$$;

create or replace function private.yd_policy_json(target_device uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object(
 'revision',coalesce(p.revision,0),'apps',private.yd_effective_app_rules(target_device),
 'app_overrides',coalesce(p.usb_app_overrides,'{}'::jsonb)||coalesce(p.apps,'{}'::jsonb)||private.yd_scoped_rules(target_device,'app'),
 'sites',case when not private.yd_web_enabled(target_device) then '{}'::jsonb else coalesce(p.sites,'{}'::jsonb)||private.yd_scoped_rules(target_device,'site') end,
 'applied_revision',coalesce(p.applied_revision,0),'last_sync_at',p.last_sync_at,'apply_failed',coalesce(p.apply_failed,false),
 'apply_diagnostics',p.apply_diagnostics,
 'device_profile',p.device_profile,'profile_display_name',(select display_name from private.yd_profile_defaults where profile=p.device_profile),'app_requests_enabled',coalesce(p.app_requests_enabled,false),
 'web_enabled',private.yd_web_enabled(target_device),'app_store_enabled',coalesce(p.app_store_enabled,p.device_profile is distinct from 'mp3'),
 'site_requests_enabled',private.yd_web_enabled(target_device) and coalesce(p.site_requests_enabled,false),
 'profile_apps',case when p.device_profile in ('mp3','qin') then to_jsonb(private.yd_profile_packages(p.device_profile)) else null end,
 'utility_families',to_jsonb(array(select f from unnest(private.yd_profile_utilities(p.device_profile)) f where not(f=any(coalesce(p.usb_disabled_families,'{}'::text[]))) order by f)),
 'profile_revision',private.yd_profile_revision(p.device_profile),
 'video_blocked',private.yd_profile_video_blocked(p.device_profile),
 'video_exceptions',coalesce(to_jsonb(private.yd_effective_video_exceptions(target_device)),'[]'::jsonb),
 'video_exception_overrides',coalesce(to_jsonb(p.video_exceptions),'[]'::jsonb),
 'video_denials',coalesce(to_jsonb(p.video_denials),'[]'::jsonb),
 'video_exception_utility_families',to_jsonb(array(select distinct e->>'utility_family' from jsonb_array_elements(coalesce(private.yd_profile_entries(p.device_profile),'[]'::jsonb)) e where e->>'utility_family' is not null and (e->>'allow_video')::boolean and not((e->>'utility_family')=any(coalesce(p.usb_disabled_families,'{}'::text[]))) order by e->>'utility_family')),
 'video_capable_packages',to_jsonb(private.yd_video_packages())
 ) from (select target_device as id) d left join private.yd_device_policy p on p.device_id=d.id;
$$;

create or replace function public.yd_report_device_policy_v3(
  device_token text, policy_revision bigint, applied boolean, diagnostics jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  -- SQL NULL is reserved for legacy reports, which cannot supply diagnostics.
  if diagnostics is null then
    perform public.yd_require_device(device_token);
    raise exception 'INVALID_POLICY_DIAGNOSTICS';
  end if;
  perform private.yd_record_device_policy(device_token, policy_revision, applied, true, diagnostics);
  return private.yd_policy_json_v2(public.yd_require_device(device_token));
end;
$$;

revoke all on function private.yd_normalize_policy_diagnostics(jsonb, boolean),
  private.yd_record_device_policy(text, bigint, boolean, boolean, jsonb)
  from public, anon, authenticated;
revoke all on function public.yd_report_device_policy_v3(text, bigint, boolean, jsonb)
  from public, anon, authenticated;
grant execute on function public.yd_report_device_policy_v3(text, bigint, boolean, jsonb)
  to anon, authenticated;

notify pgrst, 'reload schema';
commit;
