import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoard} from '../src/daemon/window-board.cjs';
import {sanitizeConfig} from '../src/config/schema.cjs';
const target=()=>({session:{closed:false}});
function tel(status,override={}){return {threadId:'SECRET_THREAD',turnState:{turnId:'SECRET_TURN',live:true,confirmed:true,freshUntilMs:46000,status,...override},mission:{goal:{objective:'SECRET_GOAL'},agents:[{name:'SECRET_AGENT'}],plan:['completed','inProgress','inProgress'].map(status=>({status,step:'SECRET_STEP'}))}};}
test('R9 snapshots are numeric summaries with local numbering, not cross-window telemetry',()=>{
 const board=createBoard(),a=target(),b=target();board.observe(a,tel('inProgress'),1000);board.observe(b,{...tel('inProgress'),threadId:'another'},1000);
 const rows=board.snapshot([a,b],b,1001);assert.equal(rows.length,2);assert.equal(rows[0].self,false);assert(rows[1].self);
 assert.deepEqual(rows[0],{number:1,self:false,status:'inProgress',parallel:2,total:3,done:1,agents:1});assert(!JSON.stringify(rows).includes('SECRET'));
 b.session.closed=true;assert.equal(board.snapshot([a,b],a,1001).length,1);assert.deepEqual(board.snapshot([a,b],a,50000),[]);
});
test('R9 notifications need a live confirmed transition, not a full checklist or stale read',()=>{
 for(const status of ['completed','failed','interrupted']){
  const board=createBoard(),a=target(),b=target();const rows=now=>board.snapshot([a,b],a,now);
  board.observe(a,tel(status),1);assert(!rows(2)[0].signal);
  for(const e of [a,b]) board.observe(e,tel('inProgress'),3);
  for(const e of [a,b]) board.observe(e,tel(status),4);
  assert.equal(rows(5).filter(r=>r.signal).length,1);assert.equal(rows(5)[0].status,status);
  board.observe(a,tel(status),6);assert.equal(rows(7)[0].signal,rows(8)[0].signal);assert(!rows(25000)[0].signal);
  board.clear(a);assert(!rows(8).some(r=>r.self));
 }
 for(const bad of [{turnId:'other'},{live:false},{confirmed:false},{freshUntilMs:0}]){
  const board=createBoard(),a=target();board.observe(a,tel('inProgress'),100);board.observe(a,tel('completed',bad),500);assert(!board.snapshot([a],a,501)[0].signal);
 }
 const board=createBoard(),a=target();board.observe(a,tel('inProgress'),1);board.observe(a,{...tel('completed'),threadId:'different'},2);assert(!board.snapshot([a],a,3)[0].signal);
});
test('R9 does not alert after a stale start or suspended monitoring',()=>{
 for(const [start,finish] of [[0,3000],[46000,48000]]){
  const board=createBoard(),a=target();board.observe(a,tel('inProgress',{freshUntilMs:start}),1000);
  board.observe(a,tel('completed',{freshUntilMs:90000}),finish);assert(!board.snapshot([a],a,finish)[0].signal);
 }
});
test('Review: boot episodes use distinct signals even when the renderer survives',()=>{
 const first=()=>{const b=createBoard(),a=target();b.observe(a,tel('inProgress'),10);b.observe(a,tel('completed'),11);return b.snapshot([a],a,12)[0].signal};
 const signal=first();assert.ok(signal);assert.notEqual(signal,first());
});
test('Review: expired or unverified turns cannot be shown as blocked',()=>{
 const b=createBoard(),a=target(),data=tel('inProgress');data.mission.goal.status='blocked';b.observe(a,data,45000);
 assert.equal(b.snapshot([a],a,45001)[0].status,'blocked');assert.equal(b.snapshot([a],a,47000)[0].status,'unknown');
 data.turnState.live=false;b.observe(a,data,45001);assert.equal(b.snapshot([a],a,45002)[0].status,'unknown');
});
test('R9 appearance and alerts have restrictive defaults',()=>{
 const cfg=sanitizeConfig({astraGlass:1,astraPalette:'<svg>',astraAlerts:true});assert.equal(cfg.astraGlass,'solid');assert.equal(cfg.astraPalette,'original');assert.equal(cfg.astraAlerts,'app');
});
