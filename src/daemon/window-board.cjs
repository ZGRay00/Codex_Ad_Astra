'use strict';
// Only the daemon retains correlation keys. Never broadcast file paths, labels,
// prompts, goals, thread/turn IDs, or a snapshot of another window's telemetry.
const endings = new Set(['completed','failed','interrupted']);
function createBoard() {
  const boot = require('node:crypto').randomUUID();
  let serial = 0, sequence = 0;
  const seen = new Set();
  function clear(entry) { entry.board = null; }
  function observe(entry, data, now = Date.now()) {
    entry.number ??= ++serial;
    const t = data.turnState, m = data.mission, prev = entry.board;
    const good = Boolean(data.threadId && t?.turnId && t.confirmed && t.live);
    const recent = good && t.freshUntilMs >= now;
    const key = good ? JSON.stringify([data.threadId, t.turnId]) : null;
    const state = good && (endings.has(t.status) || t.status === 'inProgress') ? t.status : 'unknown';
    const blocked = ['blocked','budgetLimited','usageLimited','paused'].includes(m?.goal?.status);
    const row = { number:entry.number, status:blocked && recent && state==='inProgress' ? 'blocked' : state,
      total:m?.plan?.length || 0, done:m?.plan?.filter(p=>p.status==='completed').length || 0,
      parallel:m?.plan?.filter(p=>p.status==='inProgress').length || 0, agents:m?.agents?.length || 0 };
    entry.board = {key, state, row, until:t?.freshUntilMs, observed:now};
    if(recent && prev?.key===key && prev.state==='inProgress' && prev.until>=prev.observed &&
        now>=prev.observed && now-prev.observed<=45000 && endings.has(state) && !seen.has(key)) {
      seen.add(key); if(seen.size>256) seen.delete(seen.values().next().value);
      entry.board.signal={seq:`${boot}:${++sequence}`,at:now,status:state};
    } else if(prev?.key===key && state===prev.state) entry.board.signal=prev.signal;
  }
  function snapshot(entries, self, now = Date.now()) {
    const rows=[];
    for (const entry of entries) {
      const b=entry.board;
      if(!b || entry.session.closed || now-b.observed>45000) continue;
      const status=['inProgress','blocked'].includes(b.row.status) && !(b.until>=now) ? 'unknown' : b.row.status;
      const row={...b.row,status,self:entry===self};
      if(b.signal && now-b.signal.at<20000) row.signal=b.signal.seq;
      rows.push(row);
    }
    return rows;
  }
  return {observe,clear,snapshot};
}
module.exports={createBoard};
