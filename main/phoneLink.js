'use strict';

/**
 * 手机联动（局域网）：与 Android 端 FocusLocker 的 LAN API 通信。
 * 协议见 README / 手机端 WebConfigServer：默认端口 18765，请求头 X-LF-Code 携带手机端「连接码」。
 * 所有方法只做 HTTP 与纯数据映射，不直接接触 Electron API，方便单测。
 */

const http = require('http');

const DEFAULT_PORT = 18765;
const API_PREFIX = '/api';

function normalizePhoneConfig(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const port = parseInt(c.port, 10);
  return {
    enabled: !!c.enabled,
    host: String(c.host || '').trim(),
    port: Number.isFinite(port) && port > 0 && port <= 65535 ? port : DEFAULT_PORT,
    code: String(c.code || '').trim(),
    lockPhoneWithPc: c.lockPhoneWithPc !== false,
    lockPcWithPhone: c.lockPcWithPhone !== false,
    syncRulesOnSave: c.syncRulesOnSave !== false
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function minutesToHHMM(m) {
  const v = ((Math.round(Number(m) || 0) % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(v / 60))}:${pad2(v % 60)}`;
}

function parseHHMM(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s == null ? '' : s).trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
  return h * 60 + mi;
}

/**
 * 电脑端 timeRanges（{start,end} 或归一化后的 {startMin,endMin}）→ 手机端 ScheduleRule JSON 数组。
 * 映射规则：每天生效（dm=127）、一般模式（normal）、启用；不支持跨零点，结束必须晚于开始。
 */
function pcRangesToPhoneRules(ranges) {
  const out = [];
  const seen = new Set();
  (Array.isArray(ranges) ? ranges : []).forEach((r) => {
    const s = r && r.startMin != null ? Number(r.startMin) : parseHHMM(r && r.start);
    const e = r && r.endMin != null ? Number(r.endMin) : parseHHMM(r && r.end);
    if (s == null || e == null || !Number.isFinite(s) || !Number.isFinite(e) || e <= s) return;
    const key = `${s}-${e}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      id: 'pc_' + s + '_' + e,
      h: Math.floor(s / 60),
      m: s % 60,
      eh: Math.floor(e / 60),
      em: e % 60,
      dur: e - s,
      mode: 'normal',
      en: true,
      slot: '',
      dm: 127
    });
  });
  return out;
}

/**
 * 手机端 ScheduleRule 数组 → 电脑端 timeRanges（{start,end,startMin,endMin,mode}）。
 * 仅收录「每天生效（dm=127）、未指定日期、已启用、不跨零点」的规则；去重并按开始时间排序。
 */
