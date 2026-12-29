'use strict';
// Only the three local links created by the installer. No writes to Windows pins,
// Start databases, third-party shortcuts, or links provided as command-line input.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {available}=require('../src/daemon/ownership.cjs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function inspect(p,limit=65536){
  const s=fs.lstatSync(p,{throwIfNoEntry:false});
  if(!s)return {state:'missing'};
  if(!s.isFile()||s.nlink!==1||s.isSymbolicLink()||s.size>limit)return {state:'unsafe'};
  const data=fs.readFileSync(p);return {state:'file',data,digest:hash(data)};
}
function snapshot(staged){
  const copies=staged.slice(1).map(p=>inspect(p).data.toString('base64'));
  return {copies};
}
function control(base,links,state,readLink,apply=false){
  const exe=path.join(base,'PrismResident.exe'),cfg=path.join(base,'config.json');
  available(cfg);
  if(state.root!==base||links.length!==3||JSON.stringify(links)!==JSON.stringify(state.links)||
     inspect(exe,8388608).digest!==state.hashes[0])throw Error('Launcher mismatch');
  return links.map((p,i)=>{
    const live=inspect(p),want=state.hashes[i+1];
    if(live.digest===want)return 'intact';
    const copy=state.copies?.[i];
    if(typeof copy!=='string'||copy.length>90000)return 'legacy';
    const bytes=Buffer.from(copy,'base64');
    if(hash(bytes)!==want||!bytes.length||bytes.length>65536)return 'invalid-backup';
    if(live.state==='unsafe'||fs.lstatSync(path.dirname(p)).isSymbolicLink())return 'unsafe';
    if(live.state!=='missing'){
      let props;try{props=readLink(p);}catch{return 'unrecognized';}
      // A same-name link alone is never proof of ownership. Keep intentional
      // cosmetic changes, and preserve the displaced bytes if arguments drift.
      if(props.description!=='Codex Prism / Astra' || !props.target || !props.dir)return 'foreign';
      const same=(x,y)=>path.resolve(x).toLowerCase()===path.resolve(y).toLowerCase();
      if(!same(props.dir,base))return 'foreign';
      if(!same(props.target,exe)){
        if(!props.icon || !same(props.icon,exe) || props.args!==(i?'--open':'--watch'))return 'foreign';
      }else if(props.args===(i?'--open':'--watch'))return 'customized';
    }
    if(!apply)return live.state==='missing'?'missing':'drift';
    available(cfg);
    if(inspect(exe,8388608).digest!==state.hashes[0])throw Error('Launcher changed');
    let moved;
    if(live.state!=='missing'){
      const backup=path.join(base,`.prism-auto.link-${i}-${live.digest}.bak`);
      if(!fs.existsSync(backup))fs.writeFileSync(backup,live.data,{flag:'wx'});
      if(inspect(backup).digest!==live.digest)return 'conflict';
      moved=p+'.prism-'+crypto.randomUUID()+'.bak';
      // Same directory, recheck *after* rename. Never replace a racing writer.
      if(inspect(p).digest!==live.digest)return 'conflict';
      fs.renameSync(p,moved);
    }
    try{
      if(moved&&inspect(moved).digest!==live.digest)throw Error('Link changed');
      available(cfg);
      fs.writeFileSync(p,bytes,{flag:'wx'});
      if(inspect(p).digest!==want)throw Error('Link write failed');
    }catch(e){
      if(moved&&!fs.existsSync(p))fs.copyFileSync(moved,p,fs.constants.COPYFILE_EXCL);
      throw e;
    }finally{
      if(moved&&inspect(moved).digest===live.digest&&[live.digest,want].includes(inspect(p).digest))fs.unlinkSync(moved);
    }
    return 'restored';
  });
}
// Cheap read-only prefilter. The maintenance worker independently resolves
// Known Folders, holds the installer lock and rechecks ownership before writing.
function watch(base,links,run){
  let busy=false,last='',next=0;
  return async(now=Date.now())=>{
    if(busy||now<next)return;
    next=now+90000;
    try{
      available(path.join(base,'config.json'));
      if(fs.existsSync(path.join(base,'.prism-auto.lock'))){next=now+10000;return;}
      const m=JSON.parse(inspect(path.join(base,'.prism-auto.enabled'),350000).data);
      if(!m.copies||m.root!==base||m.links?.length!==3||JSON.stringify(m.links)!==JSON.stringify(links))return;
      const stamp=p=>{const s=fs.lstatSync(p,{throwIfNoEntry:false});return s?`${s.ino}:${s.ctimeMs}:${s.size}`:'-';};
      const before=m.links.map(stamp),signature=before.join('|');
      if(signature===last)return;
      if(m.links.every((p,i)=>inspect(p).digest===m.hashes[i+1])){last=signature;return;}
      busy=true;
      if(await run()){
        // Cache the *post*-repair set, not the previous missing entry alongside
        // a customized one. Retry on any new drift during the worker's run.
        const after=m.links.map(stamp);
        last=m.links.every((p,i)=>after[i]!=='-' && (after[i]===before[i] || inspect(p).digest===m.hashes[i+1]))?after.join('|'):'';
      }
    }catch{}finally{busy=false;}
  };
}
module.exports={snapshot,control,watch};
