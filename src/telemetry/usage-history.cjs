'use strict';

// Keep the renderer independent of the size of the rollout directory. Calendar
// boundaries are local dates, not fixed 24h arithmetic (in particular at DST).
const dateKey = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map(n => String(n).padStart(2, '0')).join('-');
function bucket(date) {
  return { start: dateKey(date), tokens: 0, input: 0, output: 0, cached: 0 };
}
function buildHistory(projects, partial = false, now = Date.now()) {
  const today = new Date(now);
  const at = offset => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, 12);
  const mon = (today.getDay() + 6) % 7;
  const days = Array.from({ length: 14 }, (_, i) => bucket(at(i - 13)));
  const weeks = Array.from({ length: 12 }, (_, i) => bucket(at((i - 11) * 7 - mon)));
  const months = Array.from({ length: 12 }, (_, i) => bucket(new Date(today.getFullYear(), today.getMonth() + i - 11, 1, 12)));
  const dayMap = new Map(days.map(d => [d.start, d]));
  const weekMap = new Map();
  for (let i = -77 - mon; i <= 0; i++) weekMap.set(dateKey(at(i)), weeks[Math.floor((77 + mon + i) / 7)]);
  const monthMap = new Map(months.map(m => [m.start.slice(0, 7), m]));
  const end = dateKey(today);
  for (const project of projects) {
    for (const day in project.days) {
      if (day > end || day < months[0].start) continue;
      const row = project.days[day];
      for (const dest of [dayMap.get(day), weekMap.get(day), monthMap.get(day.slice(0, 7))]) {
        if (!dest) continue;
        for (const key of ['tokens', 'input', 'output', 'cached']) dest[key] += row[key];
      }
    }
  }
  return { days, weeks, months, partial };
}

// This second cache is *not* the selected-file LRU. Retain only a projection
// of the published aggregate; never hold a mission WeakMap key, quota, token
// snapshot, or text. Stat every cycle to detect deletion/replacement. Bound both
// file count and aggregate complexity, including adversarial many-model files.
const MAX_FILES = 4096, MAX_ROWS = 65536, BATCH = 16;
function match(meta, stat) {
  return meta && stat.isFile() && meta.size === stat.size && meta.birthtimeMs === stat.birthtimeMs &&
    meta.ino === stat.ino && meta.dev === stat.dev && meta.ctimeMs === stat.ctimeMs && meta.mtimeMs === stat.mtimeMs;
}
function createArchiveIndex(read) {
  const index = new Map();
  let rows = 0;
  function drop(file) {
    rows -= index.get(file)?.rows || 0;
    index.delete(file);
  }
  return async function collect(paths, accept) {
    const fs = require('node:fs/promises');
    const eligible = new Set(paths.slice(0, MAX_FILES));
    for (const file of index.keys()) if (!eligible.has(file)) drop(file);
    let budget = 64 * 1024 ** 2, attempts = 0, incomplete = paths.length > MAX_FILES, retry = false;
    const start = performance.now();
    const files = [...eligible];
    // Process new candidates before retrying transient failures, so even a
    // busy first batch cannot starve the rest of the archive.
    files.sort((a, b) => Number(Boolean(index.get(a)?.retryAt)) - Number(Boolean(index.get(b)?.retryAt)));
    for (const file of files) {
      let entry = index.get(file);
      try {
        const stat = await fs.stat(file);
        if (match(entry, stat) && entry.retryAt > Date.now()) { incomplete = retry = true; continue; }
        if (!match(entry, stat) || entry.retryAt || (entry.need && rows + entry.need <= MAX_ROWS)) {
          if (!stat.isFile() || stat.size === 0 || stat.size > 32 * 1024 ** 2) { drop(file); incomplete = true; continue; }
          if (attempts >= BATCH || stat.size > budget || (attempts && performance.now() - start > 2000)) {
            incomplete = retry = true; continue;
          }
          drop(file);
          attempts++; budget -= stat.size;
          const result = await read(file);
          if (!result || result.mtime !== stat.mtimeMs || !match(stat, await fs.stat(file))) {
            const invalid = !result && read.invalid?.(file, stat);
            index.set(file, { ...stat, rows: 0, retryAt: invalid ? 0 : Date.now() + 5000 });
            if (!invalid) retry = true;
            incomplete = true; continue;
          }
          const { session, project, days } = result.data;
          const cost = [...days.values()].reduce((n, d) => n + 1 + Object.keys(d.models).length, 0);
          if (rows + cost > MAX_ROWS || !session || session.length > 128 || project.label.length > 512) {
            index.set(file, { ...stat, rows: 0, need: rows + cost > MAX_ROWS ? cost : 0 }); incomplete = true; continue;
          }
          rows += cost;
          entry = { ...stat, rows: cost, result: { mtime: result.mtime, data: { session, project, days } } };
          index.set(file, entry);
        }
        if (!entry.result || !accept(file, entry.result)) incomplete = true;
      } catch { drop(file); incomplete = retry = true; }
    }
    // A later entry can shrink or disappear *after* an earlier capacity miss.
    // Signal a second pass only when a deferred entry can actually fit.
    if (incomplete && !retry) for (const entry of index.values()) {
      if (entry.need && entry.need + rows <= MAX_ROWS) { retry=true; break; }
    }
    return { incomplete, retry };
  };
}
module.exports = { buildHistory, createArchiveIndex };
