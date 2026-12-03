// Public brand artwork only. Never load arbitrary URLs supplied by catalogue data.
const googleIcon = /^https:\/\/(?:play-lh|lh3)\.googleusercontent\.com\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*(?:=[A-Za-z0-9_-]+)?$/;
const localIcon = /^https:\/\/yidreamkosher\.github\.io\/YiDream-Suite\/assets\/app-icons\/[a-z0-9][a-z0-9_-]{0,119}\.(?:png|webp|jpe?g)$/;

export function appIconUrl(value) {
  return typeof value === 'string' && value.length <= 2048 && !/[\s\u0000-\u001f\u007f]/.test(value) &&
    (googleIcon.test(value) || localIcon.test(value)) ? value : null;
}

export function playMetadataIcon(info) {
  if (!info || typeof info !== 'object' || Array.isArray(info)) return null;
  return appIconUrl(info.icon_url ?? info.icon);
}

/** Use text nodes for the fallback; untrusted names never become markup. */
export function createAppIcon(document, app = {}) {
  const avatar = document.createElement('span');
  avatar.className = 'app-avatar app-icon';
  avatar.setAttribute('aria-hidden', 'true');
  const fallback = document.createElement('span');
  fallback.className = 'app-icon-fallback';
  fallback.textContent = Array.from(typeof app.name === 'string' ? app.name.trim() : '')[0] || '?';
  avatar.append(fallback);
  const source = appIconUrl(app.icon_url);
  if (!source) return avatar;
  const image = document.createElement('img');
  image.alt = '';
  image.loading = 'lazy';
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';
  image.hidden = true;
  image.onload = () => { image.hidden = false; fallback.hidden = true; };
  image.onerror = () => {
    image.onload = null;
    image.onerror = null;
    image.remove();
    fallback.hidden = false;
  };
  image.src = source;
  avatar.append(image);
  return avatar;
}

/** An imported icon belongs to its exact Android package, not the next form edit. */
export function mountAppIconEditor({ document, form, preview }) {
  const field=form.elements.icon_url, packageField=form.elements.package_name;
  let iconPackage=null;
  function render(){
    preview.replaceChildren(createAppIcon(document,{name:form.elements.name.value,icon_url:field.value}));
  }
  function set(value,{preserveExisting=false}={}){
    const source=appIconUrl(value);
    if(source){field.value=source;iconPackage=packageField.value;}
    else if(!preserveExisting||iconPackage!==packageField.value){field.value='';iconPackage=null;}
    render();
  }
  function setPackage(value){
    if(packageField.value!==value){packageField.value=value;set(null);}
  }
  function current(){
    if(iconPackage!==packageField.value)set(null);
    return appIconUrl(field.value);
  }
  packageField.addEventListener('input',()=>{if(iconPackage!==packageField.value)set(null);});
  form.elements.name.addEventListener('input',render);
  return {set,setPackage,render,current};
}
