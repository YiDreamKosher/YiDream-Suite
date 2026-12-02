import assert from 'node:assert/strict';

export async function testDeviceClients({ db, loadMigration, act, scalar, owner, adminA, adminB, customer, register }) {
  const migration = '20261202143432_device_client_creation.sql';
  await db.exec('reset role');
  await loadMigration(migration);
  await loadMigration(migration);
  const rpc = 'public.yd_create_device_client(uuid,text,text,uuid)';
  assert.equal(await scalar("select has_function_privilege('authenticated',$1,'execute')", [rpc]), true);
  assert.equal(await scalar("select has_function_privilege('anon',$1,'execute')", [rpc]), false);
  await db.exec('create role client_request_untrusted; grant usage on schema public to client_request_untrusted');
  assert.equal(await scalar("select has_function_privilege('client_request_untrusted',$1,'execute')", [rpc]), false);
  const create = (device, name, group = '', requestId = 'a1000000-0000-4000-8000-000000000001') => scalar(
    'select public.yd_create_device_client($1,$2,$3,$4)', [device, name, group, requestId],
  );
  const asRoot = async action => {
    await db.exec('reset role');
    return action();
  };
  const requestCount = () => scalar('select count(*)::integer from private.yd_device_client_requests');
  const clientCount = () => scalar('select count(*)::integer from public.clients');

  await act('authenticated', adminA);
  const deviceId = (await register(null, 'device-client-create-a')).device_id;
  await act('authenticated', adminB);
  const foreignDevice = (await register(null, 'device-client-create-b')).device_id;
  await act('anon');
  await assert.rejects(() => create(deviceId, 'Client'), /permission denied/);
  await act('client_request_untrusted');
  await assert.rejects(() => create(deviceId, 'Client'), /permission denied/);
  await act('authenticated', customer);
  await assert.rejects(() => create(deviceId, 'Client'), /APP_ACCESS_DENIED/);
  await act('authenticated', adminA, false);
  await assert.rejects(() => create(deviceId, 'Client'), /APP_ACCESS_DENIED/);
  await act('authenticated', adminB);
  await assert.rejects(() => create(deviceId, 'Client'), /DEVICE_NOT_AVAILABLE/);
  await act('authenticated', adminA);
  await assert.rejects(() => db.query('select * from private.yd_device_client_requests'), /permission denied/);

  const before = await asRoot(() => scalar('select to_jsonb(d) from public.devices d where id=$1', [deviceId]));
  const accountsBefore = await scalar('select count(*)::integer from public.yd_app_accounts');
  const linksBefore = await scalar('select count(*)::integer from public.yd_device_links');
  const nClients = await clientCount();
  const nRequests = await requestCount();
  await act('authenticated', adminA);
  for (const [name, group, requestId] of [
    [null, '', 'a2000000-0000-4000-8000-000000000001'],
    ['', '', 'a2000000-0000-4000-8000-000000000001'],
    ['   ', '', 'a2000000-0000-4000-8000-000000000001'],
    ['x'.repeat(101), '', 'a2000000-0000-4000-8000-000000000001'],
    ['Name', 'x'.repeat(101), 'a2000000-0000-4000-8000-000000000001'],
    ['Name\nInjected', '', 'a2000000-0000-4000-8000-000000000001'],
    ['Name', 'Group\tInjected', 'a2000000-0000-4000-8000-000000000001'],
    ['Name', '', null],
  ]) await assert.rejects(() => create(deviceId, name, group, requestId), /INVALID_CLIENT/);
  await asRoot(async () => {
    assert.equal(await clientCount(), nClients);
    assert.equal(await requestCount(), nRequests);
  });

  await act('authenticated', adminA);
  const created = await create(deviceId, '  Client א  ', '  Groupe  ');
  assert.equal(created.device_id, deviceId);
  assert.equal(created.client_id, created.client.id);
  assert.equal(created.client.user_id, adminA);
  assert.equal(created.client.name, 'Client א');
  assert.equal(created.client.group_name, 'Groupe');
  assert.equal(created.configuration_status, 'needs_configuration', 'association works before approval');
  assert.deepEqual(await create(deviceId, 'Client א', 'Groupe'), created, 'retry returns the original result');
  await asRoot(async () => {
    assert.equal(await clientCount(), nClients + 1);
    assert.equal(await requestCount(), nRequests + 1);
    const after = await scalar('select to_jsonb(d) from public.devices d where id=$1', [deviceId]);
    assert.deepEqual({ ...after, client_id: before.client_id }, before, 'only client_id changed');
    assert.equal(await scalar('select count(*)::integer from public.yd_app_accounts'), accountsBefore);
    assert.equal(await scalar('select count(*)::integer from public.yd_device_links'), linksBefore);
  });
  await act('authenticated', adminA);
  await assert.rejects(() => create(deviceId, 'Different name', 'Groupe'), /CLIENT_REQUEST_CONFLICT/);
  await assert.rejects(() => create(deviceId, 'Client א', 'Other group'), /CLIENT_REQUEST_CONFLICT/);
  const otherDevice = (await register(null, 'device-client-create-another')).device_id;
  await assert.rejects(() => create(otherDevice, 'Client א', 'Groupe'), /CLIENT_REQUEST_CONFLICT/);
  await act('authenticated', owner);
  await assert.rejects(() => create(deviceId, 'Client א', 'Groupe'), /CLIENT_REQUEST_CONFLICT/);

  const ownerCreated = await create(foreignDevice, 'Owner creates in correct shop', null,
    'a1000000-0000-4000-8000-000000000002');
  assert.equal(ownerCreated.client.user_id, adminB, 'owner creation follows device tenant, not actor tenant');
  await act('authenticated', adminA);
  await assert.rejects(() => scalar('select public.yd_assign_device_client($1,$2)', [deviceId, ownerCreated.client_id]), /CLIENT_NOT_AVAILABLE/);
  await scalar('select public.yd_assign_device_client($1,null)', [deviceId]);
  await assert.rejects(() => create(deviceId, 'Client א', 'Groupe'), /CLIENT_REQUEST_CONFLICT/);
  await asRoot(async () => assert.equal(await scalar('select client_id from public.devices where id=$1', [deviceId]), null));
  await act('authenticated', adminA);
  await scalar('select public.yd_assign_device_client($1,$2)', [deviceId, created.client_id]);

  // Deleted clients keep a private tombstone: a delayed retry cannot recreate them.
  await asRoot(() => db.query('delete from public.clients where id=$1', [created.client_id]));
  await act('authenticated', adminA);
  await assert.rejects(() => create(deviceId, 'Client א', 'Groupe'), /CLIENT_REQUEST_CONFLICT/);
  await asRoot(async () => {
    assert.equal(await clientCount(), nClients + 1);
    assert.equal(await requestCount(), nRequests + 2);
    await db.query('update public.platform_admins set is_active=false where user_id=$1', [adminA]);
  });
  await act('authenticated', adminA);
  await assert.rejects(() => create(deviceId, 'Inactive admin'), /APP_ACCESS_DENIED/);
  await asRoot(() => db.query('update public.platform_admins set is_active=true where user_id=$1', [adminA]));

  await asRoot(() => db.query("update auth.sessions set not_after=now()-interval '1 second' where user_id=$1", [adminA]));
  await act('authenticated', adminA);
  await assert.rejects(() => create(deviceId, 'Expired session'), /APP_ACCESS_DENIED/);
  await asRoot(() => db.query('update auth.sessions set not_after=null where user_id=$1', [adminA]));

  // Failing the assignment rolls back the newly inserted client and retry mapping.
  await asRoot(() => db.exec(`
    create function private.yd_test_reject_client_assignment() returns trigger language plpgsql as $$
    begin
      raise exception 'TEST_ASSIGNMENT_FAILED';
    end;
    $$;
    create trigger reject_test_client_assignment before update of client_id on public.devices
      for each row execute function private.yd_test_reject_client_assignment();
  `));
  await act('authenticated', adminA);
  const atomicRequest = 'a1000000-0000-4000-8000-000000000003';
  await assert.rejects(() => create(deviceId, 'Atomic client', '', atomicRequest), /TEST_ASSIGNMENT_FAILED/);
  await asRoot(async () => {
    assert.equal(await scalar('select count(*)::integer from public.clients where name=$1', ['Atomic client']), 0);
    assert.equal(await scalar('select count(*)::integer from private.yd_device_client_requests where request_id=$1', [atomicRequest]), 0);
    await db.exec('drop trigger reject_test_client_assignment on public.devices; drop function private.yd_test_reject_client_assignment()');
  });
  await act('authenticated', adminA);
  const atomic = await create(deviceId, 'Atomic client', '', atomicRequest);
  await asRoot(() => loadMigration(migration));
  await act('authenticated', adminA);
  assert.deepEqual(await create(deviceId, 'Atomic client', '', atomicRequest), atomic, 'migration reruns preserve idempotency');
  await db.exec('reset role');
  console.log('Device clients: live ownership, owner shop boundaries, atomic creation, retry isolation and unchanged approval/account state passed.');
}
