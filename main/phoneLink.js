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
    syncRulesOnSave: c.syncRulesOnSave !== false,
    autoSync: normalizeAutoSync(c.autoSync)
  };
}

/** 自动同步时间列表：支持数组或 "07:30, 12:30" 文本，去重、排序、忽略非法项，统一 HH:MM。 */
function normalizeSyncTimes(input) {
  const arr = Array.isArray(input) ? input : String(input == null ? '' : input).split(/[,，;；\s]+/);
  const out = [];
  for (const item of arr) {
    const raw = String(item == null ? '' : item).trim().replace(/：/g, ':').replace(/\./g, ':');
    const m = /^(\d{1,2}):(\d{1,2})$/.exec(raw);
    if (!m) continue;
    const h = Number(m[1]);
    const mi = Number(m[2]);
    if (!(h >= 0 && h <= 23 && mi >= 0 && mi <= 59)) continue;
    const t = pad2(h) + ':' + pad2(mi);
    if (!out.includes(t)) out.push(t);
  }
  out.sort();
  return out;
}

/** 解析设置页输入的时间文本，同时返回非法项便于保存时提示。 */
function parseSyncTimesInput(text) {
  const arr = String(text == null ? '' : text).split(/[,，;；\s]+/).filter(Boolean);
  const invalid = [];
  for (const item of arr) {
    const raw = String(item).trim().replace(/：/g, ':').replace(/\./g, ':');
    const m = /^(\d{1,2}):(\d{1,2})$/.exec(raw);
    if (!m) { invalid.push(item); continue; }
    const h = Number(m[1]);
    const mi = Number(m[2]);
    if (!(h >= 0 && h <= 23 && mi >= 0 && mi <= 59)) invalid.push(item);
  }
  return { times: normalizeSyncTimes(arr), invalid };
}

function normalizeAutoSync(raw) {
  const a = raw && typeof raw === 'object' ? raw : {};
  const wallpaper = a.wallpaper === 'push' ? 'push' : (a.wallpaper === 'off' ? 'off' : 'pull');
  return {
    enabled: !!a.enabled,
    times: normalizeSyncTimes(a.times),
    rules: a.rules !== false,
    wallpaper,
    report: !!a.report
  };
}

/** 当前时刻（HH:MM）命中的自动同步时间点（空数组表示没到点）。 */
function dueAutoSyncTimes(times, date) {
  const d = date instanceof Date ? date : new Date();
  const cur = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  return normalizeSyncTimes(times).filter(t => t === cur);
}

/** 手机当前锁定是否属于手机侧发起（电脑应跟随进入遮罩）；电脑自己下发的 pc 锁不回头触发。 */
function shouldFollowPhoneLock(opts) {
  const o = opts || {};
  if (!o.enabled || !o.lockPcWithPhone) return false;
  if (!o.locked) return false;
  if (o.phoneLockedByPc) return false;
  const src = (o.phoneStatus && o.phoneStatus.lockSource) || '';
  if (src === 'pc') return false;
  return true;
}

/** 电脑进入锁屏后是否向手机下发锁定；手机已自行锁定时不覆盖，手机已是 pc 锁时接管归属（adopt）。 */
function decidePcLockPush(opts) {
  const o = opts || {};
  if (o.phoneForcedLock) return { push: false, reason: 'following_phone' };
  if (!o.reachable) return { push: false, reason: 'unreachable' };
  const st = o.phoneStatus || {};
  if (st.locked) {
    if (st.lockSource === 'pc') return { push: false, reason: 'already_pc_locked', adopt: true };
    return { push: false, reason: 'phone_self_locked' };
  }
  return { push: true, reason: '' };
}

/** 电脑解锁后是否回收手机上的联动锁（只解除电脑自己下发的 pc 来源锁）。 */
function decidePcUnlockPush(opts) {
  const o = opts || {};
  if (!o.phoneLockedByPc) return { push: false, reason: 'not_owned' };
  return { push: true, reason: '' };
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
      reason: String(o.reason || '电脑端 FocusLocker 联动锁定'),
      source: o.source === 'remote' ? 'remote' : 'pc'
    };
    if (o.force) body.force = true;
    return this.request('POST', API_PREFIX + '/lock', body, 3500);
  }

  /** 解锁手机：默认带 onlySource=pc 守卫，只解除电脑联动下发的锁定，不动手机自己的锁。 */
  unlockPhone(opts) {
    const o = opts || {};
    const body = {};
    if (o.onlySource !== false) body.onlySource = String(o.onlySource || 'pc');
    return this.request('POST', API_PREFIX + '/unlock', body, 3500);
  }

  fetchWallpaper(timeoutMs) { return this.request('GET', API_PREFIX + '/wallpaper', null, timeoutMs || 12000); }

  pushWallpaper(payload, timeoutMs) { return this.request('POST', API_PREFIX + '/wallpaper', payload || {}, timeoutMs || 20000); }

  fetchReport(daysOrQuery, timeoutMs) {
    const q = typeof daysOrQuery === 'string'
      ? daysOrQuery.replace(/^\?/, '')
      : ('days=' + Math.max(1, parseInt(daysOrQuery, 10) || 7));
    return this.request('GET', API_PREFIX + '/report?' + q, null, timeoutMs || 15000);
  }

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
      lockSource: (this.phoneStatus && this.phoneStatus.lockSource) || '',
      outOfPlan: !!(this.phoneStatus && this.phoneStatus.locked && this.phoneStatus.outOfPlan),
      lockedByPc: !!(this.phoneStatus && this.phoneStatus.locked && this.phoneStatus.lockSource === 'pc'),
      phone: this.phoneStatus,
      lastError: this.lastError,
      lastSyncAt: this.lastSyncAt,
      lastRulesSync: this.lastRulesSync,
      autoSync: this.cfg.autoSync,
      settings: { ...this.cfg }
    };
  }
}

module.exports = {
  PhoneLink,
  normalizePhoneConfig,
  normalizeAutoSync,
  normalizeSyncTimes,
  parseSyncTimesInput,
  dueAutoSyncTimes,
  shouldFollowPhoneLock,
  decidePcLockPush,
  decidePcUnlockPush,
  pcRangesToPhoneRules,
  phoneRulesToPcRanges,
  minutesToHHMM,
  parseHHMM,
  DEFAULT_PORT
};
