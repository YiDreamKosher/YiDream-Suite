-- Versioned global defaults are owned by YiDream. Per-device exceptions remain scoped.
-- Historical USB default positive rules can be recognized only through the saved
-- managed-package list; false rules and custom positive rules are never removed.
begin;
create table if not exists private.yd_profile_defaults (
 profile text primary key check (profile in ('mp3','qin')),
 display_name text not null check (length(display_name) between 1 and 80),
 entries jsonb not null check (jsonb_typeof(entries)='array' and jsonb_array_length(entries)<=50),
 video_blocked boolean not null,
 revision bigint not null default 1 check (revision>0 and revision<=9007199254740991),
 updated_at timestamptz not null default now(),
 updated_by uuid references auth.users(id) on delete set null
);
alter table private.yd_profile_defaults enable row level security;
revoke all on private.yd_profile_defaults from public,anon,authenticated;
alter table private.yd_device_policy
 add column if not exists usb_default_packages text[] not null default '{}' check(cardinality(usb_default_packages)<=100),
 add column if not exists profile_sources_version integer not null default 0,
 add column if not exists usb_disabled_families text[] not null default '{}' check(cardinality(usb_disabled_families)<=5),
 add column if not exists usb_app_overrides jsonb not null default '{}' check(jsonb_typeof(usb_app_overrides)='object'),
 add column if not exists video_denials text[] not null default '{}' check(cardinality(video_denials)<=100),
 add column if not exists video_exceptions text[] not null default '{}' check(cardinality(video_exceptions)<=100);
insert into private.yd_profile_defaults(profile,display_name,entries,video_blocked) values ('mp3','MP3',$seed$[{"id": "calculator", "label": "Calculatrice", "packages": ["com.android.calculator2", "com.google.android.calculator"], "utility_family": "calculator", "video_capable": false, "allow_video": true}, {"id": "clock", "label": "Horloge", "packages": ["com.android.deskclock", "com.google.android.deskclock"], "utility_family": "clock", "video_capable": false, "allow_video": true}, {"id": "calendar", "label": "Calendrier", "packages": ["com.android.calendar", "com.google.android.calendar"], "utility_family": "calendar", "video_capable": false, "allow_video": true}, {"id": "recorder", "label": "Magnétophone", "packages": ["com.android.soundrecorder", "com.google.android.apps.recorder"], "utility_family": "recorder", "video_capable": false, "allow_video": true}, {"id": "zemer", "label": "Zemer", "packages": ["com.jtech.zemer"], "utility_family": null, "video_capable": false, "allow_video": true}, {"id": "tfilon", "label": "Tfilon", "packages": ["tfilon.tfilon"], "utility_family": null, "video_capable": false, "allow_video": true}, {"id": "calj", "label": "CalJ", "packages": ["net.calj.android"], "utility_family": null, "video_capable": false, "allow_video": true}, {"id": "pulsar", "label": "Pulsar", "packages": ["com.rhmsoft.pulsar"], "utility_family": null, "video_capable": false, "allow_video": true}, {"id": "pixel-player", "label": "Pixel Player", "packages": ["com.pixel.offlineplayer"], "utility_family": null, "video_capable": false, "allow_video": true}, {"id": "zing", "label": "Zing", "packages": ["fm.jewishmusic.application"], "utility_family": null, "video_capable": false, "allow_video": true}, {"id": "notes", "label": "Notes", "packages": ["com.android.notes", "com.android.notepad", "com.google.android.keep"], "utility_family": "notes", "video_capable": false, "allow_video": true}, {"id": "24six", "label": "24Six", "packages": ["app.tfs.prod"], "utility_family": null, "video_capable": true, "allow_video": true}]$seed$::jsonb,true) on conflict(profile) do nothing;
insert into private.yd_profile_defaults(profile,display_name,entries,video_blocked) values ('qin','Qin',$seed$[{"id": "waze", "label": "Waze", "packages": ["com.waze"], "utility_family": null, "video_capable": false, "allow_video": false}, {"id": "kosher-scan", "label": "Kosher Scan", "packages": ["app.kosherscan.kosher_scan"], "utility_family": null, "video_capable": false, "allow_video": false}]$seed$::jsonb,false) on conflict(profile) do nothing;

