'use strict';
const fs = require('node:fs');
const path = require('node:path');
function available(configPath) {
  for (const flag of ['.prism-maint.lock', '.prism-maint.pending']) {
    if (fs.lstatSync(path.join(path.dirname(configPath), flag), { throwIfNoEntry:false })) {
      throw Object.assign(new Error('Prism maintenance in progress or recovery required'), { code:'EMAINTENANCE' });
    }
  }
}
function acquire(configPath) {
  available(configPath);
  const file = path.join(path.dirname(configPath), '.daemon.pid');
  const owned = `${process.pid}\n`;
  const fd = fs.openSync(file, 'wx', 0o600);
  try { fs.writeFileSync(fd, owned); } finally { fs.closeSync(fd); }
  let active = true;
  function release() {
    if (!active) return;
    active = false;
    process.off('exit',release);
    try { if (fs.readFileSync(file,'utf8') === owned) fs.unlinkSync(file); } catch {}
  }
  try { available(configPath); } catch (error) { release(); throw error; }
  process.once('exit',release);
  return release;
}
module.exports={available,acquire};
