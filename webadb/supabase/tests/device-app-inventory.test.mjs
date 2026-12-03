import assert from 'node:assert/strict';

export async function testDeviceAppInventory({ db, loadMigration, act, scalar, owner, adminA, adminB, customer,
  register, createAccount, assignAccount, redeem, adminPolicy, phonePolicyV2, reportV2, setRule }) {
  const migration = '20261202164657_device_app_inventory.sql';
  await db.exec('reset role');
  await loadMigration(migration);
  await loadMigration(migration);
  const reportRpc = 'public.yd_report_device_apps(text,bigint,jsonb)';
  const readRpc = 'public.yd_admin_device_apps(uuid)';
  for (const role of ['anon','authenticated']) {
    assert.equal(await scalar('select has_function_privilege($1,$2,\'execute\')',[role,reportRpc]),true);
    assert.equal(await scalar('select has_table_privilege($1,\'private.yd_device_app_inventory\',\'select\')',[role]),false);
    assert.equal(await scalar('select has_table_privilege($1,\'private.yd_device_app_inventory\',\'insert\')',[role]),false);
  }
  assert.equal(await scalar("select has_function_privilege('anon',$1,'execute')",[readRpc]),false);
  assert.equal(await scalar("select has_function_privilege('authenticated',$1,'execute')",[readRpc]),true);
  assert.equal(await scalar("select relrowsecurity from pg_class where oid='private.yd_device_app_inventory'::regclass"),true);
  await db.exec('create role inventory_untrusted; grant usage on schema public to inventory_untrusted');
  for (const rpc of [reportRpc,readRpc,'private.yd_normalize_device_apps(jsonb)']) {
    assert.equal(await scalar("select has_function_privilege('inventory_untrusted',$1,'execute')",[rpc]),false);
  }
  await act('inventory_untrusted');
  await assert.rejects(()=>db.query("select public.yd_report_device_apps(null,0,'{}')"),/permission denied/);

  const read = device => scalar('select public.yd_admin_device_apps($1)',[device]);
  const report = (token,revision,inventory) => scalar('select public.yd_report_device_apps($1,$2,$3)',
    [token,revision,inventory===null?null:JSON.stringify(inventory)]);
  const app = (name='com.example.player',extra={}) => ({package_name:name,label:'Player',hidden:true,
    enabled:true,system:false,manageable:true,video_capable:false,...extra});
  const envelope = apps => ({schema_version:1,total_installed:apps.length,truncated:false,apps});
  const body = envelope([app('com.example.hidden',{label:'מוזיקה <img src=x>'}),
    app('com.example.disabled',{hidden:false,enabled:false,system:true}),
    app('com.example.unknown',{hidden:null,manageable:false,video_capable:true})]);

  await act('authenticated',adminA);
  const deviceId=(await register(null,'bounded-app-inventory')).device_id;
  await assert.rejects(()=>read(deviceId),/CONFIGURED_DEVICE_REQUIRED/);
  await act('authenticated',owner);
  await scalar('select public.set_device_configured($1,true)',[deviceId]);
  await act('authenticated',adminA);
  await setRule(deviceId,'app','com.example.hidden',false);
  const account=await createAccount('inventory@example.invalid');
  const activation=await assignAccount(account.id,deviceId);
  await act('anon');
  const session=await redeem(activation.code);
  await act('anon','',true,session.app_token);
  let revision=(await phonePolicyV2(session.token)).revision;
  await reportV2(session.token,revision,false);
  const send=(value=body,version=revision)=>report(session.token,version,value);
  const snapshot=async()=>{
    await db.exec('reset role');
    const result={
      policy:await scalar('select to_jsonb(p) from private.yd_device_policy p where device_id=$1',[deviceId]),
      device:await scalar('select to_jsonb(d) from public.devices d where id=$1',[deviceId]),
      account:await scalar('select to_jsonb(a) from public.yd_app_accounts a where id=$1',[account.id]),
      link:await scalar('select to_jsonb(l) from public.yd_device_links l where device_id=$1',[deviceId]),
    };
    await act('anon','',true,session.app_token);
    return result;
  };
  const before=await snapshot();
  await assert.rejects(()=>db.query('select * from private.yd_device_app_inventory'),/permission denied/);
  await assert.rejects(()=>db.query('select private.yd_normalize_device_apps($1)',[JSON.stringify(body)]),/permission denied/);
  await assert.rejects(()=>read(deviceId),/permission denied/);
  await act('authenticated',adminA);
  assert.deepEqual(await read(deviceId),{device_id:deviceId,reported_at:null,policy_revision:null,current_revision:revision,inventory:null});
  await act('anon','',true,session.app_token);
  const result=await send();
  assert.deepEqual(Object.keys(result).sort(),['device_id','policy_revision','reported_at']);
  assert.equal(result.device_id,deviceId);
  assert.equal(result.policy_revision,revision);
  assert.ok(Number.isFinite(Date.parse(result.reported_at)));
  assert.deepEqual(await snapshot(),before,'inventory reporting must not alter policy results, accounts or approval');
  await act('authenticated',adminA);
  assert.deepEqual(await read(deviceId),{device_id:deviceId,reported_at:result.reported_at,
    policy_revision:revision,current_revision:revision,inventory:body});
  await act('authenticated',owner);
  assert.deepEqual((await read(deviceId)).inventory,body);
  await act('authenticated',adminB);
  await assert.rejects(()=>read(deviceId),/DEVICE_NOT_AVAILABLE/);
  await act('authenticated',adminA,false);
  await assert.rejects(()=>read(deviceId),/APP_ACCESS_DENIED/);
  await act('authenticated',customer);
  await assert.rejects(()=>read(deviceId),/APP_ACCESS_DENIED/);
  await act('anon','',true,session.app_token);

  const invalid=[null,[],{},'inventory',{...body,extra:'never stored'},
    {...body,schema_version:2},{...body,schema_version:'1'},
    {...body,total_installed:null},{...body,total_installed:'3'},{...body,total_installed:-1},
    {...body,total_installed:3.5},{...body,total_installed:10001},{...body,total_installed:2},
    {...body,truncated:'false'},{...body,truncated:true},{...body,total_installed:4},
    {...body,apps:null},{...body,apps:{}},{...body,apps:[null]},{...body,apps:[[]]},
    {...body,apps:[{}]},{...body,apps:['com.example.player']},
    envelope([app(),app()]),envelope([app('android')]),envelope([app('com.1invalid')]),
    envelope([app('com.example.*')]),envelope([app('a.'+'b'.repeat(199))]),
    envelope([app(undefined,{package_name:null})]),envelope([app(undefined,{label:null})]),
    ...['','   ','\u00a0','\ufeff'].map(label=>envelope([app(undefined,{label})])),
    envelope([app(undefined,{label:'x'.repeat(121)})]),envelope([app(undefined,{label:'line\nbreak'})]),
    envelope([app(undefined,{label:'control\u0085'})]),envelope([app(undefined,{label:'control\u007f'})]),
    envelope([app(undefined,{hidden:'true'})]),envelope([app(undefined,{enabled:null})]),
    envelope([app(undefined,{system:0})]),envelope([app(undefined,{manageable:1})]),
    envelope([app(undefined,{video_capable:null})]),envelope([app(undefined,{version_code:1})]),
    envelope([app(undefined,{permissions:['android.permission.CAMERA']})]),
    envelope(Array.from({length:501},(_,i)=>app('com.example.inventory'+i))),
  ];
  const missingHidden=app();delete missingHidden.hidden;invalid.push(envelope([missingHidden]));
  const oversized=envelope(Array.from({length:500},(_,i)=>app('com.example.inventory'+i,{label:'😀'.repeat(120)})));
  assert.ok(Buffer.byteLength(JSON.stringify(oversized),'utf8')>196608);invalid.push(oversized);
  for(const value of invalid) await assert.rejects(()=>send(value),/INVALID_DEVICE_INVENTORY/);
  assert.deepEqual(await snapshot(),before);
  await act('authenticated',adminA);
  assert.deepEqual((await read(deviceId)).inventory,body,'invalid reports leave the last complete inventory intact');
  await act('anon','',true,session.app_token);

  const maximum={schema_version:1,total_installed:10000,truncated:true,
    apps:Array.from({length:500},(_,i)=>app('com.example.inventory'+i))};
  await send(maximum);
  const boundary=envelope([app('a.'+'b'.repeat(198),{label:'😀'.repeat(120),hidden:null})]);
  await send(boundary);
  await send(envelope([]));
  await send({schema_version:1,total_installed:10000,truncated:true,apps:[]});
  const observed=envelope([app('com.example.hidden',{hidden:false,enabled:false})]);
  await send(observed);
  assert.deepEqual(await snapshot(),before,'visibility observations cannot grant an application rule');
  await act('authenticated',adminA);
  assert.equal((await adminPolicy(deviceId)).app_overrides['com.example.hidden'],false);
  await setRule(deviceId,'app','com.example.hidden',true);
  revision=(await adminPolicy(deviceId)).revision;
  const pending=await read(deviceId);
  assert.equal(pending.policy_revision,revision-1);
  assert.equal(pending.current_revision,revision);
  await act('anon','',true,session.app_token);
  const afterRule=await snapshot();
  await assert.rejects(()=>send(body,revision-1),/STALE_INVENTORY/);
  await assert.rejects(()=>send(body,revision+1),/INVALID_INVENTORY_REVISION/);
  for(const value of [null,-1]) await assert.rejects(()=>send(body,value),/INVALID_INVENTORY_REVISION/);
  assert.deepEqual(await snapshot(),afterRule);
  await act('authenticated',adminA);
  assert.deepEqual(await read(deviceId),pending);
  await act('anon','',true,session.app_token);
  await send(body);
  assert.deepEqual(await snapshot(),afterRule);

  const deny=()=>assert.rejects(()=>send(),/APP_ACCESS_DENIED/);
  await act('anon');await deny();
  await act('anon','',true,'wrong-session');await deny();
  await act('anon','',true,session.app_token);
  await assert.rejects(()=>report('wrong-device-token',revision,body),/APP_ACCESS_DENIED/);
  await db.exec('reset role');
  await db.query("update public.yd_device_links set app_session_expires_at=now()-interval '1 second' where device_id=$1",[deviceId]);
  await act('anon','',true,session.app_token);await deny();
  await db.exec('reset role');
  await db.query("update public.yd_device_links set app_session_expires_at=now()+interval '1 day' where device_id=$1",[deviceId]);
  await db.query('update public.yd_app_accounts set is_active=false where id=$1',[account.id]);
  await act('anon','',true,session.app_token);await deny();
  await db.exec('reset role');
  await db.query('update public.yd_app_accounts set is_active=true where id=$1',[account.id]);
  await db.query('update public.platform_admins set is_active=false where user_id=$1',[adminA]);
  await act('anon','',true,session.app_token);await deny();
  await act('authenticated',adminA);await assert.rejects(()=>read(deviceId),/APP_ACCESS_DENIED/);
  await db.exec('reset role');
  await db.query('update public.platform_admins set is_active=true where user_id=$1',[adminA]);
  await act('authenticated',owner);
  await scalar('select public.set_device_configured($1,false)',[deviceId]);
  await act('anon','',true,session.app_token);await deny();
  await act('authenticated',owner);
  await scalar('select public.set_device_configured($1,true)',[deviceId]);

  await act('authenticated',adminB);
  const foreignDevice=(await register(null,'bounded-app-inventory-foreign')).device_id;
  await act('authenticated',owner);
  await scalar('select public.set_device_configured($1,true)',[foreignDevice]);
  await act('authenticated',adminB);
  const foreignAccount=await createAccount('inventory-foreign@example.invalid');
  const foreignActivation=await assignAccount(foreignAccount.id,foreignDevice);
  await act('anon');const foreignSession=await redeem(foreignActivation.code);
  await act('anon','',true,session.app_token);
  await assert.rejects(()=>report(foreignSession.token,0,body),/APP_ACCESS_DENIED/);
  await act('anon','',true,foreignSession.app_token);await deny();

  await db.exec('reset role');
  const authUser='c7770000-0000-4000-8000-000000000001';
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'inventory-auth@example.invalid',now())",[authUser]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$1)',[authUser]);
  await db.query("update public.yd_app_accounts set auth_user_id=$1,email='inventory-auth@example.invalid',email_verified=true where id=$2",[authUser,account.id]);
  await act('authenticated',authUser,false);await deny();
  await act('authenticated',customer);await deny();
  await act('authenticated',authUser);await send();
  await db.exec('reset role');
  await db.query('delete from auth.sessions where user_id=$1',[authUser]);
  await act('authenticated',authUser);await deny();
  await db.exec('reset role');
  await db.query('insert into auth.sessions(id,user_id) values($1,$1)',[authUser]);
  await loadMigration(migration);
  await act('authenticated',adminA);
  const final=await read(deviceId);
  assert.deepEqual(final.inventory,body,'migration reruns preserve observations');
  assert.equal(final.policy_revision,revision);
  await db.exec('reset role');
  console.log('Device app inventory: bounded exact schema, live device/account gates, admin ownership, stale-revision isolation and unchanged protection/account state passed.');
}
