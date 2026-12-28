/* Modified 2026-12-28 for Astra R10.1 from WSdzy/codex-prism @ 602c653; GPL-3.0-only. See NOTICE. */
'use strict';

// Modified on 2026-12-08 for Codex Prism from Obsidian Prism `src/cdp/transport.cjs`
// Upstream Copyright (C) 2026 RMvdesi (https://github.com/RMvdesi/obsidian-prism), GPL-3.0-only.
// Modification: restricted eligible target filter to Codex Desktop `app://-/` main renderer
// and enforced strict CDP domain allowlist (`Page.*`, `Runtime.*`, `Target.*`, `Browser.close`).

const ALLOWED_CDP_METHOD_RE = /^(?:Page|Runtime|Target)\.[A-Za-z0-9_]+$|^Browser\.close$/;

function assertAllowedCdpMethod(method) {
  if (typeof method !== 'string' || !ALLOWED_CDP_METHOD_RE.test(method)) {
    throw new Error(`Disallowed CDP method blocked by allowlist: ${String(method)}`);
  }
}

// Preserve upstream's domain validator for API compatibility. Actual sends are narrower.
const USED_METHODS = new Set(['Runtime.enable', 'Runtime.addBinding', 'Runtime.removeBinding',
  'Runtime.evaluate', 'Page.bringToFront']);
function validSocket(value, port, kind = 'page', id) {
  try {
    const u = new URL(value);
    const parts = u.pathname.split('/');
    return u.protocol === 'ws:' && u.hostname === '127.0.0.1' && !u.username && !u.password &&
      !u.search && !u.hash && !!u.port && (port == null || Number(u.port) === Number(port)) &&
      parts.length === 4 && parts[1] === 'devtools' && parts[2] === kind &&
      /^[a-z0-9_-]+$/i.test(parts[3]) && (id == null || parts[3] === id);
  } catch { return false; }
}
function isEligibleCodexTarget(target, port) {
  if (target?.type !== 'page' || !validSocket(target.webSocketDebuggerUrl, port, 'page', target.id)) return false;
  try {
    const u = new URL(target.url);
    if (u.username || u.password || u.port) return false;
    if (u.protocol === 'codex-frame:' && u.host === 'prod') return /^\/desktop-frame\/(?:index\.html)?$/.test(u.pathname);
    return u.protocol === 'app:' && u.host === '-' && /^\/(?:index\.html|(?:local|thread|threads|c|conversation)\/[a-f0-9-]{36})?$/i.test(u.pathname);
  } catch { return false; }
}

async function listCodexPages(port) {
  const res = await fetch(`http://127.0.0.1:${Number(port)}/json/list`, {
    redirect: 'error', signal: AbortSignal.timeout(2000),
  });
  if (!res.ok) return [];
  const targets = await res.json();
  return Array.isArray(targets) ? targets.filter(t => t.id && isEligibleCodexTarget(t, port)) : [];
}

async function getBrowserVersion(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${Number(port)}/json/version`, {
      redirect: 'error', signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

class CdpSession {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;
    this.onClose = null;
    this.listeners = new Map();

    ws.addEventListener('message', (evt) => {
      let msg;
      try {
        msg = JSON.parse(evt.data);
      } catch {
        return;
      }
      if (msg.method) {
        for (const cb of this.listeners.get(msg.method) || []) {
          try {
            cb(msg.params);
          } catch {}
        }
        return;
      }
      const p = msg.id && this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    });

    const markClosed = (reason) => {
      if (this.closed) return;
      this.closed = true;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error(reason || 'CDP connection closed'));
      }
      this.pending.clear();
      if (typeof this.onClose === 'function') {
        try {
          this.onClose();
        } catch {}
      }
    };
    ws.addEventListener('close', () => markClosed('CDP connection closed'));
    ws.addEventListener('error', () => markClosed('CDP socket error'));
  }

  static connect(wsUrl, timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
      if (!validSocket(wsUrl)) return reject(new Error('Expected local CDP page socket'));
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {}
        reject(new Error('CDP connect timeout'));
      }, timeoutMs);
      if (timer && typeof timer.unref === 'function') timer.unref();
      ws.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve(new CdpSession(ws));
        },
        { once: true }
      );
      ws.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new Error('CDP connect failed'));
        },
        { once: true }
      );
    });
  }

  send(method, params = {}, timeoutMs = 5000) {
    assertAllowedCdpMethod(method);
    if (!USED_METHODS.has(method)) throw new Error('Unused CDP method blocked: ' + method);
    if (this.closed) return Promise.reject(new Error('CDP connection closed'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timeout`));
      }, timeoutMs);
      if (timer && typeof timer.unref === 'function') timer.unref();
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  on(method, callback) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(callback);
  }

  async evaluate(expression, awaitPromise = false, timeoutMs = 5000) {
    const res = await this.send(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise },
      timeoutMs
    );
    if (res && res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res && res.result ? res.result.value : undefined;
  }

  close() {
    if (!this.closed) {
      try {
        this.ws.close();
      } catch {}
    }
  }
}

module.exports = {
  validSocket,
  ALLOWED_CDP_METHOD_RE,
  assertAllowedCdpMethod,
  isEligibleCodexTarget,
  listCodexPages,
  getBrowserVersion,
  CdpSession,
};
