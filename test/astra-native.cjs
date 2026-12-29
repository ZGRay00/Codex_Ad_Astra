'use strict';
// Use only with the official Codex CLI. No real account, project or provider.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),{spawn}=require('node:child_process');
const {createWindowReader}=require('../src/telemetry/window-reader.cjs');
const exe=process.argv[2];if(!path.isAbsolute(exe)||!fs.statSync(exe).isFile())throw Error('Expected path to codex.exe');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'prism-native-'));
const sub=k=>{const p=path.join(tmp,k);fs.mkdirSync(p);return p};
const cwd=sub('empty'),home=sub('codex'),sessions=path.join(home,'sessions');
const checkGoal=process.argv[3]==='goal', reject=process.argv[3]==='reject';
const env={HOME:tmp,USERPROFILE:tmp,TEMP:tmp,TMP:tmp,APPDATA:sub('roaming'),LOCALAPPDATA:sub('local'),CODEX_HOME:home,HTTP_PROXY:'http://127.0.0.1:1',HTTPS_PROXY:'http://127.0.0.1:1',NO_PROXY:'127.0.0.1',DO_NOT_TRACK:'1'};
for(const k of ['SystemRoot','Path','COMSPEC','PATHEXT','WINDIR','SYSTEMDRIVE','PROCESSOR_ARCHITECTURE'])env[k]=process.env[k];
const read=createWindowReader(sessions);const results=[];let n=0;
async function inspect(){const files=fs.existsSync(sessions)?fs.readdirSync(sessions,{recursive:true}).filter(k=>k.endsWith('.jsonl')):[];
 if(files.length!==1)return {files:files.length};
 const id=files[0].slice(-42,-6);const {mission,turnState:t,usage:u,capsule:c}=await read(id,true);
 const rows=fs.readFileSync(path.join(sessions,files[0]),'utf8').trim().split('\n').flatMap(line=>{try{return [JSON.parse(line)]}catch{return []}});
 const events=rows.map(r=>r.type==='event_msg'?r.payload.type:r.type==='response_item'?r.payload.type+(r.payload.name==='update_plan'?':update_plan':''):r.type);
 const receipts=rows.filter(r=>r.payload?.type==='function_call_output').map(r=>['Plan updated','unsupported call: update_plan'].includes(r.payload.output)?r.payload.output:'other');
 return {request:t?.request?.excerpt==='Test only. Use update_plan on two synthetic steps. Do not use other tools.',monitor:c?.status??null,ttft:c?.ttftMs??null,speed:c?.tokensPerSecond??null,turn:t?.status,confirmed:t?.confirmed,live:t?.live,input:u?.inputTokens,output:u?.outputTokens,ended:events.includes('task_complete'),receipts,steps:mission?.plan.map(x=>x.status)??null,goal:mission?.goal?.status??null};}
const server=http.createServer(async(req,res)=>{
 if(!req.url.endsWith('/responses')||req.method!=='POST'||n>=3){res.writeHead(404);res.end();return;}
 let input='';for await (const chunk of req)input+=chunk;
 const i=++n;
 if(i===1)console.log('tools:',JSON.parse(input).tools.map(t=>t.name||t.type).join(','));
 if(i>1){await new Promise(done=>setTimeout(done,450));results.push(await inspect());}
 res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache'});
 const send=(type,obj)=>res.write(`event: ${type}\ndata: ${JSON.stringify({type,...obj})}\n\n`);
 const id='resp_'+i;send('response.created',{response:{id,status:'in_progress',output:[]}});
 const item=i<=2?{type:'function_call',name:'update_plan',id:'fc_'+i,call_id:'call_'+i,arguments:JSON.stringify({plan:[{step:'检查轨迹',status:'completed'},{step:'核对跨日采样',status:i===1?'in_progress':'completed'}]})}:{type:'message',id:'msg_3',role:'assistant',status:'completed',content:[{type:'output_text',text:'OK',annotations:[]}]};
 if(checkGoal && i<=2){item.namespace='goals';item.name=i===1?'create_goal':'update_goal';item.arguments=JSON.stringify(i===1?{objective:'Check synthetic orbit data'}:{status:'complete'});}
 send('response.output_item.added',{output_index:0,item:{...item,...(i<=2?{arguments:''}:{content:[]})}});
 send('response.output_item.done',{output_index:0,item});send('response.completed',{response:{id,status:'completed',output:[item],usage:{input_tokens:100,output_tokens:25,total_tokens:125}}});res.end();
});
server.listen(0,'127.0.0.1',()=>{
 const base=`http://127.0.0.1:${server.address().port}/v1`;
 fs.writeFileSync(path.join(home,'config.toml'),`model_provider = "fixture"\nmodel = "gpt-5"\ncheck_for_update_on_startup = false\ncli_auth_credentials_store = "file"\n[analytics]\nenabled = false\n[model_providers.fixture]\nname = "Fixture"\nbase_url = "${base}"\nwire_api = "responses"\nrequires_openai_auth = false\nrequest_max_retries = 0\nstream_max_retries = 0\n`);
 const args=['exec','--skip-git-repo-check','--ignore-rules','-s','read-only','--json','--color','never','Test only. Use update_plan on two synthetic steps. Do not use other tools.'];
 const child=spawn(exe,args,{cwd,env,windowsHide:true,timeout:22000,stdio:['ignore','pipe','pipe']});let err='',out='';child.stderr.on('data',v=>err+=v);child.stdout.on('data',v=>out+=v);
 child.on('close',async code=>{server.close();server.closeAllConnections();results.push(await inspect());console.log({code,n},JSON.stringify(results));
 if(code!==0||n!==3){console.log(err.slice(-850),out.slice(-600));process.exitCode=1;return;}
 const ok=checkGoal ? results.map(r=>r.goal).join()==='active,complete,complete'&&results.every(r=>r.steps?.length===0)
 : reject ? results.every(r=>r.steps===null&&r.receipts.includes('unsupported call: update_plan'))
 : results[0]?.steps?.join()==='completed,inProgress'&&results[1]?.steps?.join()==='completed,completed'&&results[2]?.steps?.join()==='completed,completed'&&results[2].receipts.join()==='Plan updated,Plan updated';
 const pass=ok&&results.every(r=>r.request===reject&&r.speed===null&&(!r.monitor||r.monitor===r.turn))&&results[2].ended&&results.map(r=>r.turn).join()==='inProgress,inProgress,completed'&&results.every((r,i)=>r.confirmed&&r.live&&r.input===100*(i+1)&&r.output===25*(i+1));console.log('pass',pass);if(!pass)process.exitCode=1;
 });
});
