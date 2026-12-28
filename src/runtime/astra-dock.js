// The task list is a sibling of the editable surface, never a child of ProseMirror.
// The only persisted UI state is the Studio configuration. No task text in storage.
(function (G) {
  'use strict';
  const statuses = ['completed', 'inProgress', 'pending'];
  const labels = {
    'zh-CN': ['任务进度', '已完成', '进行中', '待处理', '当前目标', '已达成', '已暂停', '已阻塞', '用量受限', '预算受限'],
    en: ['Tasks', 'done', 'active', 'pending', 'Goal', 'Reached', 'Paused', 'Blocked', 'Usage limited', 'Budget limited'],
  };
  const goals = ['active', 'complete', 'paused', 'blocked', 'usageLimited', 'budgetLimited'];
  const agentStates = ['pendingInit', 'running', 'interrupted', 'completed', 'errored', 'shutdown', 'notFound', 'started', 'unknown'];
  const actions = ['spawnAgent', 'sendInput', 'resumeAgent', 'wait', 'closeAgent', 'started', 'interacted', 'interrupted'];
  const terms = {
    'zh-CN': {
      agents: '子代理', single: '代理', current: '当前', parallel: '并行', elapsed: '本轮用时', used: '目标累计',
      completed: '本轮已完成', failed: '本轮失败', interrupted: '本轮中止',
      states: ['初始化中', '运行中', '已中止', '已完成', '失败', '已关闭', '未找到', '已启动', '状态未知'],
      activity: ['创建', '发送输入', '恢复', '等待', '关闭', '启动', '交互', '中止'],
    },
    en: {
      agents: 'Agents', single: 'Agent', current: 'Current', parallel: 'Parallel', elapsed: 'Turn elapsed', used: 'Goal time',
      completed: 'Turn complete', failed: 'Turn failed', interrupted: 'Turn stopped',
      states: ['Initializing', 'Running', 'Interrupted', 'Completed', 'Failed', 'Closed', 'Not found', 'Started', 'Unknown'],
      activity: ['Spawn', 'Send input', 'Resume', 'Wait', 'Close', 'Start', 'Interact', 'Interrupt'],
    },
  };
  function duration(ms) {
    const seconds = Math.floor(ms / 1000);
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map(n => String(n).padStart(2, '0')).join(':');
  }
  function element(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = 'ax-' + cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function icon(path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('aria-hidden', 'true');
    const stroke = document.createElementNS(svg.namespaceURI, 'path');
    stroke.setAttribute('d', path);
    svg.append(stroke);
    return svg;
  }
  function makePanel() {
    const box = element('details', 'mission');
    box.setAttribute('data-cx-prism-ignore', '1');
    const head = element('summary');
    const title = element('b'), stats = element('span', 'stats'), count = element('strong');
    const track = element('span', 'track');
    track.setAttribute('aria-hidden', 'true');
    const body = element('div', 'body'), list = element('ol'), goal = element('div', 'objective');
    const tag = element('span', 'tag');
    const checklist = 'M2 4l1.5 1.5L7 2M2 10l1.5 1.5L7 8M3 16h2M10 4h8M10 10h8M10 16h8';
    const target = 'M10 1v5M10 14v5M1 10h5M14 10h5M2 10a8 8 0 1 1 16 0 8 8 0 1 1-16 0';
    const symbol = icon(checklist);
    const phase = element('span', 'phase'), percent = element('span', 'percent'), clock = element('span', 'elapsed');
    const crew = element('div', 'agents');
    head.append(symbol, title, tag, phase, stats, clock, track, percent, count, icon('M5 8l5 5 5-5'));
    body.append(list, crew, goal);
    box.append(head, body);
    const preferences = new Map(); // keys and booleans only; keep a bounded per-window history
    let key = '', fingerprint = '';
    head.addEventListener('click', e => {
      if (e.defaultPrevented) return;
      e.preventDefault();
      box.open = !box.open;
      preferences.delete(key);
      preferences.set(key, box.open);
      if (preferences.size > 64) preferences.delete(preferences.keys().next().value);
    });
    let timer, clockStamp = '';
    function resetClock() {
      clockStamp = '';
      if (timer != null) G.clearTimeout(timer);
      timer = null;
      clock.hidden = true;
      clock.textContent = '';
      clock.removeAttribute('aria-label');
    }
    function showClock(turn, text) {
      const stamp = JSON.stringify([turn, text]);
      if (clockStamp === stamp) return;
      resetClock();
      clockStamp = stamp;
      if (!turn) return;
      function draw(value) {
        clock.hidden = false;
        clock.textContent = duration(value);
        clock.setAttribute('aria-label', text + ' ' + clock.textContent);
      }
      if (['completed', 'failed', 'interrupted'].includes(turn.status)) {
        if (Number.isSafeInteger(turn.durationMs) && turn.durationMs >= 0) draw(turn.durationMs);
        return;
      }
      const { startedAtMs, freshUntilMs } = turn;
      if (turn.status !== 'inProgress' || !turn.confirmed || !turn.live || !Number.isSafeInteger(startedAtMs) ||
          startedAtMs < 0 || !Number.isSafeInteger(freshUntilMs)) return;
      function tick() {
        const now = Date.now();
        if (!box.isConnected || now < startedAtMs || now >= freshUntilMs) return resetClock();
        draw(now - startedAtMs);
        timer = G.setTimeout(tick, Math.min(1000 - (now - startedAtMs) % 1000, freshUntilMs - now));
      }
      tick();
    }
    // Reflow can hide the current row in a short window. Follow it only if
    // the user has not deliberately scrolled away to inspect other rows.
    let followed = '', pinned = true;
    function reveal() {
      const active = list.querySelector('.ax-inProgress');
      if (!active || !box.open || !body.clientHeight || !pinned) return;
      const top = active.offsetTop, height = Math.min(active.offsetHeight, body.clientHeight);
      if (top < body.scrollTop || top + height > body.scrollTop + body.clientHeight)
        body.scrollTop = Math.max(0, top - (body.clientHeight - height) / 2);
    }
    const resize = G.ResizeObserver && new G.ResizeObserver(reveal);
    body.addEventListener('scroll', () => {
      const active = list.querySelector('.ax-inProgress');
      if (active && box.open) pinned = active.offsetTop + active.offsetHeight > body.scrollTop && active.offsetTop < body.scrollTop + body.clientHeight;
    });
    function clear() {
      resize?.disconnect(); followed = ''; pinned = true;
      resetClock();
      if (key) {
        box.remove();
        list.replaceChildren();
        crew.replaceChildren();
        goal.replaceChildren();
        key = fingerprint = '';
      }
    }
    function sync(anchor, tel, lang, mode) {
      const m = tel.mission, plan = m?.plan;
      const g = m?.goal;
      const validGoal = typeof g?.objective === 'string' && g.objective.trim() && goals.includes(g.status);
      const agents = m?.agents ?? [];
      const hasPlan = Array.isArray(plan) && plan.length > 0;
      const standalone = !hasPlan && !agents.length;
      const owner = standalone ? m?.goalId : m?.turnId;
      if (mode === 'off' || !anchor?.isConnected || !tel.threadId || m?.threadId !== tel.threadId ||
          typeof owner !== 'string' || !owner || !Array.isArray(plan) || plan.length > 64 || (standalone && !validGoal) ||
          !Array.isArray(agents) || agents.length > 16 || !agents.every(a => agentStates.includes(a?.status) && actions.includes(a.activity)) ||
          !plan.every(p => typeof p?.step === 'string' && p.step.trim() && p.step.length <= 512 && statuses.includes(p.status))) return clear();
      if (box.nextElementSibling !== anchor) anchor.before(box);
      const dict = labels[lang], text = terms[lang];
      const turn = !standalone && tel.turnState?.turnId === m.turnId ? tel.turnState : null;
      const terminal = ['completed', 'failed', 'interrupted'].includes(turn?.status) ? turn.status : null;
      showClock(turn, text.elapsed);
      const stamp = JSON.stringify([lang, m, terminal]);
      if (stamp === fingerprint) return;
      fingerprint = stamp;
      const totals = statuses.map(s => plan.filter(p => p.status === s).length);
      const goalStatus = validGoal && (g.status === 'active' ? dict[2] : dict[4 + goals.indexOf(g.status)]);
      const limited = validGoal && !['active', 'complete'].includes(g.status);
      const done = standalone ? g.status === 'complete' : !limited && totals[0] === plan.length &&
        agents.every(a => a.status === 'completed') && (!terminal || terminal === 'completed');
      const newKey = JSON.stringify([tel.threadId, standalone, owner, done]);
      const changed = newKey !== key;
      if (changed) {
        key = newKey;
        box.open = preferences.get(key) ?? !done;
      }
      symbol.firstChild.setAttribute('d', standalone ? target : checklist);
      count.className = standalone ? 'ax-' + g.status : '';
      title.textContent = standalone ? dict[4] : hasPlan ? dict[0] : text.agents;
      tag.textContent = standalone ? 'GOAL' : hasPlan ? 'TASK LOG' : 'CREW';
      list.hidden = track.hidden = percent.hidden = !hasPlan;
      percent.textContent = hasPlan ? `${Math.floor(100 * totals[0] / plan.length)}%` : '';
      const current = plan.flatMap((p,i) => p.status === 'inProgress' ? [i+1] : []);
      const details = [];
      if (current.length) details.push(current.length === 1 ? `${text.current} #${current[0]}` : `${text.parallel} ×${current.length}`);
      if (totals[2]) details.push(`${totals[2]} ${dict[3]}`);
      if (hasPlan && agents.length) details.push(`${text.agents} ×${agents.length}`);
      stats.textContent = details.join(' · ');
      stats.hidden = !details.length;
      phase.textContent = terminal && terminal !== 'completed' ? text[terminal] :
        !standalone && limited ? goalStatus : terminal ? text[terminal] : '';
      phase.hidden = !phase.textContent;
      phase.className = 'ax-phase' + (limited || (terminal && terminal !== 'completed') ? ' ax-alert' : '');
      count.textContent = standalone ? goalStatus : hasPlan ? `${totals[0]}/${plan.length}` : String(agents.length);
      head.setAttribute('aria-label', [title, count, percent, phase, stats].map(n => n.textContent).filter(Boolean).join(' · '));
      track.replaceChildren();
      if (plan.length <= 16) {
        for (const p of plan) track.append(element('i', p.status));
      } else {
        for (const [i, total] of totals.entries()) {
          if (!total) continue;
          const part = element('i', statuses[i]);
          part.style.flex = String(total);
          track.append(part);
        }
      }
      const scroll = body.scrollTop;
      list.replaceChildren();
      for (const [i,p] of plan.entries()) {
        const row = element('li', p.status);
        const marker = element('i');
        const state = dict[statuses.indexOf(p.status) + 1];
        marker.setAttribute('role', 'img');
        marker.setAttribute('aria-label', state);
        if (p.status === 'completed') marker.append(icon('M3 10l4 4 10-10'));
        row.append(marker, element('span', null, p.step));
        if (p.status === 'inProgress') {
          if (current.length === 1) row.setAttribute('aria-current', 'step');
          row.append(element('small', null, `${current.length > 1 ? text.parallel : text.current} #${i+1}`));
        }
        list.append(row);
      }
      crew.replaceChildren();
      crew.hidden = !agents.length;
      if (agents.length) {
        const group = element('ul');
        group.setAttribute('aria-label', text.agents);
        for (const [i,a] of agents.entries()) {
          const row = element('li', a.status);
          row.append(element('span', null, `${text.single} ${i+1}`),
            element('span', 'activity', text.activity[actions.indexOf(a.activity)]),
            element('small', null, text.states[agentStates.indexOf(a.status)]));
          group.append(row);
        }
        crew.append(group);
      }
      goal.replaceChildren();
      goal.hidden = !validGoal;
      if (!goal.hidden) {
        if (!standalone) goal.append(icon(target));
        if (!standalone) goal.append(element('b', null, dict[4] + (g.status === 'active' ? '' : ' · ' + goalStatus)));
        const objective = element('span', null, g.objective);
        if (Number.isSafeInteger(g.timeUsedSeconds) && g.timeUsedSeconds >= 0)
          objective.append(element('small', 'used', `${text.used} ${duration(g.timeUsedSeconds * 1000)}`));
        goal.append(objective);
      }
      const nextFollow = current.join(',');
      if (changed || followed !== nextFollow) pinned = true;
      followed = nextFollow;
      body.scrollTop = changed ? 0 : scroll;
      resize?.observe(body);
      reveal();
    }
    return { sync, clear, missing: () => Boolean(key && !box.isConnected) };
  }
  function makeMeter(button) {
    const slots = ['five', 'week', 'cache', 'total', 'context'].map((name, i) => {
      const slot = element('span', name), caption = element('span'), value = element('b');
      slot.append(icon([
        'M2 10a8 8 0 1 1 16 0 8 8 0 1 1-16 0M10 5v5l4 2',
        'M3 4h14v13H3zM3 8h14M6 2v4M14 2v4',
        'M3 5a7 3 0 1 1 14 0 7 3 0 1 1-14 0v10a7 3 0 0 0 14 0V5M3 10a7 3 0 0 0 14 0',
        'M1 10h4l3-7 4 14 3-7h4',
        'M8 2a8 8 0 1 0 10 10H8zM11 2a7 7 0 0 1 7 7h-7z',
      ][i]), caption, value);
      return { slot, caption, value };
    });
    const vial = element('span', 'vial');
    vial.setAttribute('aria-hidden', 'true');
    button.replaceChildren(...slots.map(v => v.slot), vial);
    function render(t, lang, fmt, remaining, hit) {
      const words = lang === 'zh-CN' ? ['5h 剩余', '7d 剩余', '上次缓存命中', '会话', '上下文剩余'] :
        ['5h left', '7d left', 'Last cache hit', 'Session', 'Context left'];
      const pct = value => Number.isFinite(value) ? `${Math.floor(Math.max(0, Math.min(100, value)))}%` : '—';
      const left = used => Number.isFinite(used) ? pct(100 - used) : '—';
      const values = [left(t.primaryUsedPct), left(t.secondaryUsedPct), pct(hit),
        t.available && Number.isFinite(t.sessionTotalTokens) ? fmt(t.sessionTotalTokens) + ' tok' : '—', pct(remaining)];
      for (const [i, n] of slots.entries()) {
        n.caption.textContent = words[i];
        n.value.textContent = values[i];
      }
      vial.style.setProperty('--level', remaining == null ? '0%' : pct(100 - remaining));
      vial.title = (lang === 'zh-CN' ? '水位：上下文已用 ' : 'Vial: context used ') + pct(remaining == null ? null : 100 - remaining);
      button.title = [...words.map((w,i) => w + ' ' + values[i]), vial.title].join(' · ');
      button.setAttribute('aria-label', button.title);
    }
    return { render };
  }
  G.__cxAstraDock = { makeMeter, makePanel };
})(globalThis);
