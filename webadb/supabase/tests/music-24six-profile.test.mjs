import assert from 'node:assert/strict';

export async function testMusic24sixProfile({ db, loadMigration, scalar, owner, adminA }) {
  const migration = '20261202162601_add_24six_music_base_profile_app.sql';
  const packageName = 'app.tfs.music';
  const ids = ['b6900000-0000-4000-8000-000000000001', 'b6900000-0000-4000-8000-000000000002',
    'b6900000-0000-4000-8000-000000000003'];
  const entry = (id, packages, extra = {}) => ({ id, label: id, packages, utility_family: null,
    video_capable: false, allow_video: true, ...extra });
  const entries = () => scalar("select entries from private.yd_profile_defaults where profile='mp3'");
  const policies = () => Promise.all(ids.map(id => scalar('select to_jsonb(p) from private.yd_device_policy p where device_id=$1', [id])));
  const defaults = () => scalar('select jsonb_agg(to_jsonb(d) order by profile) from private.yd_profile_defaults d');
  const setEntries = body => db.query("update private.yd_profile_defaults set entries=$1::jsonb where profile='mp3'", [JSON.stringify(body)]);
  const scenario = async action => {
    await db.exec('reset role; begin');
    try {
      for (const [i, profile] of ['mp3','qin',null].entries()) {
        await db.query("insert into public.devices(id,user_id,name,platform) values($1,$2,'24Six Music regression','Android')", [ids[i],adminA]);
        await db.query(`insert into private.yd_device_policy(device_id,device_profile,revision,applied_revision,
          apply_failed,apps,usb_app_overrides) values($1,$2,23,18,true,$3::jsonb,$3::jsonb)`,
        [ids[i],profile,JSON.stringify({ [packageName]: false, 'com.example.ownerexception': true })]);
      }
      await db.query(`update private.yd_profile_defaults set revision=51,display_name='Owner base',
        video_blocked=true,updated_by=$1,updated_at='2026-01-01T00:00:00Z' where profile='mp3'`, [owner]);
      await action();
    } finally { await db.exec('rollback'); }
  };
  const rejectUnchanged = async error => {
    const beforeDefaults = await defaults(), beforePolicies = await policies();
    await db.exec('savepoint rejected_migration');
    await assert.rejects(() => loadMigration(migration), error);
    await db.exec('rollback to rejected_migration');
    assert.deepEqual(await defaults(),beforeDefaults);
    assert.deepEqual(await policies(),beforePolicies);
  };

  await scenario(async () => {
    const pixel = entry('pixel-player',['com.pixel.offlineplayer','com.theveloper.pixelplayer'],{label:'Owner Pixel'});
    const prod = entry('24six',['app.tfs.prod'],{label:'Owner 24Six',video_capable:true});
    const beforeEntries = [pixel,prod,entry('notes',['com.example.notes'])];
    await setEntries(beforeEntries);
    const beforeDefaults = await defaults(), before = await policies();
    const devices = await scalar('select jsonb_agg(to_jsonb(d) order by id) from public.devices d');
    const accounts = await scalar('select count(*)::integer from public.yd_app_accounts');
    const links = await scalar('select count(*)::integer from public.yd_device_links');
    assert.equal((await entries()).flatMap(item=>item.packages).filter(name=>name==='app.tfs.prod').length,1);
    await loadMigration(migration);
    assert.deepEqual((await entries()).find(item=>item.id==='24six'),prod);
    assert.deepEqual(await entries(), [...beforeEntries,entry('24six-music',[packageName],{label:'24Six Music'})]);
    const afterDefaults = await defaults(), after = await policies();
    const mp3 = afterDefaults.find(d=>d.profile==='mp3'), oldMp3 = beforeDefaults.find(d=>d.profile==='mp3');
    for (const field of ['display_name','video_blocked','updated_by']) assert.equal(mp3[field],oldMp3[field]);
    assert.equal(mp3.revision,oldMp3.revision+1);
    assert.deepEqual(afterDefaults.find(d=>d.profile==='qin'),beforeDefaults.find(d=>d.profile==='qin'));
    after.forEach((policy,i)=>assert.deepEqual(policy,{...before[i],revision:before[i].revision+(i<2?1:0)}));
    for (const id of ids.slice(0,2)) {
      const policy = await scalar('select private.yd_policy_json($1)',[id]);
      assert.equal(policy.profile_apps.filter(name=>name==='app.tfs.prod').length,1);
      assert.equal(policy.profile_apps.filter(name=>name===packageName).length,1);
      assert.equal(policy.app_overrides[packageName],false);
    }
    assert.deepEqual(await scalar('select jsonb_agg(to_jsonb(d) order by id) from public.devices d'),devices);
    assert.equal(await scalar('select count(*)::integer from public.yd_app_accounts'),accounts);
    assert.equal(await scalar('select count(*)::integer from public.yd_device_links'),links);
    await loadMigration(migration);
    assert.deepEqual(await defaults(),afterDefaults);
    assert.deepEqual(await policies(),after);
  });

  await scenario(async () => {
    const old = entry('24six-music',['com.example.owneryuni'],{label:'Owner renamed 24Six Music',video_capable:true,allow_video:false});
    await setEntries([old]);
    const before = await policies();
    await loadMigration(migration);
    assert.deepEqual(await entries(),[{...old,packages:[...old.packages,packageName]}]);
    (await policies()).forEach((policy,i)=>assert.deepEqual(policy,{...before[i],revision:before[i].revision+1}));
  });

  await scenario(async () => {
    await setEntries([entry('24six-music',['com.example.owneryuni']),entry('owner-music',[packageName],{allow_video:false})]);
    const beforeDefaults = await defaults(), before = await policies();
    await loadMigration(migration);
    assert.deepEqual(await defaults(),beforeDefaults);
    assert.deepEqual(await policies(),before);
  });

  await scenario(async () => {
    await setEntries([entry('notes',['com.example.notes'])]);
    await db.query("update private.yd_profile_defaults set entries=$1::jsonb where profile='qin'",
      [JSON.stringify([entry('owner-qin-player',[packageName])])]);
    await rejectUnchanged(/MUSIC24SIX_PACKAGE_ALREADY_IN_QIN/);
  });

  await scenario(async () => {
    await setEntries(Array.from({length:50},(_,i)=>entry('entry-'+i,['com.example.yuni'+i])));
    await rejectUnchanged(/MUSIC24SIX_PROFILE_ENTRY_LIMIT/);
  });
  await scenario(async () => {
    await setEntries([entry('24six-music',Array.from({length:20},(_,i)=>'com.example.yunivariant'+i))]);
    await rejectUnchanged(/MUSIC24SIX_PROFILE_PACKAGE_LIMIT/);
  });
  await scenario(async () => {
    const yuni = entry('24six-music',Array.from({length:19},(_,i)=>'com.example.yunivariant'+i));
    await setEntries([yuni,...Array.from({length:49},(_,i)=>entry('entry-'+i,['com.example.yuni'+i]))]);
    await loadMigration(migration);
    assert.equal((await entries()).length,50);
    assert.equal((await entries())[0].packages.length,20);
  });

  for (const size of [99,100]) {
    await scenario(async () => {
      const packages = Array.from({length:size},(_,i)=>'com.example.yunilimit'+i), body=[];
      for (let i=0;i<packages.length;i+=20) body.push(entry('batch-'+i,packages.slice(i,i+20)));
      await setEntries(body);
      await db.query("update private.yd_profile_defaults set entries='[]' where profile='qin'");
      if (size===100) await rejectUnchanged(/MUSIC24SIX_PROFILE_PACKAGE_LIMIT/);
      else {
        await loadMigration(migration);
        assert.equal(new Set((await entries()).flatMap(item=>item.packages)).size,100);
      }
    });
  }

  await scenario(async () => {
    const prod = entry('24six',['app.tfs.prod'],{label:'Owner 24Six',video_capable:true});
    await setEntries([prod,entry('pixel-player',['com.pixel.offlineplayer'])]);
    await db.query("update private.yd_profile_defaults set entries='[]' where profile='qin'");
    const migrations = ['20261202162550_pixel_player_profile_package.sql',
      '20261202162555_yuni_base_profile_app.sql',migration,
      '20261202162605_add_nova_launcher_base_profile_app.sql'];
    const before = await policies();
    for (const name of migrations) await loadMigration(name);
    const body = await entries(), packages = body.flatMap(item=>item.packages);
    assert.deepEqual(body.find(item=>item.id==='24six'),prod);
    for (const name of ['app.tfs.prod','app.tfs.music','com.pixel.offlineplayer',
      'com.theveloper.pixelplayer','com.pixelmusickosher.player.debug','com.teslacoilsw.launcher']) {
      assert.equal(packages.filter(value=>value===name).length,1);
    }
    const after = await policies(), afterDefaults = await defaults();
    after.forEach((policy,i)=>assert.deepEqual(policy,{...before[i],revision:before[i].revision+(i<2?4:0)}));
    for (const name of migrations) await loadMigration(name);
    assert.deepEqual(await defaults(),afterDefaults);
    assert.deepEqual(await policies(),after);
  });

  console.log('24Six Music profile: verified package and unchanged 24Six, owner fields, inherited rules, explicit denials, scoped revisions, collisions, limits, retries and combined migrations passed.');
}
