'use strict';
// R15. The graph is closed: configuration selects known nodes, never a file name.
const {sanitizeConfig}=require('../config/schema.cjs');
const scripts=Object.freeze([
  'motion-engine','vial-core','ripple-core','ripple-host','smooth-caret','dual-mascot-rig',
  'astra-studio','astra-skin','astra-sky','astra-meter','astra-dock','astra-usage',
  'astra-capsule','astra-flow','astra-organizer','astra-workbench','codex-prism-client',
]);
const slots=Object.freeze({
  'astra-flow':['focus','drafts','reading','images'],
  'astra-workbench':['library','outline','prompts','fleet'],
});
const RUNTIME_SCRIPT_ORDER=Object.freeze([...scripts,...Object.values(slots).flat().map(n=>'astra-'+n)].map(n=>n+'.js'));
function plan(config) {
  const c=sanitizeConfig(config);
  const astra=c.workspaceSkin==='astra', deck=astra && c.astraDeck==='on';
  const flags={};
  for (const [owner,parts] of Object.entries(slots)) for (const part of parts) {
    flags[part]=(owner==='astra-flow'?astra:deck) && c['astra'+part[0].toUpperCase()+part.slice(1)]==='on';
  }
  const flow=slots['astra-flow'].some(k=>flags[k]);
  const usage=deck && c.astraUsage==='on';
  const ripple=!astra && c.rippleMode!=='off';
  const enabled={
    'motion-engine':c.motionLevel!=='off', 'vial-core':c.vialModule!=='off',
    'ripple-core':ripple, 'ripple-host':ripple, 'smooth-caret':c.smoothCaret==='on',
    'dual-mascot-rig':!astra && c.mascot!=='off',
    'astra-studio':astra, 'astra-skin':astra, 'astra-sky':astra && [c.astraOrbit,c.astraGlow,c.astraRipple].includes('on'),
    'astra-meter':astra && c.vialModule!=='off', 'astra-dock':astra && c.astraMission==='on',
    'astra-usage':usage, 'astra-capsule':astra && c.astraCapsule==='on', 'astra-flow':flow,
    'astra-organizer':deck && c.astraOrganizer==='on','astra-workbench':deck,'codex-prism-client':true,
  };
  const runtime=scripts.filter(name=>enabled[name]).map(name=>name+'.js');
  const fragments=Object.keys(flags).filter(k=>flags[k]);
  const styles=['style.css'], hud=[];
  if(astra){
    styles.push('astra-skin.css','astra-studio.css');
    if(enabled['astra-dock'])styles.push('astra-dock.css');
    const ui=['drafts','reading','images'].filter(k=>flags[k]);
    if(ui.length)styles.push('astra-flow.css',...ui.map(k=>'astra-'+k+'.css'));
    if(flags.reading)styles.push('astra-actions.css','astra-paper.css');
    hud.push('astra-hud.css');
    if(usage)hud.push('astra-usage.css');
    if(deck)hud.push('astra-workbench.css');
  }
  return {astra,deck,usage,flags,runtime,fragments,styles,hud};
}
// Lexical fragments share the owner's lifetime and closures. Fail closed on
// missing/repeated markers. Only trusted sources in the static graph are linked.
function link(name,source,pieces){
  const owner=name.slice(0,-3);
  if(!Object.hasOwn(slots,owner))return source;
  const required=new Set(slots[owner]);
  const out=source.replace(/\/\*@module:([a-z]+)\*\//g,(_,part)=>{
    if(!required.delete(part))throw Error('Unknown module slot in '+name);
    return pieces.get(part)||'';
  });
  if(required.size)throw Error('Missing module slot in '+name);
  return out;
}
module.exports={plan,link,RUNTIME_SCRIPT_ORDER};
