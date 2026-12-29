'use strict';
const fs=require('node:fs'),path=require('node:path');
const {load,exportSettings,importSettings}=require('../src/config/transfer.cjs');
const {DEFAULT_CONFIG_PATH:config}=require('../src/config/store.cjs');
const {getDefaultConfig}=require('../src/config/schema.cjs');
const {available}=require('../src/daemon/ownership.cjs');
const {loadRuntimeAssets,buildFullMountExpression}=require('../src/daemon/bundle.cjs');
function offline(file=config){
  available(file);
  const exists=!!fs.lstatSync(file,{throwIfNoEntry:false});
  const cfg=exists?load(file):getDefaultConfig();
  const assets=loadRuntimeAssets(cfg);
  new (require('node:vm').Script)(buildFullMountExpression(assets,cfg,{}));
  return {configured:exists,skin:cfg.workspaceSkin,hash:assets.hash,files:assets.names.length,
    js:assets.graph.runtime.length+assets.graph.fragments.length,css:assets.graph.styles.length+assets.graph.hud.length,
    archive:!!require('node:zlib').createZstdDecompress};
}
async function diagnose(){
  const info=offline();
  console.log(`Ad Astra v${require('../package.json').version} · Node ${process.version} ${process.arch} · zstd ${info.archive?'可用':'不可用，部分归档将缺失'}`);
  console.log(`${info.configured?'配置通过':'无配置，使用默认值'} · ${info.skin} · 当前模块编译通过 · ${info.js} JS / ${info.css} CSS · ${info.hash}`);
  if(process.platform!=='win32')return;
  const {installer,windows}=require('./auto.cjs');
  try{
    const state=await installer(path.dirname(config),windows())('status');
    console.log(state.installed?`监视器：${state.monitor?'运行中':'未确认'} · 备用监听：${state.guard?'运行中':'未确认'} · 登录/开始菜单/桌面：${state.entries?.join('/')||'入口异常'}`:'本目录未安装登录集成');
    for(const item of state.events||[])console.log('上次事件（非当前状态）：'+item);
    if(state.installed&&(!state.valid.every(Boolean)||state.officialStartup===2))console.warn('入口有变化或官方登录启动已开启，请检查启动设置。');
  }catch{console.warn('无法核实登录集成，请检查安装状态。');process.exitCode=1;}
  const rc=require('node:child_process').spawnSync(process.execPath,[path.join(__dirname,'codex-prism.cjs'),'check'],{stdio:'inherit',timeout:60000});
  if(rc.status!==0)process.exitCode=1;
}
async function main(action,file,confirm){
  if(action==='diagnose')return diagnose();
  if(!['import','export'].includes(action))throw Error('Use diagnose | export | import');
  const rl=require('node:readline/promises').createInterface({input:process.stdin,output:process.stdout});
  try{
    const dest=file||(await rl.question('安装目录外的本地 JSON 绝对路径（导出须为新文件）：')).trim().replace(/^"(.*)"$/,'$1');
    console.log('只传递偏好；不包含会话、收藏、模板或登录状态。草稿记录关闭，系统通知降为应用内。');
    if(action==='import'){
      if(confirm!=='--yes'&&(await rl.question('请先暂停服务。导入将替换配置，缺项使用默认值；已导出原设置？[y/N] ')).trim().toLowerCase()!=='y')return;
      importSettings(dest);console.log('导入完成。重新启动服务后生效。');
    }else{exportSettings(dest);console.log('导出完成。');}
  }finally{rl.close();}
}
if(require.main===module)main(...process.argv.slice(2)).catch(e=>{
  console.error(e.code==='EMAINTENANCE'?'存在维护事务，请先按维护文档恢复。':e.code==='EEXIST'?'服务锁或目标已存在，未覆盖。':'操作失败。请检查配置、资源、权限和输入路径。');process.exitCode=1;
});
module.exports={offline};
