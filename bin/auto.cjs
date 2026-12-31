'use strict';
// Optional per-user integration. No network downloads, scheduled tasks or machine policy.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawnSync, spawn} = require('node:child_process');
const {available} = require('../src/daemon/ownership.cjs');
const {getDefaultConfig} = require('../src/config/schema.cjs');
const linksGuard=require('./shortcut-guard.cjs');
const root = path.resolve(__dirname, '..');
const family = 'OpenAI.Codex_2p2nqsd0c76g0';
const stat = p => fs.lstatSync(p, {throwIfNoEntry:false});
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const digest = p => sha(fs.readFileSync(p));
function regular(p) {
  const s = stat(p);
  return !!s && s.isFile() && !s.isSymbolicLink() && s.nlink === 1;
}
function check(ok, text) { if (!ok) throw Error(text); }
function shell(script, env={}) {
  const ps = path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
  const result = spawnSync(ps,['-NoProfile','-NonInteractive','-NoLogo','-Command',
    "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);" + script],
    {encoding:'utf8', windowsHide:true, cwd:root, timeout:25000, env:{...process.env,...env}});
  check(result.status === 0, result.stderr || 'Windows PowerShell 不可用');
  return result.stdout.trim();
}
function packageDir() {
  const info = JSON.parse(shell(`$a=@(Get-AppxPackage OpenAI.Codex | Where-Object PackageFamilyName -eq '${family}');
    if($a.Count -ne 1){throw 'Expected one OpenAI.Codex package'};
    $app=($a[0]|Get-AppxPackageManifest).Package.Applications.Application | Where-Object Id -eq App;
    if($app.Executable -replace '\\\\','/' -ne 'app/ChatGPT.exe'){throw 'Unsupported application'};
    @{dir=$a[0].InstallLocation; alias=(Join-Path $env:LOCALAPPDATA 'Microsoft/WindowsApps/chatgpt-desktop.exe')} | ConvertTo-Json -Compress`));
  check(stat(info.alias) && path.isAbsolute(info.dir),'请先启用 chatgpt-desktop.exe 应用执行别名');
  return info.dir;
}
// Compose the ICO locally; never ship MSIX graphics in a source distribution.
function icon(dir) {
  const images=[];
  for(const size of [16,20,24,32,40,44,48,64,96,256]) {
    const p=path.join(dir,'assets',`Square44x44Logo.targetsize-${size}_altform-lightunplated.png`);
    const s=stat(p);if(!s?.isFile() || s.size>1024*1024)continue;
    const png=fs.readFileSync(p);
    if(png.length<24 || png.length>1024*1024 || png.subarray(0,8).toString('hex')!=='89504e470d0a1a0a' ||
       png.readUInt32BE(16)!==size || png.readUInt32BE(20)!==size) continue;
    images.push({size,png});
  }
  if(!images.length) return null;
  const header=Buffer.alloc(6+16*images.length);
  header.writeUInt16LE(1,2);header.writeUInt16LE(images.length,4);
  let offset=header.length;
  images.forEach(({size,png},i)=>{
    const n=6+i*16;header[n]=header[n+1]=size%256;
    header.writeUInt16LE(1,n+4);header.writeUInt16LE(32,n+6);
    header.writeUInt32LE(png.length,n+8);header.writeUInt32LE(offset,n+12);offset+=png.length;
  });
  return Buffer.concat([header,...images.map(i=>i.png)]);
}
function compile(dir, app) {
  const output=path.join(dir,'PrismResident.exe');
  const compiler=path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const args=['/nologo','/noconfig','/reference:System.dll','/reference:System.Core.dll','/target:winexe','/platform:x64','/codepage:65001',`/out:${output}`];
  const wpf=path.join(path.dirname(compiler),'WPF');
  for(const dll of ['WindowsBase','PresentationCore','PresentationFramework'])args.push(`/reference:${path.join(wpf,dll+'.dll')}`);
  args.push('/reference:System.Xaml.dll');
  const data=icon(app);
  if(data) {
    const ico=path.join(dir,'shell.ico');fs.writeFileSync(ico,data,{flag:'wx'});args.push(`/win32icon:${ico}`);
  } else console.warn('没有可用的本机图标，使用默认图标。');
  const result=spawnSync(compiler,[...args,path.join(root,'PrismResident.cs')],{cwd:dir,windowsHide:true,timeout:30000,encoding:'utf8'});
  check(result.status===0 && regular(output),result.stdout || result.stderr || '缺少 .NET Framework 4.x x64 C# 编译器');
  return output;
}
function official(from,to) {
  // Only an explicitly approved user-controlled Enabled -> DisabledByUser transition,
  // and its inverse. Never create a key, write a policy value or edit another package.
  const read=String.raw`$k='HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\SystemAppData${'\\'+family}\App';
    if(!(Test-Path -LiteralPath $k)){return -1}; $key=Get-Item -LiteralPath $k;
    if($null -eq $key.GetValue('State')){return -1};if($key.GetValueKind('State') -ne 'DWord'){throw 'Unexpected State type'}; $v=$key.GetValue('State');`;
  if(from===undefined) return Number(shell(read+'$v'));
  check((from===2&&to===1)||(from===1&&to===2),'无效的登录项变更');
  return Number(shell(read+`if($v -ne ${from}){return -2};Set-ItemProperty -LiteralPath $k -Name State -Value ${to};Get-ItemPropertyValue -LiteralPath $k -Name State`));
}
function windows() {
  const dirs=JSON.parse(shell("@('Startup','Programs','DesktopDirectory')|%{[Environment]::GetFolderPath($_)}|ConvertTo-Json -Compress"));
  check(dirs.length===3 && dirs.every(d=>d && path.isAbsolute(d) && fs.statSync(d).isDirectory()),'无法定位当前用户目录');
  const links=dirs.map((d,i)=>path.join(d,i?'Codex.lnk':'Codex Prism.lnk'));
  const run=(exe,mode)=>spawnSync(exe,[mode],{cwd:root,timeout:8000,windowsHide:true}).status;
  const wait=async ready=>{
    for(let i=0;i<60;i++) {if(ready())return;await new Promise(r=>setTimeout(r,150));}
    throw Error('监视器未就绪或未退出；请检查另一个版本、Node 安装和服务锁。');
  };
  return {links,official,
    readLink(link){
      return JSON.parse(shell(`$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:PRISM_LINK);
        @{target=$s.TargetPath;args=$s.Arguments;dir=$s.WorkingDirectory;description=$s.Description;icon=($s.IconLocation -replace ',\\s*0$','')}|ConvertTo-Json -Compress`,{PRISM_LINK:link}));
    },
    build(dir,exe) {
      check(process.arch==='x64' && Number(process.versions.node.split('.')[0])>=24,'需要标准安装的 Node.js 24 x64');
      const output=compile(dir,packageDir());
      const entries=links.map((_,i)=>{
        const tmp=path.join(dir,`${i}.lnk`);
        shell(`$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:PRISM_LINK);
          $s.TargetPath=$env:PRISM_TARGET;$s.Arguments=$env:PRISM_MODE;$s.WorkingDirectory=$env:PRISM_ROOT;
          $s.IconLocation=$env:PRISM_TARGET+',0';$s.Description='Codex Prism / Astra';$s.Save()`,
          {PRISM_LINK:tmp,PRISM_TARGET:exe,PRISM_ROOT:root,PRISM_MODE:i?'--open':'--watch'});
        return tmp;
      });
      return [output,...entries];
    },
    active:exe=>run(exe,'--worker-status')===0,
    guard:exe=>run(exe,'--guard-status')===0,
    async stop(exe) {
      const rc=run(exe,'--stop');check(rc===0||rc===3,'无法停止当前目录的监视器');
      if(rc===0)await wait(()=>run(exe,'--status')===3 && !livePid(root));
      const pid=path.join(root,'.daemon.pid');
      if(stat(pid))check(regular(pid) && run(exe,'--retire-stale')===0 && !stat(pid),'服务锁仍在使用或无法确认归属，未继续移除。');
    },
    async start(exe) {
      const child=spawn(exe,['--start'],{cwd:root,detached:true,windowsHide:true,stdio:'ignore'});
      await new Promise((ok,fail)=>{child.once('spawn',ok);child.once('error',fail);});child.unref();
      await wait(()=>run(exe,'--worker-status')===0 && run(exe,'--guard-status')===0 && livePid(root));
    }
  };
}
function diagnostics(base) {
  const events=[];
  for(const [file,code] of [['recovery',/^(?:RETRY_[1-3]|LIMIT|BLOCKED)_-?\d{1,10}$/],['node-exit',/^NODE_EXIT_-?\d{1,10}$/]]){
    const target=path.join(base,'.prism-auto.'+file);
    try {
      if(!regular(target)||stat(target).size>80)continue;
      const record=fs.readFileSync(target,'utf8'),[at,value]=record.split(' ');
      if(record===`${at} ${value}`&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(at)&&Number.isFinite(Date.parse(at))&&code.test(value))events.push(record);
    } catch {}
  }
  return events;
}
function livePid(base) {
  try {const pid=Number(fs.readFileSync(path.join(base,'.daemon.pid'),'utf8'));
    if(Number.isSafeInteger(pid)&&pid>0){process.kill(pid,0);return true;}
  } catch {} return false;
}
function installer(base,os) {
  const file=name=>path.join(base,name);
  const marker=file('.prism-auto.enabled'), lock=file('.prism-auto.lock'), config=file('config.json');
  const exe=file('PrismResident.exe'), targets=[exe,...os.links];
  const matches=(p,h)=>regular(p) && digest(p)===h;
  function read() {
    check(regular(marker),'本目录没有有效的自动启动记录');
    const state=JSON.parse(fs.readFileSync(marker,'utf8'));
    check(state.version===1 && state.root===base && JSON.stringify(state.links)===JSON.stringify(os.links) &&
      [-1,0,1,2,3].includes(state.prior) && Array.isArray(state.hashes) && state.hashes.length===4 &&
      state.hashes.every(h=>/^[a-f0-9]{64}$/.test(h)),'安装路径或记录已变化，拒绝操作');
    return state;
  }
  async function remove(count=targets.length, restoreLogin=true) {
    if(!stat(marker))return;
    const state=read();
    if(count && stat(exe)) {
      check(matches(exe,state.hashes[0]),'启动器已更改，不会执行或删除它');
      await os.stop(exe);
    }
    if(restoreLogin && state.prior===2 && os.official(1,2)!==2)console.warn('官方登录配置已另改，保留当前值。');
    for(const i of [1,2,3,0]) {
      if(i>=count)continue;
      const p=targets[i]; if(!stat(p))continue;
      if(!matches(p,state.hashes[i])) {console.warn('保留已变化的文件：',path.basename(p));continue;}
      fs.unlinkSync(p);
    }
    fs.unlinkSync(marker);
  }
  async function install() {
    check(!stat(marker),'已安装或有中断记录，请使用管理菜单或先卸载');
    check(!stat(file('.daemon.pid')),'请先正常停止已有 Prism 服务，核实是否有遗留锁');
    for(const p of targets)check(!stat(p),'同名文件已存在，不会覆盖：'+p);
    if(stat(config)) {check(regular(config),'请检查已有配置文件');require('../src/config/store.cjs').readConfig(config);}
    const prior=os.official();check([-1,0,1,2,3].includes(prior),'官方登录状态受策略控制或未知，取消安装');
    const tmp=fs.mkdtempSync(file('.prism-build-'));
    let seeded='', recorded=false, created=0, changedLogin=false;
    try {
      const staged=os.build(tmp,exe);
      check(staged.length===4 && staged.every(p=>path.dirname(p)===tmp && regular(p)),'构建失败');
      const state={version:1,root:base,links:os.links,prior,hashes:staged.map(digest),...linksGuard.snapshot(staged)};
      available(config);
      const record=path.join(tmp,'record');fs.writeFileSync(record,JSON.stringify(state),{flag:'wx'});
      fs.copyFileSync(record,marker,fs.constants.COPYFILE_EXCL);recorded=true;
      if(!stat(config)) {
        const data=JSON.stringify({...getDefaultConfig(),workspaceSkin:'astra'},null,2)+'\n';
        fs.writeFileSync(config,data,{flag:'wx'});seeded=sha(data);
      }
      if(prior===2) {
        changedLogin=os.official(2,1)===1;
        check(changedLogin,'官方登录项已变化或无法关闭，取消安装');
      }
      for(const [i,p] of targets.entries()) {
        fs.copyFileSync(staged[i],p,fs.constants.COPYFILE_EXCL);created++;
        check(matches(p,state.hashes[i]),'安装后校验失败');
      }
      await os.start(exe);
    } catch(e) {
      if(recorded) {
        try {await remove(created,changedLogin);if(seeded && matches(config,seeded))fs.unlinkSync(config);}
        catch(err){throw Error(e.message+'；自动撤销未完成，请运行卸载：'+err.message);}
      }
      throw e;
    } finally {
      if(path.dirname(tmp)===base && path.basename(tmp).startsWith('.prism-build-') && stat(tmp)?.isDirectory())fs.rmSync(tmp,{recursive:true});
    }
  }
  return async action=>{
    available(config);
    if(action==='status') {
      if(!stat(marker))return {installed:false};
      const state=read(), valid=targets.map((p,i)=>matches(p,state.hashes[i]));
      return {installed:true,valid,monitor:valid[0]&&os.active(exe),guard:valid[0]&&os.guard?.(exe)===true,events:diagnostics(base),daemon:livePid(base),officialStartup:os.official(),entries:valid[0]?linksGuard.control(base,os.links,state,os.readLink):null};
    }
    fs.writeFileSync(lock,String(process.pid),{flag:'wx'});
    try {
      available(config);
      if(action==='install')return await install();
      if(action==='uninstall')return await remove();
      const state=read();check(matches(exe,state.hashes[0]),'启动器已变化');
      if(action==='repair')return linksGuard.control(base,os.links,state,os.readLink,true);
      if(action==='native'){
        await os.stop(exe);
        const result=await require('../src/daemon/service.cjs').removeOnce();
        if(!result.ok && result.reason!=='NO_BRIDGE')throw Error('服务已暂停；未确认全部窗口已恢复，请检查服务锁和窗口状态');
        return result.ok?'已移除界面。再次点击受管入口或登录将恢复。调试端口需完全退出 Codex 才关闭。':'服务已暂停，当前无可验证的桥接。';
      }
      if(action==='pause')return await os.stop(exe);
      if(action==='resume')return await os.start(exe);
      throw Error('无效操作');
    } finally {if(regular(lock)&&fs.readFileSync(lock,'utf8')===String(process.pid))fs.unlinkSync(lock);}
  };
}
async function main(action) {
  check(process.platform==='win32' && /^[a-z]:\\/i.test(root),'请从可写的 Windows 本机目录运行');
  if(action==='install'||action==='uninstall') {
    console.log(action==='install' ? '仅当前用户：编译本地启动器，在当前登录会话运行备用监听、监视器和 Node。监视器异常退出时 5 分钟内最多恢复 3 次，可在菜单暂停。创建登录监视、桌面与开始菜单入口。自动恢复缺失的受管入口，修正可识别的启动参数错误。若官方登录项已启用，将关闭它并记录原值。\n点击新入口将开启本机调试端口，同机进程可能读取或控制窗口。仅在可信电脑使用。' : '撤销监视器、未改动的入口及本次变更的登录项。保留个人配置，不退出 Codex。');
    const input=require('node:readline/promises').createInterface({input:process.stdin,output:process.stdout});
    try {if((await input.question('确认继续？[y/N] ')).trim().toLowerCase()!=='y')return;}
    finally {input.close();}
  }
  const host=windows();
  if(action==='known-folders')return process.stdout.write(JSON.stringify(host.links));
  const result=await installer(root,host)(action);
  if(action==='status'&&result.installed){
    const {discoverActiveBridge}=require('../src/cdp/discovery.cjs');
    const {CdpSession}=require('../src/cdp/transport.cjs');
    const {loadRuntimeAssets}=require('../src/daemon/bundle.cjs');
    const {inspectExpression}=require('../src/compat/guard.cjs');
    const assets=loadRuntimeAssets(require('../src/config/store.cjs').readConfig());
    const bridge=await discoverActiveBridge();
    console.log('监视器：'+(result.monitor?'在线':'未启动')+'  服务进程：'+(result.daemon?'存在':'未确认'));
    console.log('备用监听：'+(result.guard?'在线':'未确认'));
    for(const item of result.events)console.log('上次事件（非当前状态）：'+item);
    let pulse='';try{pulse=fs.readFileSync(path.join(root,'.prism-auto.status'),'utf8');}catch{}
    const [at,code]=pulse.split(' '),age=Date.now()-Date.parse(at);
    console.log('心跳：'+(result.monitor && age>=0 && age<65000 && /^[A-Z_0-9]+$/.test(code)?code:'无近期记录'));
    console.log('登录 / 开始菜单 / 桌面：'+(result.entries?.join(' / ')||'启动器不匹配'));
    if(result.officialStartup===2)console.warn('官方登录项已启用，可能抢先启动原生界面。');
    if(!bridge)console.log('当前未发现可验证的桥接页面。未关闭或启动任何程序。');
    else if(!bridge.pages.length)console.log('已连接调试桥，暂未发现可挂载窗口。');
    else for(const [i,p] of bridge.pages.entries()){
      let s,info='无法检查';
      try{s=await CdpSession.connect(p.webSocketDebuggerUrl);const v=await s.evaluate(inspectExpression(assets,false,true));
        info=v?.healthy?'当前主题已挂载':v?.code==='READY'?'结构就绪，未确认当前主题':'布局未就绪或不兼容';
      }catch{}finally{s?.close();}
      console.log(`窗口 ${i+1}：${info}`);
    }
    return;
  }
  console.log(result || {install:'安装成功。请使用新建的 Codex 入口。若原生客户端已运行，请保存工作并正常退出后再打开。',
    uninstall:'已卸载。请手动取消旧固定项。完全退出 Codex 后调试端口才会关闭。',pause:'已暂停，下次点击或登录会恢复。',resume:'已恢复。'}[action]);
}
if(require.main===module)main(process.argv[2]||'status').catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={installer,compile,packageDir,icon,windows,diagnostics};