create or replace function private.yd_profile_package_valid(package_name text) returns boolean
language sql immutable set search_path='' as $$
 select package_name is not null and length(package_name) between 3 and 200
 and package_name ~ '^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$';
$$;
create or replace function private.yd_profile_protected_packages() returns text[]
language sql immutable set search_path='' as $$
 select array['com.yidream.mdm','com.android.settings','com.android.systemui',
 'com.android.permissioncontroller','com.google.android.permissioncontroller',
 'com.android.packageinstaller','com.google.android.packageinstaller','com.android.shell',
 'com.android.phone','com.android.server.telecom','com.android.providers.settings',
 'com.android.providers.telephony','com.android.webview','com.google.android.webview',
 'com.android.chrome','com.android.vending','com.amazon.venezia','com.sec.android.app.samsungapps',
 'com.huawei.appmarket','com.xiaomi.market','com.oppo.market','com.heytap.market',
 'com.bbk.appstore','com.vivo.appstore','org.fdroid.fdroid','com.aurora.store'];
$$;
create or replace function private.yd_profile_entries(profile_name text) returns jsonb
language sql stable set search_path='' as $$
 select coalesce((select entries from private.yd_profile_defaults where profile='mp3'), '[]'::jsonb)
 || case when profile_name='qin' then coalesce((select entries from private.yd_profile_defaults where profile='qin'),'[]'::jsonb) else '[]'::jsonb end
 where profile_name in ('mp3','qin');
$$;
create or replace function private.yd_profile_packages(profile_name text) returns text[]
language sql stable set search_path='' as $$
 select coalesce(array_agg(distinct p order by p),'{}'::text[])
 from jsonb_array_elements(coalesce(private.yd_profile_entries(profile_name),'[]'::jsonb)) e
 cross join lateral jsonb_array_elements_text(e->'packages') p;
$$;
create or replace function private.yd_profile_utilities(profile_name text) returns text[]
language sql stable set search_path='' as $$
 select coalesce(array_agg(distinct e->>'utility_family' order by e->>'utility_family'),'{}'::text[])
 from jsonb_array_elements(coalesce(private.yd_profile_entries(profile_name),'[]'::jsonb)) e
 where e->>'utility_family' is not null;
$$;
create or replace function private.yd_profile_revision(profile_name text) returns text
language sql stable set search_path='' as $$
 select 'mp3:'||(select revision::text from private.yd_profile_defaults where profile='mp3')
 ||case when profile_name='qin' then '/qin:'||(select revision::text from private.yd_profile_defaults where profile='qin') else '' end
 where profile_name in ('mp3','qin');
$$;
create or replace function private.yd_profile_video_blocked(profile_name text) returns boolean
language sql stable set search_path='' as $$
 select coalesce((select video_blocked from private.yd_profile_defaults where profile=profile_name), false);
$$;
create or replace function private.yd_video_packages() returns text[]
language sql stable set search_path='' as $$
 select array(select distinct p from (
 select jsonb_array_elements_text(e->'packages') p
 from private.yd_profile_defaults d cross join lateral jsonb_array_elements(d.entries) e where (e->>'video_capable')::boolean
 union all select unnest(array['app.tfs.prod','com.google.android.apps.nbu.files','com.android.documentsui',
 'com.android.gallery3d','com.google.android.apps.photos','com.google.android.youtube',
 'com.google.android.youtube.tv','com.android.chrome','org.videolan.vlc','com.mxtech.videoplayer.ad',
 'com.mxtech.videoplayer.pro','com.android.camera','com.android.camera2','com.google.android.GoogleCamera'])
 ) video order by p);
