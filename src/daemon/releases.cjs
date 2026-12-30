'use strict';
// One check per installation, not per window. Never fetch assets or run an installer.
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const pkg = require('../../package.json');
const current = 'v' + pkg.version;
const api = 'https://api.github.com/repos/ZGRay00/Codex_Ad_Astra/releases/latest';
const day = 86400000;
const stable = v => typeof v === 'string' && /^v(?:0|[1-9]\d{0,7})(?:\.(?:0|[1-9]\d{0,7})){2}$/.test(v);
function newer(tag, base = current) {
  if (!stable(tag) || !stable(base)) return false;
  const a = tag.slice(1).split('.').map(Number), b = base.slice(1).split('.').map(Number);
  const i = a.findIndex((n, i) => n !== b[i]);
  return i !== -1 && a[i] > b[i];
}
function summary(release) {
  const tag = release?.tag_name;
  if (!stable(tag) || release.draft !== false || release.prerelease !== false || !Array.isArray(release.assets)) throw Error('Not a stable release');
  const asset = name => release.assets.some(a => a?.name === name && a.state === 'uploaded' && a.size > 0);
  const notes = typeof release.body === 'string' ? release.body.replace(/[\u0000-\u0009\u000b-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,1200) : '';
  return {tag, notes, delta:asset(`Prism-Astra-${current}-to-${tag}-delta.zip`),
    tools:asset(`Prism-Astra-${tag}-tools.zip`), full:asset(`Prism-Astra-${tag}-update.zip`)};
}
async function latest(signal, request = fetch) {
  const response = await request(api, {signal, redirect:'error', credentials:'omit',
    headers:{Accept:'application/vnd.github+json','User-Agent':'Codex-Prism-Astra'}});
  if (!response.ok) throw Error('Release unavailable');
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > 512 * 1024) throw Error('Oversized release');
    chunks.push(chunk);
  }
  return summary(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}
function createReleases(dir, {now = Date.now, request} = {}) {
  const file = path.join(dir, '.prism-releases.json');
  const state = {auto:true, frequent:false, ignored:null, attempted:0, checked:0, release:null};
  let pending, stopped = false, unsaved = false, manualAt = -Infinity;
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > 16384) throw Error('Invalid cache');
    const saved = JSON.parse(fs.readFileSync(file,'utf8'));
    state.auto = saved.auto === true;
    state.frequent = saved.frequent === true;
    if (stable(saved.ignored)) state.ignored = saved.ignored;
    // A delta advertised for the old build is not applicable after upgrading.
    if (saved.version === current) {
      for (const k of ['attempted','checked']) if (Number.isSafeInteger(saved[k]) && saved[k] > 0 && saved[k] <= now()) state[k] = saved[k];
      const r = saved.release;
      if (stable(r?.tag) && typeof r.notes === 'string') state.release = {tag:r.tag, notes:r.notes.slice(0,1200), delta:r.delta === true, tools:r.tools === true, full:r.full === true};
    }
  } catch (err) {
    if (err.code !== 'ENOENT') { state.auto = false; unsaved = true; }
  }
  function save() {
    const tmp = file + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify({version:current,...state}), {flag:'wx', mode:0o600});
      fs.renameSync(tmp,file);
      unsaved = false;
    } catch { unsaved = true; try { fs.unlinkSync(tmp); } catch {} }
  }
  function check(manual = false) {
    if (stopped || pending) return pending?.promise;
    const time = now();
    const interval = state.frequent ? 15 * 60_000 : day;
    if (manual ? time - manualAt < 10000 : !state.auto || (state.attempted && time >= state.attempted && time - state.attempted < interval)) return;
    if (manual) manualAt = time;
    state.attempted = time;
    save();
    const controller = new AbortController();
    pending = {controller, manual};
    pending.promise = latest(AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), request)
      .then(release => {
        if (controller.signal.aborted) return;
        state.release = release;
        state.checked = time;
      }).catch(() => { /* Keep the last successful result and its timestamp. */ })
      .finally(() => { pending = null; if (!stopped) save(); });
    return pending.promise;
  }
  function action(msg) {
    if (stopped) return;
    if (msg.op === 'check') return check(true);
    if (msg.op === 'auto' && typeof msg.value === 'boolean' && state.auto !== msg.value) {
      state.auto = msg.value;
      if (!state.auto && pending && !pending.manual) pending.controller.abort();
    } else if (msg.op === 'frequent' && state.auto && typeof msg.value === 'boolean' && state.frequent !== msg.value) {
      state.frequent = msg.value;
    } else if (msg.op === 'ignore' && typeof msg.value === 'boolean' && msg.tag === state.release?.tag && newer(msg.tag)) {
      state.ignored = msg.value ? msg.tag : null;
    } else return;
    save();
  }
  function view() {
    const {auto, release, checked, attempted} = state;
    return {auto, frequent:state.frequent, checked, custom:pkg.prismCustom === true, busy:!!pending, cooldown:now() - manualAt < 10000, failed:!pending && attempted > checked, unsaved,
      available:newer(release?.tag) ? release : null, ignored:!!release && release.tag === state.ignored};
  }
  return {check, action, view, stop(){ stopped = true; pending?.controller.abort(); }};
}
module.exports = {createReleases, newer, latest};
