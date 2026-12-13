begin;

alter table private.yd_device_policy
  add column if not exists chrome_requested boolean not null default false,
  add column if not exists chrome_mode text not null default 'approved' check (chrome_mode in ('approved','family')),
  add column if not exists chrome_status text check (chrome_status in ('ready','active','unsupported','failed')),
  add column if not exists chrome_report_revision bigint,
  add column if not exists chrome_report_token_hash text,
  add column if not exists chrome_removal_pending boolean not null default false;

create or replace function private.yd_chrome_policy(target_device uuid) returns jsonb
language sql stable set search_path = '' as $$
  select private.yd_policy_json_v2(target_device) || jsonb_build_object('managed_chrome', jsonb_build_object(
    'requested', coalesce(p.chrome_requested, false),
    'enabled', coalesce(p.chrome_requested, false) and private.yd_web_enabled(target_device),
    'mode', coalesce(p.chrome_mode, 'approved'),
    'status', case when l.device_id is not null then p.chrome_status end,
    'reported_revision', case when l.device_id is not null then p.chrome_report_revision end
  ))
  from (select target_device as id) d
  left join private.yd_device_policy p on p.device_id = d.id
  left join public.yd_device_links l on l.device_id = d.id and l.token_hash = p.chrome_report_token_hash;
$$;

create or replace function public.yd_admin_device_policy(target_device uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.yd_lock_admin_device(target_device);
  return private.yd_chrome_policy(target_device);
end;
$$;

create or replace function public.yd_get_device_policy_v4(device_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.yd_chrome_policy(public.yd_require_device(device_token));
$$;

create or replace function public.yd_set_managed_chrome(target_device uuid, enabled boolean, mode text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  device public.devices := private.yd_lock_admin_device(target_device);
  policy private.yd_device_policy;
  credential text;
begin
  if device.configuration_status is distinct from 'configured' then raise exception 'CONFIGURED_DEVICE_REQUIRED'; end if;
  if enabled is null or mode is null or mode not in ('approved', 'family') then raise exception 'INVALID_DEVICE_RULE'; end if;
  select l.token_hash into credential from public.yd_device_links l where l.device_id = device.id for update;
  insert into private.yd_device_policy(device_id) values (device.id) on conflict do nothing;
  select p.* into policy from private.yd_device_policy p where p.device_id = device.id for update;
  if enabled = policy.chrome_requested and (not enabled or mode = policy.chrome_mode) then
    return private.yd_chrome_policy(device.id);
  end if;
  if enabled and not private.yd_web_enabled(device.id) then raise exception 'WEB_DISABLED'; end if;
  if enabled and (credential is null or policy.chrome_report_token_hash is distinct from credential
    or coalesce(policy.chrome_status, '') not in ('ready','active')) then
    raise exception 'MANAGED_CHROME_UNAVAILABLE';
  end if;
  update private.yd_device_policy p set chrome_requested = enabled,
    chrome_mode = case when enabled then mode else p.chrome_mode end,
    chrome_removal_pending = not enabled, revision = p.revision + 1, apply_failed = false
  where p.device_id = device.id;
  return private.yd_chrome_policy(device.id);
end;
$$;

-- Older clients can still report all existing controls. They cannot acknowledge a Chrome transition.
create or replace function private.yd_record_chrome_policy(
  device_token text, policy_revision bigint, applied boolean, supports_windows boolean,
  diagnostics jsonb, reported_chrome text
) returns void language plpgsql set search_path = '' as $$
declare
  device uuid := public.yd_require_device(device_token);
  credential text := public.yd_token_hash(device_token);
  policy private.yd_device_policy;
  normalized jsonb;
  enabled boolean;
  confirmed boolean;
begin
  if policy_revision is null or policy_revision < 0 or applied is null
    or (reported_chrome is not null and reported_chrome not in ('active','ready','unsupported','failed')) then
    raise exception 'INVALID_POLICY_REPORT';
  end if;
  if diagnostics is not null then normalized := private.yd_normalize_policy_diagnostics(diagnostics, applied); end if;
  perform 1 from public.yd_device_links l where l.device_id = device and l.token_hash = credential for update;
  if not found then raise exception 'APP_ACCESS_DENIED'; end if;
  perform public.yd_require_device(device_token);
  insert into private.yd_device_policy(device_id) values (device) on conflict do nothing;
  select p.* into policy from private.yd_device_policy p where p.device_id = device for update;
  if policy.revision <> policy_revision then return; end if;
  if reported_chrome is null then
    if policy.chrome_report_token_hash = credential then
      update private.yd_device_policy set chrome_status = null, chrome_report_revision = null,
        chrome_report_token_hash = null where device_id = device;
    end if;
    if policy.chrome_requested or policy.chrome_removal_pending then return; end if;
  end if;
  if not supports_windows and exists (select 1 from private.yd_active_temporary_site_rules(device)) then return; end if;
  enabled := policy.chrome_requested and private.yd_web_enabled(device);
  if (enabled and reported_chrome = 'ready') or (not enabled and reported_chrome = 'active') then
    raise exception 'INVALID_POLICY_REPORT';
  end if;
  confirmed := applied and reported_chrome is distinct from 'failed' and (not enabled or reported_chrome = 'active');
  update private.yd_device_policy p set
    applied_revision = case when confirmed then policy_revision else p.applied_revision end,
    last_sync_at = now(), apply_failed = not confirmed, apply_diagnostics = normalized,
    chrome_status = reported_chrome,
    chrome_report_revision = case when reported_chrome is not null then policy_revision end,
    chrome_report_token_hash = case when reported_chrome is not null then credential end,
    chrome_removal_pending = p.chrome_removal_pending and reported_chrome is distinct from 'ready'
      and reported_chrome is distinct from 'unsupported'
  where p.device_id = device;
end;
$$;

create or replace function private.yd_record_device_policy(
  device_token text, policy_revision bigint, applied boolean, supports_windows boolean, diagnostics jsonb
) returns void language sql set search_path = '' as $$
  select private.yd_record_chrome_policy(device_token, policy_revision, applied, supports_windows, diagnostics, null);
$$;

create or replace function public.yd_report_device_policy_v4(
  device_token text, policy_revision bigint, applied boolean, diagnostics jsonb, chrome_status text
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if diagnostics is null or chrome_status is null then raise exception 'INVALID_POLICY_REPORT'; end if;
  perform private.yd_record_chrome_policy(device_token, policy_revision, applied, true, diagnostics, chrome_status);
  return private.yd_chrome_policy(public.yd_require_device(device_token));
end;
$$;

revoke all on function private.yd_chrome_policy(uuid), private.yd_record_chrome_policy(text,bigint,boolean,boolean,jsonb,text)
  from public, anon, authenticated;
revoke all on function public.yd_set_managed_chrome(uuid,boolean,text), public.yd_get_device_policy_v4(text),
  public.yd_report_device_policy_v4(text,bigint,boolean,jsonb,text) from public, anon, authenticated;
grant execute on function public.yd_set_managed_chrome(uuid,boolean,text) to authenticated;
grant execute on function public.yd_get_device_policy_v4(text), public.yd_report_device_policy_v4(text,bigint,boolean,jsonb,text)
  to authenticated, anon;
notify pgrst, 'reload schema';
commit;