$$;
-- Old stock defaults are used for compatibility denials on APKs that predate
-- dynamic profiles. New positive baseline entries are delivered separately.
create or replace function private.yd_legacy_profile_packages(profile_name text) returns text[]
language sql immutable set search_path='' as $$
 select array['com.android.calculator2','com.google.android.calculator','com.android.deskclock',
 'com.google.android.deskclock','com.android.calendar','com.google.android.calendar',
 'com.android.soundrecorder','com.google.android.apps.recorder','com.android.notes',
 'com.android.notepad','com.google.android.keep','com.jtech.zemer','tfilon.tfilon',
 'net.calj.android','com.rhmsoft.pulsar','fm.jewishmusic.application'] ||
 case when profile_name='qin' then array['com.waze','app.kosherscan.kosher_scan'] else '{}'::text[] end;
$$;
create or replace function private.yd_legacy_utility_family(package_name text) returns text
language sql immutable set search_path='' as $$
 select case
 when package_name=any(array['com.android.calculator2','com.google.android.calculator']) then 'calculator'
 when package_name=any(array['com.android.deskclock','com.google.android.deskclock']) then 'clock'
 when package_name=any(array['com.android.calendar','com.google.android.calendar']) then 'calendar'
 when package_name=any(array['com.android.soundrecorder','com.google.android.apps.recorder']) then 'recorder'
 when package_name=any(array['com.android.notes','com.android.notepad','com.google.android.keep']) then 'notes'
 else null end;
$$;
update private.yd_device_policy p set usb_default_packages=private.yd_legacy_profile_packages('qin')
 where p.profile_sources_version=0 and cardinality(p.usb_managed_packages)>0;
-- Remove recognized generated positive defaults once. Explicit denials and
-- non-baseline custom rules survive. No scoped request grant is deleted here.
update private.yd_device_policy p set apps=(
 select coalesce(jsonb_object_agg(e.key,e.value),'{}'::jsonb) from jsonb_each(p.apps) e
 where not(e.value='true'::jsonb and e.key=any(p.usb_managed_packages)
 and e.key=any(private.yd_legacy_profile_packages(p.device_profile)))
), profile_sources_version=1,revision=p.revision+1,apply_failed=false
where p.profile_sources_version=0 and p.device_profile in ('mp3','qin') and exists (
 select 1 from jsonb_each(p.apps) e where e.value='true'::jsonb
 and e.key=any(p.usb_managed_packages) and e.key=any(private.yd_legacy_profile_packages(p.device_profile))
);

update private.yd_device_policy set profile_sources_version=1 where profile_sources_version=0;

create or replace function private.yd_profile_video_exceptions(profile_name text) returns text[]
language sql stable set search_path='' as $$
 select coalesce(array_agg(distinct p order by p),'{}'::text[]) from
 jsonb_array_elements(coalesce(private.yd_profile_entries(profile_name),'[]'::jsonb)) e
 cross join lateral jsonb_array_elements_text(e->'packages') p where (e->>'allow_video')::boolean;
$$;
create or replace function private.yd_effective_video_exceptions(target_device uuid) returns text[]
language sql stable set search_path='' as $$
 select array(select distinct name from unnest(private.yd_profile_video_exceptions(p.device_profile)||p.video_exceptions) name
 where not(name=any(p.video_denials)) order by name) from private.yd_device_policy p where p.device_id=target_device;
$$;
create or replace function private.yd_effective_app_rules(target_device uuid) returns jsonb
language plpgsql stable set search_path='' as $$
declare p private.yd_device_policy; rules jsonb; name text; defaults text[];
begin
 select * into p from private.yd_device_policy where device_id=target_device;
 rules:=coalesce(p.usb_app_overrides,'{}'::jsonb)||coalesce(p.apps,'{}'::jsonb)||private.yd_scoped_rules(target_device,'app');
 if p.device_profile in ('mp3','qin') then
  defaults:=private.yd_profile_packages(p.device_profile);
  foreach name in array private.yd_legacy_profile_packages(p.device_profile) loop
   if not(name=any(defaults)) and not(rules ? name)
   and not(coalesce(private.yd_legacy_utility_family(name)=any(private.yd_profile_utilities(p.device_profile)),false)) then rules:=jsonb_set(rules,array[name],'false'::jsonb); end if;
  end loop;
 end if;
 if private.yd_profile_video_blocked(p.device_profile) then
  foreach name in array private.yd_video_packages() loop
   if not(name=any(coalesce(private.yd_effective_video_exceptions(target_device),'{}'::text[]))) then rules:=jsonb_set(rules,array[name],'false'::jsonb); end if;
  end loop;
 end if;
 foreach name in array coalesce(p.video_denials,'{}'::text[]) loop
  if name=any(private.yd_video_packages()) then rules:=jsonb_set(rules,array[name],'false'::jsonb);end if;
 end loop;
 return rules;
