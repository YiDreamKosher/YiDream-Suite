import test from 'node:test';
import assert from 'node:assert/strict';
import { appIconUrl, playMetadataIcon, createAppIcon, mountAppIconEditor } from '../public/mdm-app-icons.js';

const official='https://play-lh.googleusercontent.com/Official_Artwork-123=w128-h128-rw';
const local='https://yidreamkosher.github.io/YiDream-Suite/assets/app-icons/zemer.png';

test('only bounded official or first-party app artwork URLs can load',()=>{
  for(const url of [official,local,'https://lh3.googleusercontent.com/path/Official-Icon=s128'])
    assert.equal(appIconUrl(url),url);
  for(const url of [null,undefined,{},[],12,'',
    'https://play-lh.googleusercontent.com/'+ 'a'.repeat(2048),
    ' '+official,official+' ',official+'\n',official+'?token=secret',official+'#fragment',
    official.replace('https:','http:'),official.replace('https:','data:'),
    official.replace('com/','com:443/'),official.replace('com/','com:8443/'),
    official.replace('https://','https://user:password@'),
    official.replace('googleusercontent.com','googleusercontent.com.example.org'),
    official.replace('googleusercontent.com','googleusercontent.example.com'),
    official.replace('Official_Artwork-123','%2e%2e'),
    official.replace('Official_Artwork-123','../icon'),
    official.replace('Official_Artwork-123','<img src=x onerror=alert(1)>'),
    'javascript:alert(1)', 'data:image/svg+xml,<svg onload=alert(1)>',
    local.replace('.png','.svg'),local.replace('assets/app-icons','private'),
    local.replace('yidreamkosher.github.io','qinfrance.github.io'),
    local.replace('zemer.png','../zemer.png'),local+'?v=1',local+'#x'
  ]) assert.equal(appIconUrl(url),null,String(url));
});

function node(tag){
  return {tagName:tag,children:[],attributes:{},hidden:false,textContent:'',
    append(child){child.parent=this;this.children.push(child);},
    setAttribute(key,value){this.attributes[key]=value;},
    remove(){this.parent.children=this.parent.children.filter(child=>child!==this);}
  };
}
const document={createElement:node};

test('unknown fields and markup never become image URLs or HTML',()=>{
  const icon=createAppIcon(document,{name:'<img src=x onerror=alert(1)>',icon:official,
    image:official,onerror:'alert(1)',html:'<script>alert(1)</script>'});
  assert.equal(icon.children.length,1);
  assert.equal(icon.children[0].textContent,'<');
  assert.equal(icon.children[0].tagName,'span');
  assert.equal(icon.attributes['aria-hidden'],'true');
  assert.equal(icon.innerHTML,undefined);
  assert.equal(createAppIcon(document).children[0].textContent,'?');
  assert.equal(createAppIcon(document,{name:' 🎵 Music'}).children[0].textContent,'🎵');
});

test('artwork is decorative, private and falls back after a failed load without retrying',()=>{
  const avatar=createAppIcon(document,{name:'Zemer',icon_url:official});
  const [fallback,image]=avatar.children;
  assert.equal(image.src,official);
  assert.equal(image.alt,'');
  assert.equal(image.referrerPolicy,'no-referrer');
  assert.equal(image.loading,'lazy');
  assert.equal(image.decoding,'async');
  assert.equal(image.hidden,true);
  assert.equal(fallback.hidden,false);
  image.onload();
  assert.equal(image.hidden,false);
  assert.equal(fallback.hidden,true);
  image.onerror();
  assert.equal(fallback.hidden,false);
  assert.deepEqual(avatar.children,[fallback]);
  assert.equal(image.onerror,null);
  assert.equal(image.onload,null);
  assert.equal(image.src,official);
});

test('Play metadata accepts only the agreed icon fields and rejects unsafe provider URLs',()=>{
  assert.equal(playMetadataIcon({title:'Known app',icon_url:official,extra:'discard'}),official);
  assert.equal(playMetadataIcon({icon:local}),local);
  assert.equal(playMetadataIcon({icon_url:null,icon:official}),official);
  for(const info of [null,[],{},'bad',{image:official},{icon_url:'https://evil.example/icon.png'},
    {icon_url:'javascript:alert(1)',icon:official}]) assert.equal(playMetadataIcon(info),null);
});

test('editing a package clears another app’s icon while a same-package refresh preserves its artwork',()=>{
  const field=value=>({value,addEventListener(type,handler){this['on'+type]=handler;}});
  const form={elements:{name:field('Zemer'),package_name:field('com.jtech.zemer'),icon_url:field('')}};
  const preview={children:[],replaceChildren(...children){this.children=children;}};
  const editor=mountAppIconEditor({document,form,preview});
  editor.set(official);
  assert.equal(editor.current(),official);
  assert.equal(preview.children[0].children[1].src,official);
  editor.set(null,{preserveExisting:true});
  assert.equal(editor.current(),official,'A provider with no new icon must preserve the existing same-package artwork');
  form.elements.name.value='New display name';
  form.elements.name.oninput();
  assert.equal(preview.children[0].children[0].textContent,'N');
  assert.equal(editor.current(),official,'Renaming the same app does not change its icon');
  form.elements.package_name.value='net.calj.android';
  form.elements.package_name.oninput();
  assert.equal(editor.current(),null);
  assert.equal(form.elements.icon_url.value,'');
  assert.equal(preview.children[0].children.length,1);
  editor.set(local);
  editor.setPackage('tfilon.tfilon');
  assert.equal(editor.current(),null,'APK and Play imports also clear an icon associated with another package');
  editor.set(official);
  form.elements.package_name.value='com.example.changed_without_input_event';
  assert.equal(editor.current(),null,'Submission rechecks the package even without an input event');
  editor.set(null);
  assert.equal(preview.children[0].children.length,1);
});
