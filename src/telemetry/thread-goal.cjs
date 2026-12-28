'use strict';
const fs = require('node:fs');
const path = require('node:path');
const statuses = new Map([['active','active'], ['complete','complete'], ['paused','paused'],
  ['blocked','blocked'], ['usage_limited','usageLimited'], ['budget_limited','budgetLimited']]);

// A goal belongs to the thread, not to the last turn. Never copy its text into
// the shared rollout cache or query goals for an unselected window.
function withThreadGoal(dir, threadId, mission) {
  if (typeof threadId !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(threadId) ||
      (mission && mission.threadId !== threadId)) return null;
  const file = path.join(path.dirname(dir), 'goals_1.sqlite');
  let db, row;
  // Older schemas may not enforce a unique thread key. Do not guess which
  // objective is live if more than one candidate exists.
  const withoutGoal = () => {
    if (!mission?.plan?.length && !mission?.agents?.length) return null;
    const { goal, goalId, ...plan } = mission;
    return plan;
  };
  try {
    if (!fs.lstatSync(file).isFile()) return withoutGoal();
  } catch (error) { return error.code === 'ENOENT' ? mission : withoutGoal(); }
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(file, { readOnly: true, timeout: 20 });
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF');
    // Don't estimate time from created_at: paused time and prior turns count
    // differently. Only read the optional explicit counter, if present.
    const timed = db.prepare("SELECT 1 FROM pragma_table_info('thread_goals') WHERE name = 'time_used_seconds'").get();
    const counter = timed ? `CASE WHEN typeof(time_used_seconds)='integer' AND time_used_seconds BETWEEN 0 AND 8640000000000 THEN time_used_seconds END` : 'NULL';
    const rows = db.prepare(`SELECT ${counter} AS used,
      CASE WHEN length(CAST(goal_id AS BLOB)) <= 128 AND instr(goal_id, char(0))=0 THEN goal_id END AS goal_id,
      CASE WHEN length(CAST(status AS BLOB)) <= 32 AND instr(status, char(0))=0 THEN status END AS status,
      CASE WHEN length(CAST(objective AS BLOB)) <= 16384 AND length(objective) BETWEEN 1 AND 4096
        AND instr(objective, char(0))=0 THEN objective END AS objective
      FROM thread_goals WHERE thread_id = ? LIMIT 2`).all(threadId);
    if (rows.length === 1) row = rows[0];
  } catch {
    // An existing but busy or incompatible database cannot confirm old log data.
    row = null;
  } finally { db?.close(); }
  const status = statuses.get(row?.status);
  const objective = typeof row?.objective === 'string' && row.objective.replace(/[\x00-\x1f\x7f]+/g, ' ').trim();
  if (!status || !objective || typeof row.goal_id !== 'string' || !/^[\w.:-]{1,128}$/.test(row.goal_id)) {
    return withoutGoal();
  }
  const goal = { objective, status, ...(Number.isSafeInteger(row.used) && { timeUsedSeconds: row.used }) };
  return mission ? { ...mission, goal } : { threadId, goalId: row.goal_id, goal, plan: [] };
}
module.exports = { withThreadGoal };
