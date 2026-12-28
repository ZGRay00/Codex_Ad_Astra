'use strict';
// Minimal synthetic host for the real selector, health and write guards in VM.
module.exports = function fixture(thread, extra = {}) {
  const footer = { querySelector: () => ({}) };
  const root = { closest: () => ({}), querySelector: () => footer };
  const editor = { getClientRects: () => [1], closest: sel => sel.includes('ComposerLayoutRoot') ? root : null };
  return {
    URL, location:{href:'app://-/' + (thread ? 'local/'+thread : 'index.html')},
    HTMLElement:{prototype:{showPopover(){}}}, MutationObserver:true, ResizeObserver:true, CSS:{supports:()=>true},
    document:{body:{},readyState:'complete',getElementById:() => Boolean(extra.__codexPrism),
      querySelectorAll:sel=>sel.includes('.ProseMirror')?[editor]:[]},
    ...extra,
  };
};
