-- Client creation is a record assignment, never a device approval or account activation.
-- A retry key is bound to the live actor, device and normalized form data. Keeping
-- a tombstone when the client is deleted prevents a delayed retry creating it again.
create table if not exists private.yd_device_client_requests (
  request_id uuid primary key,
  device_id uuid not null references public.devices(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null,
  client_name text not null check (length(client_name) between 1 and 100),
  client_group text not null check (length(client_group) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists yd_device_client_requests_device_idx
  on private.yd_device_client_requests(device_id);
create index if not exists yd_device_client_requests_actor_idx
  on private.yd_device_client_requests(actor_id);
alter table private.yd_device_client_requests enable row level security;
revoke all on private.yd_device_client_requests from public, anon, authenticated;

create or replace function public.yd_create_device_client(
  target_device uuid, client_name text, client_group text, request_id uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  device public.devices := private.yd_lock_admin_device(target_device, false);
  actor uuid := auth.uid();
  label text := trim(client_name);
  group_label text := trim(coalesce(client_group, ''));
  request private.yd_device_client_requests;
  client public.clients;
begin
  if request_id is null or label is null or length(label) not between 1 and 100
    or length(group_label) > 100 or label ~ '[[:cntrl:]]' or group_label ~ '[[:cntrl:]]'
  then
    raise exception 'INVALID_CLIENT';
  end if;

  -- Serialize a reused UUID even when two requests name different devices.
  perform pg_advisory_xact_lock(hashtextextended(request_id::text, 19426173));
  select r.* into request from private.yd_device_client_requests r
    where r.request_id = yd_create_device_client.request_id;
  if found then
    if request.device_id <> device.id or request.actor_id <> actor
      or request.client_name <> label or request.client_group <> group_label
      or device.client_id is distinct from request.client_id
    then
      raise exception 'CLIENT_REQUEST_CONFLICT';
    end if;
    select c.* into client from public.clients c
      where c.id = request.client_id and c.user_id = device.user_id;
    if not found then
      raise exception 'CLIENT_REQUEST_CONFLICT';
    end if;
  else
    insert into public.clients(user_id, name, group_name)
      values (device.user_id, label, group_label) returning * into client;
    insert into private.yd_device_client_requests(request_id, device_id, actor_id, client_id, client_name, client_group)
      values (request_id, device.id, actor, client.id, label, group_label);
    update public.devices set client_id = client.id where id = device.id;
    insert into public.activity_logs(user_id, action)
      values (actor, 'Client créé et associé : ' || client.name);
  end if;
  return jsonb_build_object('device_id', device.id, 'client_id', client.id,
    'client', to_jsonb(client), 'configuration_status', device.configuration_status);
end;
$$;

revoke all on function public.yd_create_device_client(uuid, text, text, uuid) from public, anon;
grant execute on function public.yd_create_device_client(uuid, text, text, uuid) to authenticated;
notify pgrst, 'reload schema';