end;
$$;
create or replace function private.yd_policy_json(target_device uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object(
 'revision',coalesce(p.revision,0),'apps',private.yd_effective_app_rules(target_device),
 'app_overrides',coalesce(p.usb_app_overrides,'{}'::jsonb)||coalesce(p.apps,'{}'::jsonb)||private.yd_scoped_rules(target_device,'app'),
 'sites',case when not private.yd_web_enabled(target_device) then '{}'::jsonb else coalesce(p.sites,'{}'::jsonb)||private.yd_scoped_rules(target_device,'site') end,
 'applied_revision',coalesce(p.applied_revision,0),'last_sync_at',p.last_sync_at,'apply_failed',coalesce(p.apply_failed,false),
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

create or replace function public.yd_profile_defaults() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform private.yd_require_live_admin();
 return jsonb_build_object('schema_version',1,'video_capable_packages',to_jsonb(private.yd_video_packages()),'profiles',(select jsonb_agg(
  jsonb_build_object('profile',profile,'display_name',display_name,'entries',entries,
  'video_blocked',video_blocked,'revision',revision,'effective_revision',private.yd_profile_revision(profile)) order by profile)
  from private.yd_profile_defaults));
end;
$$;
create or replace function public.yd_owner_save_profile_defaults(
 profile text,entries jsonb,block_videos boolean,display_name text,expected_revision bigint default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.yd_require_live_admin(); chosen text:=profile; body jsonb:=entries;
 label text:=trim(display_name); item jsonb; name text; used text[]:='{}'; ids text[]:='{}'; current_revision bigint;
 previous_video_packages text[]; video_registry_changed boolean;
begin
 if not public.is_platform_owner() then raise exception 'OWNER_REQUIRED'; end if;
 perform pg_advisory_xact_lock(673219843);
 select d.revision into current_revision from private.yd_profile_defaults d where d.profile=chosen for update;
 if not found then raise exception 'PROFILE_INVALID'; end if;
 if expected_revision is null or expected_revision<>current_revision then raise exception 'PROFILE_DEFAULTS_CHANGED'; end if;
 previous_video_packages:=private.yd_video_packages();
 if block_videos is null or label is null or length(label) not between 1 and 80 or label ~ '[[:cntrl:]]'
 or body is null or jsonb_typeof(body)<>'array' or jsonb_array_length(body)>50 then raise exception 'PROFILE_DEFAULTS_INVALID'; end if;
 for item in select * from jsonb_array_elements(body) loop
  if jsonb_typeof(item)<>'object' or not(item ?& array['id','label','packages','utility_family','video_capable','allow_video']) or (item->>'id') is null or item->>'id' !~ '^[a-z0-9][a-z0-9_-]{0,39}$'
  or (item->>'id')=any(ids) or jsonb_typeof(item->'label')<>'string' or length(trim(item->>'label')) not between 1 and 80
  or item->>'label' ~ '[[:cntrl:]]' or jsonb_typeof(item->'packages')<>'array'
  or jsonb_array_length(item->'packages')>100 or jsonb_typeof(item->'video_capable')<>'boolean'
  or jsonb_typeof(item->'allow_video') is distinct from 'boolean'
  or not(item ? 'utility_family') or (item->>'utility_family' is not null and item->>'utility_family' not in ('calculator','clock','calendar','recorder','notes'))
  or exists(select 1 from jsonb_object_keys(item) k where k not in ('id','label','packages','utility_family','video_capable','allow_video')) then raise exception 'PROFILE_DEFAULTS_INVALID'; end if;
  ids:=array_append(ids,item->>'id');
  for name in select jsonb_array_elements_text(item->'packages') loop
   if not private.yd_profile_package_valid(name) or name=any(used) or name=any(private.yd_profile_protected_packages()) then raise exception 'PROFILE_DEFAULTS_INVALID'; end if;
   used:=array_append(used,name);
  end loop;
 end loop;
 if cardinality(used)>100 then raise exception 'PROFILE_DEFAULTS_INVALID'; end if;
 -- Qin inherits MP3, and USB preparation manages the union for either profile.
 -- Reject an unmanageable combined catalogue before changing any revisions.
 if (select count(distinct combined.package_name) from (
  select unnest(used) as package_name
  union all
  select jsonb_array_elements_text(e->'packages') as package_name
  from private.yd_profile_defaults d cross join lateral jsonb_array_elements(d.entries) e
  where d.profile<>chosen
 ) combined)>100 then raise exception 'PROFILE_DEFAULTS_INVALID'; end if;
 update private.yd_profile_defaults d set entries=body,video_blocked=block_videos,
 display_name=label,revision=d.revision+1,updated_at=now(),updated_by=actor
 where d.profile=chosen and (d.entries is distinct from body or d.video_blocked is distinct from block_videos or d.display_name is distinct from label);
 if found then
  -- Video capability is shared by every policy, including per-device denials
  -- on an otherwise unclassified device. A changed registry must synchronize
  -- everywhere; a Qin-only allowance/display edit still affects only Qin.
  video_registry_changed:=previous_video_packages is distinct from private.yd_video_packages();
  update private.yd_device_policy p set revision=p.revision+1,apply_failed=false
  where video_registry_changed or p.device_profile=chosen or (chosen='mp3' and p.device_profile='qin');
 end if;
 return public.yd_profile_defaults();
end;
$$;
create or replace function public.yd_set_device_video_exception(target_device uuid,package_name text,allow_video boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare device public.devices; name text:=trim(package_name); positive text[]; negative text[]; next_positive text[];next_negative text[];
begin
 perform pg_advisory_xact_lock(673219843);device:=private.yd_lock_admin_device(target_device);
 if device.configuration_status<>'configured' then raise exception 'CONFIGURED_DEVICE_REQUIRED';end if;
 if allow_video is null or not private.yd_profile_package_valid(name) or name=any(private.yd_profile_protected_packages()) then raise exception 'VIDEO_EXCEPTION_INVALID';end if;
 insert into private.yd_device_policy(device_id) values(device.id) on conflict do nothing;
 select video_exceptions,video_denials into positive,negative from private.yd_device_policy where device_id=device.id for update;
 next_positive:=array(select distinct p from unnest(positive||case when allow_video then array[name] else '{}'::text[] end) p where allow_video or p<>name order by p);
 next_negative:=array(select distinct p from unnest(negative||case when not allow_video then array[name] else '{}'::text[] end) p where not allow_video or p<>name order by p);
 if cardinality(next_positive)>100 or cardinality(next_negative)>100 then raise exception 'VIDEO_EXCEPTION_LIMIT';end if;
 update private.yd_device_policy p set video_exceptions=next_positive,video_denials=next_negative,revision=p.revision+1,apply_failed=false
 where p.device_id=device.id and (p.video_exceptions is distinct from next_positive or p.video_denials is distinct from next_negative);
 return private.yd_policy_json_v2(device.id);
end;
$$;
create or replace function public.yd_clear_device_video_exception(target_device uuid,package_name text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare device public.devices; name text:=trim(package_name);
begin
 perform pg_advisory_xact_lock(673219843);device:=private.yd_lock_admin_device(target_device);
 if device.configuration_status<>'configured' then raise exception 'CONFIGURED_DEVICE_REQUIRED';end if;
 if not private.yd_profile_package_valid(name) or name=any(private.yd_profile_protected_packages()) then raise exception 'VIDEO_EXCEPTION_INVALID';end if;
 update private.yd_device_policy p set video_exceptions=array_remove(p.video_exceptions,name),video_denials=array_remove(p.video_denials,name),revision=p.revision+1,apply_failed=false
 where p.device_id=device.id and (name=any(p.video_exceptions) or name=any(p.video_denials));
 return private.yd_policy_json_v2(device.id);
end;
$$;
create or replace function public.yd_clear_device_app_rule(target_device uuid,package_name text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare device public.devices; name text:=trim(package_name); removed boolean;
begin
 perform pg_advisory_xact_lock(673219843);device:=private.yd_lock_admin_device(target_device);
 if device.configuration_status<>'configured' then raise exception 'CONFIGURED_DEVICE_REQUIRED'; end if;
 if not private.yd_profile_package_valid(name) or name=any(private.yd_profile_protected_packages()) then raise exception 'INVALID_DEVICE_RULE'; end if;
 delete from private.yd_scoped_request_grants where device_id=device.id and request_kind='app' and target=name;
 removed:=found;
 update private.yd_device_policy p set apps=p.apps-name,usb_app_overrides=p.usb_app_overrides-name,revision=p.revision+1,apply_failed=false
 where p.device_id=device.id and (p.apps ? name or p.usb_app_overrides ? name or removed);
 return private.yd_policy_json_v2(device.id);
end;
$$;

-- Manual rules replace a USB exception for that package and retain their
-- original scope, validation, request-revocation and administrator checks.
create or replace function private.yd_save_device_rule(target_device uuid,rule_kind text,rule_target text,allowed boolean)
returns void language plpgsql set search_path='' as $$
declare target text:=trim(rule_target); rules jsonb; maximum integer; usb jsonb;
begin
 if allowed is null then raise exception 'INVALID_DEVICE_RULE'; end if;
 if rule_kind='site' then target:=private.yd_dns_host(target);maximum:=200;
 elsif rule_kind='app' then maximum:=100;
  if not private.yd_profile_package_valid(target) or target in('com.yidream.mdm','com.android.settings','com.android.systemui') then raise exception 'INVALID_DEVICE_RULE';end if;
 else raise exception 'INVALID_DEVICE_RULE'; end if;
 if target is null then raise exception 'INVALID_DEVICE_RULE';end if;
 insert into private.yd_device_policy(device_id) values(target_device) on conflict do nothing;
 select case when rule_kind='app' then p.apps else p.sites end,p.usb_app_overrides into rules,usb
 from private.yd_device_policy p where p.device_id=target_device for update;
 if rules->target=to_jsonb(allowed) and (rule_kind<>'app' or not(usb ? target)) then return;end if;
 if not(rules ? target) and (select count(*) from jsonb_object_keys(rules))>=maximum then raise exception 'DEVICE_RULE_LIMIT';end if;
 rules:=jsonb_set(rules,array[target],to_jsonb(allowed));
 update private.yd_device_policy p set apps=case when rule_kind='app' then rules else p.apps end,
 usb_app_overrides=case when rule_kind='app' then p.usb_app_overrides-target else p.usb_app_overrides end,
 sites=case when rule_kind='site' then rules else p.sites end,revision=p.revision+1,apply_failed=false where p.device_id=target_device;
end;
$$;
create or replace function private.yd_check_effective_rule_limits() returns trigger
language plpgsql set search_path='' as $$
begin
 if (select count(*) from jsonb_object_keys(new.usb_app_overrides||new.apps||private.yd_scoped_rules(new.device_id,'app')))>100
 or (select count(*) from jsonb_object_keys(new.sites||private.yd_scoped_rules(new.device_id,'site')))>200 then raise exception 'SCOPED_RULE_LIMIT';end if;
 return new;
end;
$$;
create or replace trigger yd_check_effective_rule_limits before update of apps,sites,usb_app_overrides
 on private.yd_device_policy for each row execute function private.yd_check_effective_rule_limits();

create or replace function private.yd_prepare_usb_profile(
 target_device uuid,profile text,allowed_packages text[],managed_packages text[],
 profile_revision text,selected_utility_families text[],require_revision boolean
) returns jsonb language plpgsql set search_path='' as $$
declare device public.devices; current_policy private.yd_device_policy; chosen text:=profile;
 selected text[]:=allowed_packages; managed text[]:=managed_packages; name text; baseline text[]; affected text[];
 apps jsonb; overrides jsonb; expected text; profile_changed boolean; next_web boolean; next_sites boolean;
 families text[]; disabled text[]; item jsonb; relevant text[]; removed boolean;
begin
 perform private.yd_require_live_admin();perform pg_advisory_xact_lock(673219843);
 device:=private.yd_lock_admin_device(target_device);
 if device.configuration_status not in('needs_configuration','configured') then raise exception 'DEVICE_NOT_AVAILABLE';end if;
 perform 1 from private.yd_usb_registrations where device_id=device.id for share;
 if not found then raise exception 'USB_REGISTRATION_REQUIRED';end if;
 if chosen is null or chosen not in('mp3','qin') then raise exception 'USB_PROFILE_INVALID_TYPE';end if;
 expected:=private.yd_profile_revision(chosen);
 if require_revision and (profile_revision is null or profile_revision<>expected) then raise exception 'PROFILE_DEFAULTS_CHANGED';end if;
 baseline:=array(select distinct p from unnest(private.yd_profile_packages('qin')) p order by p);
 if selected is null or managed is null or cardinality(selected)>100 or cardinality(managed)>100
 or coalesce(array_ndims(selected),1)<>1 or coalesce(array_ndims(managed),1)<>1 then raise exception 'USB_PROFILE_INVALID_PACKAGES';end if;
 if array_position(selected,null) is not null or array_position(managed,null) is not null
 or cardinality(selected)<>(select count(distinct p) from unnest(selected) p)
 or cardinality(managed)<>(select count(distinct p) from unnest(managed) p)
 or not(selected <@ managed) or (require_revision and not(baseline <@ managed))
 or exists(select 1 from unnest(managed) p where not private.yd_profile_package_valid(p)) then raise exception 'USB_PROFILE_INVALID_PACKAGES';end if;
 if managed && private.yd_profile_protected_packages() then raise exception 'USB_PROFILE_APP_PROTECTED';end if;
 if selected_utility_families is not null and (cardinality(selected_utility_families)>5
 or array_position(selected_utility_families,null) is not null
 or coalesce(array_ndims(selected_utility_families),1)<>1
 or not(selected_utility_families <@ private.yd_profile_utilities(chosen))
 or cardinality(selected_utility_families)<>(select count(distinct f) from unnest(selected_utility_families) f)) then raise exception 'USB_PROFILE_INVALID_PACKAGES';end if;
 insert into private.yd_device_policy(device_id) values(device.id) on conflict do nothing;
 select * into current_policy from private.yd_device_policy where device_id=device.id for update;
 if exists(select 1 from unnest(selected) p where current_policy.apps->p='false'::jsonb) then raise exception 'USB_PROFILE_APP_DENIED';end if;
 families:=selected_utility_families;
 if families is null then
  families:='{}';
  for item in select * from jsonb_array_elements(private.yd_profile_entries(chosen)) loop
   if item->>'utility_family' is not null and exists(select 1 from jsonb_array_elements_text(item->'packages') p where p=any(selected)) then
    families:=array_append(families,item->>'utility_family');
   end if;
  end loop;
 end if;
 disabled:=array(select f from unnest(private.yd_profile_utilities(chosen)) f where not(f=any(families)) order by f);
 affected:=array(select distinct p from unnest(managed||current_policy.usb_managed_packages) p order by p);
 overrides:=current_policy.usb_app_overrides;
 foreach name in array affected loop
  if name=any(selected) then
   if name=any(private.yd_profile_packages(chosen)) then overrides:=overrides-name;
   else overrides:=jsonb_set(overrides,array[name],'true'::jsonb);end if;
  elsif name=any(managed) then overrides:=jsonb_set(overrides,array[name],'false'::jsonb);
  elsif name=any(current_policy.usb_default_packages) then overrides:=overrides-name;
  elsif name=any(current_policy.usb_managed_packages) then overrides:=jsonb_set(overrides,array[name],'false'::jsonb);end if;
 end loop;
 -- Legacy callers do not know newly added global defaults. Omitted packages
 -- outside their supplied inventory inherit instead of becoming frozen denies.
 delete from private.yd_scoped_request_grants g where g.device_id=device.id and g.request_kind='app'
 and g.target=any(affected) and not(g.target=any(selected));removed:=found;
 if (select count(*) from jsonb_object_keys(overrides||current_policy.apps||private.yd_scoped_rules(device.id,'app')))>100 then raise exception 'DEVICE_RULE_LIMIT';end if;
 profile_changed:=current_policy.device_profile is distinct from chosen;
 next_web:=case when profile_changed then chosen<>'mp3' else coalesce(current_policy.web_enabled,chosen<>'mp3') end;
 next_sites:=next_web and current_policy.site_requests_enabled;
 managed:=array(select p from unnest(managed) p order by p);
 update private.yd_device_policy p set device_profile=chosen,usb_app_overrides=overrides,usb_managed_packages=managed,
 usb_disabled_families=disabled,usb_default_packages=baseline,profile_sources_version=1,
 web_enabled=case when profile_changed then null else p.web_enabled end,
 app_store_enabled=case when profile_changed then null else p.app_store_enabled end,
 site_requests_enabled=next_sites,revision=p.revision+1,apply_failed=false
 where p.device_id=device.id and (profile_changed or p.usb_app_overrides is distinct from overrides
 or p.usb_managed_packages is distinct from managed or p.usb_disabled_families is distinct from disabled or p.usb_default_packages is distinct from baseline
 or p.site_requests_enabled is distinct from next_sites or removed);
 return private.yd_policy_json_v2(device.id);
end;
$$;
create or replace function public.yd_admin_set_usb_app_profile_v2(
 target_device uuid,profile text,allowed_packages text[],managed_packages text[],profile_revision text,
 selected_utility_families text[] default null
) returns jsonb language plpgsql security definer set search_path='' as $$
begin return private.yd_prepare_usb_profile(target_device,profile,allowed_packages,managed_packages,profile_revision,selected_utility_families,true);end;
$$;
create or replace function public.yd_admin_set_usb_app_profile(target_device uuid,profile text,allowed_packages text[],managed_packages text[])
returns jsonb language plpgsql security definer set search_path='' as $$
begin return private.yd_prepare_usb_profile(target_device,profile,allowed_packages,managed_packages,null,null,false);end;
$$;

revoke all on function private.yd_profile_package_valid(text),private.yd_profile_protected_packages(),
 private.yd_profile_entries(text),private.yd_profile_packages(text),private.yd_profile_utilities(text),
 private.yd_profile_revision(text),private.yd_profile_video_blocked(text),private.yd_video_packages(),
 private.yd_legacy_profile_packages(text),private.yd_legacy_utility_family(text),private.yd_profile_video_exceptions(text),private.yd_effective_video_exceptions(uuid),private.yd_effective_app_rules(uuid),
 private.yd_prepare_usb_profile(uuid,text,text[],text[],text,text[],boolean) from public,anon,authenticated;
revoke all on function public.yd_profile_defaults(),public.yd_owner_save_profile_defaults(text,jsonb,boolean,text,bigint),
 public.yd_set_device_video_exception(uuid,text,boolean),public.yd_clear_device_video_exception(uuid,text),public.yd_clear_device_app_rule(uuid,text),
 public.yd_admin_set_usb_app_profile_v2(uuid,text,text[],text[],text,text[]) from public,anon,authenticated;
grant execute on function public.yd_profile_defaults(),public.yd_owner_save_profile_defaults(text,jsonb,boolean,text,bigint),
 public.yd_set_device_video_exception(uuid,text,boolean),public.yd_clear_device_video_exception(uuid,text),public.yd_clear_device_app_rule(uuid,text),
 public.yd_admin_set_usb_app_profile_v2(uuid,text,text[],text[],text,text[]) to authenticated;
notify pgrst,'reload schema';
commit;
