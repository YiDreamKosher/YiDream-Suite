-- Device-reported application visibility is a bounded observation, separate
-- from policy approval and whether the phone applied its restrictions.
create table if not exists private.yd_device_app_inventory (
  device_id uuid primary key references public.devices(id) on delete cascade,
  policy_revision bigint not null check (policy_revision>=0),
  reported_at timestamptz not null default now(),
  inventory jsonb not null check (jsonb_typeof(inventory)='object'
    and octet_length(inventory::text)<=196608
    and jsonb_typeof(inventory->'apps')='array'
    and jsonb_array_length(inventory->'apps')<=500)
);
alter table private.yd_device_app_inventory enable row level security;
revoke all on private.yd_device_app_inventory from public,anon,authenticated;

create or replace function private.yd_normalize_device_apps(inventory jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare
  item jsonb;
  value text;
  field text;
  used text[]:='{}';
  total integer;
  included integer;
  label_whitespace constant text:=chr(32)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)
    ||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)
    ||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279);
begin
  if inventory is null or jsonb_typeof(inventory) is distinct from 'object'
    or octet_length(inventory::text)>196608
    or not(inventory ?& array['schema_version','total_installed','truncated','apps'])
    or exists(select 1 from jsonb_object_keys(inventory) k
      where k not in ('schema_version','total_installed','truncated','apps'))
    or jsonb_typeof(inventory->'schema_version') is distinct from 'number'
    or inventory->>'schema_version'<>'1'
    or jsonb_typeof(inventory->'total_installed') is distinct from 'number'
    or inventory->>'total_installed' !~ '^[0-9]{1,5}$'
    or jsonb_typeof(inventory->'truncated') is distinct from 'boolean'
    or jsonb_typeof(inventory->'apps') is distinct from 'array'
  then raise exception 'INVALID_DEVICE_INVENTORY'; end if;
  total:=(inventory->>'total_installed')::integer;
  included:=jsonb_array_length(inventory->'apps');
  if total>10000 or included>500 or total<included
    or (inventory->>'truncated')::boolean is distinct from (total>included)
  then raise exception 'INVALID_DEVICE_INVENTORY'; end if;

  for item in select * from jsonb_array_elements(inventory->'apps') loop
    if jsonb_typeof(item) is distinct from 'object'
      or not(item ?& array['package_name','label','hidden','enabled','system','manageable','video_capable'])
      or exists(select 1 from jsonb_object_keys(item) k
        where k not in ('package_name','label','hidden','enabled','system','manageable','video_capable'))
      or jsonb_typeof(item->'package_name') is distinct from 'string'
      or jsonb_typeof(item->'label') is distinct from 'string'
      or jsonb_typeof(item->'hidden') not in ('boolean','null')
    then raise exception 'INVALID_DEVICE_INVENTORY'; end if;
    value:=item->>'package_name';
    if length(value)>200 or value !~ '^[A-Za-z][A-Za-z0-9_]*([.][A-Za-z][A-Za-z0-9_]*)+$'
      or value=any(used) then raise exception 'INVALID_DEVICE_INVENTORY'; end if;
    used:=array_append(used,value);
    value:=item->>'label';
    if length(btrim(value,label_whitespace))<1 or length(value)>120
      or value ~ '[[:cntrl:]]' or value ~ ('['||chr(127)||'-'||chr(159)||']')
    then raise exception 'INVALID_DEVICE_INVENTORY'; end if;
    foreach field in array array['enabled','system','manageable','video_capable'] loop
      if jsonb_typeof(item->field) is distinct from 'boolean'
      then raise exception 'INVALID_DEVICE_INVENTORY'; end if;
    end loop;
  end loop;
  return inventory;
end;
$$;

create or replace function public.yd_report_device_apps(
  device_token text,policy_revision bigint,inventory jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  device uuid:=public.yd_require_device(device_token);
  normalized jsonb;
  current_revision bigint;
  report_time timestamptz;
begin
  if policy_revision is null or policy_revision<0 then raise exception 'INVALID_INVENTORY_REVISION'; end if;
  normalized:=private.yd_normalize_device_apps(inventory);
  -- Match the v3 policy reporter's link lock and live account/session recheck.
  perform 1 from public.yd_device_links l where l.device_id=device
    and l.token_hash=public.yd_token_hash(device_token) for update;
  if not found then raise exception 'APP_ACCESS_DENIED'; end if;
  perform public.yd_require_device(device_token);
  insert into private.yd_device_policy(device_id) values(device) on conflict do nothing;
  select p.revision into current_revision from private.yd_device_policy p where p.device_id=device for update;
  if policy_revision<current_revision then raise exception 'STALE_INVENTORY'; end if;
  if policy_revision>current_revision then raise exception 'INVALID_INVENTORY_REVISION'; end if;
  insert into private.yd_device_app_inventory as i(device_id,policy_revision,reported_at,inventory)
    values(device,policy_revision,now(),normalized)
    on conflict(device_id) do update set policy_revision=excluded.policy_revision,
      reported_at=excluded.reported_at,inventory=excluded.inventory
    returning i.reported_at into report_time;
  return jsonb_build_object('device_id',device,'policy_revision',policy_revision,'reported_at',report_time);
end;
$$;

create or replace function public.yd_admin_device_apps(target_device uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare device public.devices:=private.yd_lock_admin_device(target_device);
begin
  if device.configuration_status<>'configured' then raise exception 'CONFIGURED_DEVICE_REQUIRED'; end if;
  return (select jsonb_build_object('device_id',device.id,'reported_at',i.reported_at,
    'policy_revision',i.policy_revision,'current_revision',coalesce(p.revision,0),'inventory',i.inventory)
    from (select device.id as id) d
    left join private.yd_device_policy p on p.device_id=d.id
    left join private.yd_device_app_inventory i on i.device_id=d.id);
end;
$$;

revoke all on function private.yd_normalize_device_apps(jsonb) from public,anon,authenticated;
revoke all on function public.yd_report_device_apps(text,bigint,jsonb),public.yd_admin_device_apps(uuid)
  from public,anon,authenticated;
grant execute on function public.yd_report_device_apps(text,bigint,jsonb) to anon,authenticated;
grant execute on function public.yd_admin_device_apps(uuid) to authenticated;
notify pgrst,'reload schema';
