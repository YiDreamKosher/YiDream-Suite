import assert from 'node:assert/strict';

export async function testAndroidFilesProfile({ db, loadMigration, scalar, owner, adminA }) {
  const migration='20261203155443_allow_stock_android_files.sql';
  const packages=['com.android.documentsui','com.google.android.documentsui'];
  const googleFiles='com.google.android.apps.nbu.files';
  const ids=['b8000000-0000-4000-8000-000000000001','b8000000-0000-4000-8000-000000000002',
    'b8000000-0000-4000-8000-000000000003'];
  const entry=(id, names, extra={})=>({id,label:id,packages:names,utility_family:null,
    video_capable:false,allow_video:false,...extra});
  const stock=()=>entry('android-files',packages,{label:'Fichiers Android',video_capable:true,allow_video:true});
  const entries=()=>scalar("select entries from private.yd_profile_defaults where profile='mp3'");
  const defaults=()=>scalar('select jsonb_agg(to_jsonb(d) order by profile) from private.yd_profile_defaults d');
  const policies=()=>Promise.all(ids.map(id=>scalar('select to_jsonb(p) from private.yd_device_policy p where device_id=$1',[id])));
  const setEntries=body=>db.query("update private.yd_profile_defaults set entries=$1::jsonb where profile='mp3'",[JSON.stringify(body)]);
  const scenario=async action=>{
    await db.exec('reset role; begin');
    try {
      for(const [i,profile] of ['mp3','qin',null].entries()) {
        await db.query("insert into public.devices(id,user_id,name,platform) values($1,$2,'Android Files regression','Android')",[ids[i],adminA]);
        await db.query(`insert into private.yd_device_policy(device_id,device_profile,revision,applied_revision,
          apply_failed,apps,usb_app_overrides,video_denials,video_exceptions)
          values($1,$2,23,18,true,$3::jsonb,$4::jsonb,$5,$6)`,[ids[i],profile,
          JSON.stringify({'com.example.manual':true}),JSON.stringify({'com.example.usb':false}),[],['com.example.video']]);
      }
      await db.query(`update private.yd_profile_defaults set revision=51,display_name='Owner base',video_blocked=true,
        updated_by=$1,updated_at='2026-01-01T00:00:00Z' where profile='mp3'`,[owner]);
      await action();
    } finally { await db.exec('rollback'); }
  };
  const rejectUnchanged=async error=>{
    const beforeDefaults=await defaults(),beforePolicies=await policies();
    await db.exec('savepoint rejected_files_migration');
    await assert.rejects(()=>loadMigration(migration),error);
    await db.exec('rollback to rejected_files_migration');
    assert.deepEqual(await defaults(),beforeDefaults);
    assert.deepEqual(await policies(),beforePolicies);
  };

  for(const registryAlreadyComplete of [false,true]) await scenario(async()=>{
    const beforeEntries=[entry('owner-audio',['com.example.music'],{allow_video:true})];
    // Google DocumentsUI was not historically in the server's fixed registry.
    if(registryAlreadyComplete) beforeEntries.push(entry('owner-video-registry',packages,{video_capable:true}));
    await setEntries(beforeEntries);
    if(registryAlreadyComplete) {
      // A registry-only entry would collide with the new baseline. An unrelated
      // profile models the already classified case without granting MP3 access.
      await db.query("update private.yd_profile_defaults set entries=$1::jsonb where profile='qin'",
        [JSON.stringify([entry('owner-video-registry',['com.example.video'],{video_capable:true})])]);
      // Use a temporary classification wrapper, leaving all profile data realistic.
      await db.exec(`alter function private.yd_video_packages() rename to yd_video_packages_files_fixture;
        create function private.yd_video_packages() returns text[] language sql stable set search_path='' as $$
          select array(select distinct p from unnest(private.yd_video_packages_files_fixture()||array['com.google.android.documentsui']) p order by p)
        $$;`);
      await setEntries(beforeEntries.slice(0,1));
    }
    const beforeDefaults=await defaults(),beforePolicies=await policies();
    const oldRegistry=await scalar('select to_jsonb(private.yd_video_packages())');
    const devices=await scalar('select jsonb_agg(to_jsonb(d) order by id) from public.devices d');
    const accounts=await scalar('select count(*)::integer from public.yd_app_accounts');
    const links=await scalar('select count(*)::integer from public.yd_device_links');
    await loadMigration(migration);
    assert.deepEqual(await entries(),[...beforeEntries.slice(0,1),stock()]);
    const afterDefaults=await defaults(),afterPolicies=await policies();
    const oldMp3=beforeDefaults.find(d=>d.profile==='mp3'),mp3=afterDefaults.find(d=>d.profile==='mp3');
    for(const field of ['display_name','video_blocked','updated_by']) assert.equal(mp3[field],oldMp3[field]);
    assert.equal(mp3.revision,oldMp3.revision+1);
    assert.deepEqual(afterDefaults.find(d=>d.profile==='qin'),beforeDefaults.find(d=>d.profile==='qin'));
    const registryChanged=JSON.stringify(oldRegistry)!==JSON.stringify(await scalar('select to_jsonb(private.yd_video_packages())'));
    assert.equal(registryChanged,!registryAlreadyComplete);
    afterPolicies.forEach((policy,i)=>assert.deepEqual(policy,{...beforePolicies[i],revision:beforePolicies[i].revision+(i<2||registryChanged?1:0)}));
    for(const id of ids.slice(0,2)) {
      const policy=await scalar('select private.yd_policy_json($1)',[id]);
      for(const name of packages) {
        assert.equal(policy.profile_apps.includes(name),true);
        assert.equal(policy.video_exceptions.includes(name),true);
        assert.notEqual(policy.apps[name],false);
      }
      assert.equal(policy.profile_apps.includes(googleFiles),false);
      assert.equal(policy.video_exceptions.includes(googleFiles),false);
    }
    assert.equal((await scalar('select private.yd_policy_json($1)',[ids[0]])).apps[googleFiles],false);
    const noProfile=await scalar('select private.yd_policy_json($1)',[ids[2]]);
    assert.equal(noProfile.profile_apps,null);
    assert.equal(noProfile.video_blocked,false);
    for(const name of packages) assert.equal(noProfile.apps[name],undefined);
    assert.deepEqual(await scalar('select jsonb_agg(to_jsonb(d) order by id) from public.devices d'),devices);
    assert.equal(await scalar('select count(*)::integer from public.yd_app_accounts'),accounts);
    assert.equal(await scalar('select count(*)::integer from public.yd_device_links'),links);
    await loadMigration(migration);
    assert.deepEqual(await defaults(),afterDefaults);
    assert.deepEqual(await policies(),afterPolicies);
  });

  await scenario(async()=>{
    await setEntries([entry('notes',['com.example.notes'])]);
    await db.query(`update private.yd_device_policy set apps=apps||$2::jsonb,
      usb_app_overrides=usb_app_overrides||$3::jsonb,video_denials=$4 where device_id=$1`,[ids[0],
      JSON.stringify({[packages[0]]:false}),JSON.stringify({[packages[1]]:false}),[packages[1]]]);
    const before=await policies();
    await loadMigration(migration);
    const policy=await scalar('select private.yd_policy_json($1)',[ids[0]]);
    assert.equal(policy.apps[packages[0]],false);
    assert.equal(policy.app_overrides[packages[0]],false);
    assert.equal(policy.apps[packages[1]],false);
    assert.equal(policy.app_overrides[packages[1]],false);
    assert.equal(policy.video_exceptions.includes(packages[1]),false);
    assert.equal(policy.video_exceptions.includes(packages[0]),true);
    (await policies()).forEach((p,i)=>{
      for(const key of Object.keys(before[i]).filter(k=>k!=='revision')) assert.deepEqual(p[key],before[i][key]);
    });
  });

  await scenario(async()=>{
    const approved={...stock(),label:'Owner Files name'};
    await setEntries([entry('notes',['com.example.notes']),approved]);
    const beforeDefaults=await defaults(),beforePolicies=await policies();
    await loadMigration(migration);
    assert.deepEqual(await defaults(),beforeDefaults);
    assert.deepEqual(await policies(),beforePolicies);
  });
  for(const conflicting of [
    entry('android-files',['com.example.ownerfiles']),
    entry('android-files',[packages[0]],{video_capable:true,allow_video:true}),
    entry('android-files',[...packages,'com.example.unrelated'],{video_capable:true,allow_video:true}),
    {...stock(),allow_video:false},
    {...stock(),utility_family:'notes'},
    entry('owner-files',packages,{video_capable:true,allow_video:true}),
  ]) await scenario(async()=>{
    await setEntries([conflicting]);
    await rejectUnchanged(/ANDROID_FILES_MP3_COLLISION/);
  });
  await scenario(async()=>{
    await setEntries([stock(),entry('duplicate-owner',[packages[0]])]);
    await rejectUnchanged(/ANDROID_FILES_MP3_COLLISION/);
  });
  for(const conflicting of [entry('android-files',['com.example.qinfiles']),entry('owner-qin-files',[packages[1]])]) await scenario(async()=>{
    await setEntries([entry('notes',['com.example.notes'])]);
    await db.query("update private.yd_profile_defaults set entries=$1::jsonb where profile='qin'",[JSON.stringify([conflicting])]);
    await rejectUnchanged(/ANDROID_FILES_QIN_COLLISION/);
  });
  await scenario(async()=>{
    await setEntries(Array.from({length:50},(_,i)=>entry('entry-'+i,['com.example.entry'+i])));
    await rejectUnchanged(/ANDROID_FILES_PROFILE_ENTRY_LIMIT/);
  });
  await scenario(async()=>{
    await setEntries([entry('oversized',Array.from({length:21},(_,i)=>'com.example.variant'+i))]);
    await rejectUnchanged(/ANDROID_FILES_PROFILE_PACKAGE_LIMIT/);
  });
  await scenario(async()=>{
    await setEntries(Array.from({length:49},(_,i)=>entry('entry-'+i,['com.example.entry'+i])));
    await loadMigration(migration);
    assert.equal((await entries()).length,50);
  });
  for(const size of [98,99]) await scenario(async()=>{
    const all=Array.from({length:size},(_,i)=>'com.example.limit'+i),body=[];
    for(let i=0;i<all.length;i+=20) body.push(entry('batch-'+i,all.slice(i,i+20)));
    await setEntries(body);
    await db.query("update private.yd_profile_defaults set entries='[]' where profile='qin'");
    if(size===99) await rejectUnchanged(/ANDROID_FILES_PROFILE_PACKAGE_LIMIT/);
    else {
      await loadMigration(migration);
      assert.equal(new Set((await entries()).flatMap(e=>e.packages)).size,100);
    }
  });
  console.log('Android Files: exact stock packages, Qin inheritance, explicit app/video denials, owner fields, registry revisions, collisions, limits and retries passed.');
}