function phoneRulesToPcRanges(rules) {
  const out = [];
  const seen = new Set();
  (Array.isArray(rules) ? rules : []).forEach((r) => {
    if (!r || r.en === false) return;
    if (r.date) return;
    const dm = r.dm == null ? 127 : Number(r.dm);
    if (dm !== 127) return;
    const h = Number(r.h);
    const m = Number(r.m);
    const eh = Number(r.eh);
    const em = Number(r.em);
    if (!(h >= 0 && h <= 23 && m >= 0 && m <= 59)) return;
    if (!(eh >= 0 && eh <= 23 && em >= 0 && em <= 59)) return;
    const s = h * 60 + m;
    const e = eh * 60 + em;
    if (e <= s) return;
    const key = `${s}-${e}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      start: minutesToHHMM(s),
      end: minutesToHHMM(e),
      startMin: s,
      endMin: e,
      mode: r.mode === 'strict' ? 'strict' : 'normal'
    });
  });
  out.sort((a, b) => a.startMin - b.startMin);
  return out;
}

class PhoneLink {
  constructor(opts) {
    this.cfg = normalizePhoneConfig(opts);
    this.reachable = false;
    this.phoneStatus = null;
    this.lastError = '';
    this.lastSyncAt = 0;
    this.lastRulesSync = null;
    this.pollTimer = null;
    this._inflight = false;
    this._listeners = [];
    this.onPhoneStatus = null; // (locked, phoneStatus, meta) => void
  }

  updateConfig(opts) {
    this.cfg = normalizePhoneConfig(opts);
    if (!this.cfg.enabled || !this.cfg.host) {
      this.reachable = false;
      this.phoneStatus = null;
      this.lastError = '';
    }
  }

  onStatus(fn) {
    if (typeof fn === 'function') this._listeners.push(fn);
  }

  _emit(status) {
    for (const fn of this._listeners) {
      try { fn(status); } catch (e) { /* ignore listener errors */ }
    }
    if (this.onStatus) {
      try { this.onStatus(status); } catch (e) { /* ignore */ }
    }
  }

  request(method, apiPath, bodyObj, timeoutMs = 3000) {
    return new Promise((resolve) => {
      const cfg = this.cfg;
      if (!cfg.host) {
        resolve({ ok: false, error: '未填写手机 IP' });
        return;
      }
      const payload = bodyObj == null ? null : Buffer.from(JSON.stringify(bodyObj), 'utf-8');
      const headers = { Accept: 'application/json', 'X-LF-Code': cfg.code || '' };
      if (payload) {
        headers['Content-Type'] = 'application/json; charset=utf-8';
        headers['Content-Length'] = payload.length;
      }
      let settled = false;
      const done = (r) => { if (!settled) { settled = true; resolve(r); } };
      const req = http.request({
        host: cfg.host,
        port: cfg.port,
        path: apiPath,
        method,
        headers,
        timeout: timeoutMs
      }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf-8');
          let json = null;
          try { json = JSON.parse(text); } catch (e) { /* 非 JSON 响应 */ }
          if (res.statusCode >= 200 && res.statusCode < 300) {
            done({ ok: true, status: res.statusCode, json, text });
          } else {
            done({ ok: false, status: res.statusCode, json, text, error: (json && (json.err || json.error)) || ('HTTP ' + res.statusCode) });
          }
        });
      });
      req.on('timeout', () => {
        try { req.destroy(new Error('timeout')); } catch (e) { /* ignore */ }
        done({ ok: false, error: '连接超时', timeout: true });
      });
      req.on('error', (err) => done({ ok: false, error: (err && err.message) || String(err) }));
      if (payload) req.write(payload);
      req.end();
    });
  }

  ping(timeoutMs) { return this.request('GET', API_PREFIX + '/ping', null, timeoutMs || 1500); }

  fetchStatus(timeoutMs) { return this.request('GET', API_PREFIX + '/status', null, timeoutMs || 2500); }

  lockPhone(opts) {
    const o = opts || {};
    const body = {
      minutes: Math.max(0, Math.min(1440, parseInt(o.minutes, 10) || 0)),
      mode: o.mode === 'strict' ? 'strict' : 'normal',
      reason: String(o.reason || '电脑端 FocusLocker 联动锁定')
    };
    return this.request('POST', API_PREFIX + '/lock', body, 3500);
  }

  unlockPhone() { return this.request('POST', API_PREFIX + '/unlock', {}, 3500); }

  fetchRules() { return this.request('GET', API_PREFIX + '/rules', null, 3500); }

  pushRules(rules) { return this.request('POST', API_PREFIX + '/rules', { rules }, 3500); }

  /** 把电脑端时段推送到手机（覆盖手机端规则，豁免应用不变）。 */
  async pushPcRanges(timeRanges) {
    const rules = pcRangesToPhoneRules(timeRanges);
    if (!rules.length) return { ok: false, error: '电脑端没有有效的锁屏时段可同步' };
    const r = await this.pushRules(rules);
    if (r.ok) this.lastRulesSync = { at: Date.now(), direction: 'pc->phone', count: rules.length };
    return r;
  }

  /** 从手机拉取规则并转换为电脑端可用的 timeRanges。 */
  async pullPhoneRanges() {
    const r = await this.fetchRules();
    if (!r.ok) return r;
    const rules = (r.json && Array.isArray(r.json.rules)) ? r.json.rules : [];
    return { ok: true, ranges: phoneRulesToPcRanges(rules), rawRules: rules };
  }

  startPolling(intervalMs) {
    this.stopPolling();
    const ms = Math.max(1000, parseInt(intervalMs, 10) || 3000);
    this.pollOnce();
    this.pollTimer = setInterval(() => { this.pollOnce(); }, ms);
  }

  stopPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async pollOnce() {
    if (this._inflight) return;
    this._inflight = true;
    try {
      if (!this.cfg.enabled || !this.cfg.host) {
        const changed = this.reachable || !!this.phoneStatus;
        this.reachable = false;
        this.phoneStatus = null;
        if (changed) this._emit(this.getSnapshot());
        return;
      }
      const prevLocked = !!(this.phoneStatus && this.phoneStatus.locked);
      const wasReachable = this.reachable;
      const r = await this.fetchStatus();
      this.reachable = !!r.ok;
      this.lastError = r.ok ? '' : (r.error || '');
      this.phoneStatus = r.ok && r.json ? r.json : null;
      if (this.reachable) this.lastSyncAt = Date.now();
      const nowLocked = !!(this.phoneStatus && this.phoneStatus.locked);
      if (r.ok || wasReachable) this._emit(this.getSnapshot());
      if (this.onPhoneStatus && (wasReachable !== this.reachable || prevLocked !== nowLocked)) {
        try { this.onPhoneStatus(nowLocked, this.phoneStatus, { prevLocked, wasReachable }); } catch (e) { /* ignore */ }
      }
    } finally {
      this._inflight = false;
    }
  }

  getSnapshot() {
    return {
      enabled: this.cfg.enabled,
      configured: !!(this.cfg.host && this.cfg.code),
      host: this.cfg.host,
      port: this.cfg.port,
      reachable: this.reachable,
      locked: !!(this.phoneStatus && this.phoneStatus.locked),
      phone: this.phoneStatus,
      lastError: this.lastError,
      lastSyncAt: this.lastSyncAt,
      lastRulesSync: this.lastRulesSync,
      settings: { ...this.cfg }
    };
  }
}

module.exports = {
  PhoneLink,
  normalizePhoneConfig,
  pcRangesToPhoneRules,
  phoneRulesToPcRanges,
  minutesToHHMM,
  parseHHMM,
  DEFAULT_PORT
};
