import test from 'node:test';
import assert from 'node:assert/strict';
import {parseProfileDefaults, validateProfileEntries} from '../src/profile-defaults.js';
import {profileApps, profileAllowList} from '../src/android-profiles.js';
import {phoneProfileConfiguration} from '../src/android-setup.js';
import {visibleAppRules, videoClosesApp, appAccessWithoutVideo} from '../src/device-video-controls.js';

const entry = (id,packages,more={}) => ({id,label:id,packages,utility_family:null,video_capable:false,allow_video:false,...more});
const catalog = () => ({schema_version:1,profiles:[
  {profile:'mp3',display_name:'MP3',revision:2,effective_revision:'mp3:2',video_blocked:true,entries:[entry('zemer',['com.jtech.zemer'],{allow_video:true}),entry('24six',['app.tfs.prod'],{video_capable:true,allow_video:true})]},
  {profile:'qin',display_name:'Qin',revision:3,effective_revision:'mp3:2/qin:3',video_blocked:false,entries:[entry('waze',['com.waze'])]}
]});
test('owner defaults are validated and Qin inherits the current owner list without widening MP3', () => {
  const source = parseProfileDefaults(catalog());
  assert.deepEqual(profileAllowList('mp3',null,'',null,source),['com.jtech.zemer','app.tfs.prod']);
  assert.deepEqual(profileApps('qin',source).flatMap(app=>app.packageNames),['com.jtech.zemer','app.tfs.prod','com.waze']);
  source.profiles[0].entries.pop();
  assert.deepEqual(profileAllowList('qin',null,'',null,source),['com.jtech.zemer','com.waze']);
  const config = phoneProfileConfiguration('mp3',new Set(),'',{intermediate_key:'fixture'},'a5d058ac-a16f-4e9d-af54-9a7204923695',null,source,['notes']);
  assert.equal(config.profile_revision,'mp3:2');
  assert.deepEqual(config.selected_utility_families,['notes']);
});
test('malformed or conflicting global defaults cannot become a preparation allowance', () => {
  for (const value of [null,{schema_version:2,profiles:[]},{schema_version:1,profiles:[]}]) assert.throws(()=>parseProfileDefaults(value));
  const duplicate = catalog(); duplicate.profiles[1].profile='mp3'; assert.throws(()=>parseProfileDefaults(duplicate));
  const stale = catalog(); delete stale.profiles[0].effective_revision; assert.throws(()=>parseProfileDefaults(stale));
  for (const entries of [[entry('bad',['com.example.*'])],[entry('a',['com.example.app']),entry('b',['com.example.app'])],[entry('a',[])],[entry('a',['com.example.app'],{label:'bad\nlabel'})]]) assert.throws(()=>validateProfileEntries(entries));
});
test('known video capability cannot be relabelled away and an exception is always an explicit field', () => {
  const [blocked] = validateProfileEntries([entry('files',['com.google.android.apps.nbu.files'])]);
  assert.equal(blocked.video_capable,true); assert.equal(blocked.allow_video,false);
  const [retained] = validateProfileEntries([entry('24six',['app.tfs.prod'],{allow_video:true})]);
  assert.equal(retained.video_capable,true); assert.equal(retained.allow_video,true);
});
test('an official utility family without canonical IDs remains selectable, and can be excluded', () => {
  const value=catalog();
  value.profiles[0].entries.push(entry('stockclock',[],{utility_family:'clock',allow_video:true}));
  const source=parseProfileDefaults(value);
  const clock=profileApps('mp3',source).find(app=>app.utilityFamily==='clock');
  assert.equal(clock.unresolved,false);
  assert.deepEqual(clock.packageNames,[]);
  const selected=profileApps('mp3',source).filter(app=>app.packageName!==clock.packageName);
  const config=phoneProfileConfiguration('mp3',new Set(),'',{intermediate_key:'fixture'},'a5d058ac-a16f-4e9d-af54-9a7204923695',selected.flatMap(app=>app.packageNames),source,selected.map(app=>app.utilityFamily).filter(Boolean));
  assert.deepEqual(config.selected_utility_families,[]);
});
test('derived compatibility denials are separate from manual exceptions and a video veto still applies', () => {
  const policy={apps:{'app.tfs.prod':false,'com.google.android.apps.nbu.files':false},app_overrides:{'app.tfs.prod':true},video_blocked:true,video_capable_packages:['app.tfs.prod'],video_exceptions:[],video_denials:[]};
  assert.deepEqual(visibleAppRules(policy),[['app.tfs.prod',true]]);
  assert.equal(videoClosesApp(policy,'app.tfs.prod'),true);
  policy.video_exceptions=['app.tfs.prod']; assert.equal(videoClosesApp(policy,'app.tfs.prod'),false);
  policy.video_blocked=false; policy.video_denials=['app.tfs.prod']; assert.equal(videoClosesApp(policy,'app.tfs.prod'),true);
  policy.video_denials=['com.jtech.zemer']; assert.equal(videoClosesApp(policy,'com.jtech.zemer'),false);
  assert.equal(appAccessWithoutVideo({...policy,app_overrides:{},profile_apps:['app.tfs.prod']},'app.tfs.prod'),true);
  assert.equal(appAccessWithoutVideo({...policy,app_overrides:{'app.tfs.prod':false},profile_apps:['app.tfs.prod']},'app.tfs.prod'),false);
  assert.equal(appAccessWithoutVideo({device_profile:'mp3',app_overrides:{},profile_apps:[],utility_families:['clock']},'com.vendor.clock'),null);
});
