import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import updates from '../src/daemon/releases.cjs';
import pkg from '../package.json' with { type:'json' };

const {createReleases,latest,newer} = updates;
const current = 'v' + pkg.version;
const day = 86400000;
const payload = (tag='v9.10.0',extra={}) => ({tag_name:tag,draft:false,prerelease:false,body:'Release notes',assets:[],...extra});
const reply = data => async () => Response.json(data);
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'prism-release-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test('only numeric stable versions and the exact release asset pair qualify', async () => {
  assert(newer('v1.10.0','v1.9.99'));
  for (const tag of [current,'v1.0.0','v2','v2.0.0-rc.1','v02.0.0','v2.0.0/foo','v2.0.0\n',null]) assert(!newer(tag));
  const tag='v9.10.0';
  const asset = name => ({name,size:42,state:'uploaded',browser_download_url:'https://invalid.example/'});
  const data = payload(tag,{assets:[asset(`Prism-Astra-v1.0.0-to-${tag}-delta.zip`),asset(`Prism-Astra-${tag}-update.zip`)]});
  const full=await latest(undefined,reply(data));
  assert(full.full && !full.delta);
  data.assets.push(asset(`Prism-Astra-${current}-to-${tag}-delta.zip`),asset(`Prism-Astra-${tag}-tools.zip`));
  const result=await latest(undefined,reply(data));
  assert(result.delta && result.tools && !JSON.stringify(result).includes('invalid.example'));
  for (const patch of [{draft:true},{prerelease:true},{tag_name:'v9.0.0-beta'},{assets:null}]) await assert.rejects(latest(undefined,reply({...data,...patch})));
  await assert.rejects(latest(undefined,async()=>new Response('x'.repeat(524289))),/Oversized/);
});
test('one fixed unauthenticated request for all windows, cached across restarts; ignore by tag', async t => {
  const dir=fixture(t);
  let time=Date.now(), calls=0, tag='v9.10.0';
  const opts={now:()=>time,request:async(url,options)=>{
    assert.equal(url,'https://api.github.com/repos/ZGRay00/Codex_Ad_Astra/releases/latest');
    assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.equal(options.body,undefined);
    calls++;return Response.json(payload(tag));
  }};
  let u=createReleases(dir,opts);
  await Promise.all([u.check(),u.check(),u.check()]);assert.equal(calls,1);
  u.action({op:'ignore',tag:'v9.0.0',value:true});assert(!u.view().ignored);
  u.action({op:'ignore',tag,value:true});assert(u.view().ignored);
  u.stop();u=createReleases(dir,opts);await u.check();assert.equal(calls,1);assert(u.view().ignored);
  time+=day;tag='v9.11.0';await u.check();assert.equal(calls,2);assert(!u.view().ignored);
  u.action({op:'auto',value:false});u.stop();u=createReleases(dir,opts);
  time+=day;await u.check();assert.equal(calls,2);assert(!u.view().auto);
  await u.action({op:'check'});await u.action({op:'check'});assert.equal(calls,3);
  time+=10001;await u.action({op:'check'});assert.equal(calls,4);
});
test('15-minute alerts are opt-in, persistent and respect the automatic check switch',async t=>{
  const dir=fixture(t);let time=Date.now(),calls=0;
  const opts={now:()=>time,request:async()=>{calls++;return Response.json(payload())}};
  let u=createReleases(dir,opts);await u.check();
  time+=900000;await u.check();assert.equal(calls,1);
  u.action({op:'frequent',value:true});await u.check();assert.equal(calls,2);u.stop();
  u=createReleases(dir,opts);assert(u.view().frequent);
  time+=899999;await u.check();assert.equal(calls,2);
  time++;await u.check();assert.equal(calls,3);
  u.action({op:'auto',value:false});time+=day;await u.check();assert.equal(calls,3);u.stop();
});

test('offline failures retain cached result and do not retry on every tick',async t=>{
  const dir=fixture(t);let time=Date.now(),calls=0;
  const opts={now:()=>time,request:async()=>++calls===1?Response.json(payload()):new Response('',{status:403})};
  const u=createReleases(dir,opts);await u.check();const checked=u.view().checked;
  time+=day;await u.check();await u.check();assert(u.view().failed);assert.equal(u.view().checked,checked);assert(u.view().available);
  const restarted=createReleases(dir,opts);await restarted.check();assert.equal(calls,2);assert(restarted.view().failed);
});
test('shutdown cancels pending requests; damaged state never silently enables networking',async t=>{
  const dir=fixture(t);
  const u=createReleases(dir,{request:(_url,{signal})=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted'))))});
  const pending=u.check();assert(u.view().busy);u.stop();await pending;assert(!u.view().available);
  fs.writeFileSync(path.join(dir,'.prism-releases.json'),'{');
  const bad=createReleases(dir,{request:reply(payload())});await bad.check();assert(!bad.view().auto && bad.view().unsaved && !bad.view().available);
});
