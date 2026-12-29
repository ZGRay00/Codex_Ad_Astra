'use strict';
// R15: transfer only scalar preferences; never import paths, launch arguments or browser storage.
const fs=require('node:fs'), path=require('node:path');
const {SCHEMA,sanitizeConfig}=require('./schema.cjs');
const {DEFAULT_CONFIG_PATH,writeConfigAtomic}=require('./store.cjs');
const {acquire}=require('../daemon/ownership.cjs');
const format='codex-prism/preferences/1';
function check(ok){if(!ok)throw Error('Invalid or unsupported preferences');}
function location(file,config){
  check(typeof file==='string' && path.isAbsolute(file) && /\.json$/i.test(file) && !file.startsWith('\\\\') && !file.slice(2).includes(':'));
  if(process.platform==='win32') {
    check(/^[A-Za-z]:[\\/]/.test(file));
    check(!/^(?:con|nul|prn|aux|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(path.basename(file)));
  }
  const dir=fs.realpathSync.native(path.dirname(file));
  if(process.platform==='win32')check(/^[A-Za-z]:[\\/]/.test(dir));
  const root=fs.realpathSync.native(path.dirname(config));
  const rel=path.relative(root,dir);
  check(path.isAbsolute(rel)||rel==='..'||rel.startsWith('..'+path.sep));
  return path.join(dir,path.basename(file));
}
function load(file){
  const st=fs.lstatSync(file);check(st.isFile()&&st.nlink===1&&st.size>0&&st.size<=32768);
  const data=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');check(Buffer.byteLength(data)<=32768);
  let prefs;try{prefs=JSON.parse(data);}catch{check(false);}
  check(prefs && typeof prefs==='object'&&!Array.isArray(prefs));
  // Only flat objects with literal ASCII keys are accepted; duplicate names are not last-write-wins.
  const keys=Object.keys(prefs);
  check(keys.length>0 && !data.includes('\\') && (data.match(/:/g)||[]).length===keys.length);
  const clean=sanitizeConfig(prefs);
  for(const k of keys)check(k==='$format'?prefs[k]===format:Object.hasOwn(SCHEMA,k)&&prefs[k]===clean[k]);
  if(Object.hasOwn(prefs,'$format')) {
    // A v1.0.0 export must still contain every key in the old schema.
    const missing=Object.keys(SCHEMA).filter(k=>!Object.hasOwn(prefs,k));
    check(!missing.length || (missing.length===2 && missing.includes('astraGlow') && missing.includes('astraRipple')));
  }
  check(clean.astraSchedule!=='on'||clean.astraDayHour!==clean.astraNightHour);
  return clean;
}
function portable(cfg){
  // Storage of typing and native notifications must be opted into on each machine.
  return {...cfg,astraDrafts:'off',astraAlerts:cfg.astraAlerts==='system'?'app':cfg.astraAlerts};
}
function exportSettings(file,config=DEFAULT_CONFIG_PATH){
  const target=location(file,config);
  const prefs=portable(load(config));
  fs.writeFileSync(target,JSON.stringify({$format:format,...prefs},null,2)+'\n',{flag:'wx',mode:0o600});
  return prefs;
}
function importSettings(file,config=DEFAULT_CONFIG_PATH){
  const prefs=portable(load(location(file,config)));
  const release=acquire(config);
  try{
    if(fs.lstatSync(path.join(path.dirname(config),'.prism-auto.lock'),{throwIfNoEntry:false}))throw Error('Integration busy');
    if(fs.lstatSync(config,{throwIfNoEntry:false}))load(config);
    return writeConfigAtomic(prefs,config);
  }finally{release();}
}
module.exports={exportSettings,importSettings,load};
