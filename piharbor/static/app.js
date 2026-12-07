// PiHarbor UI — vanilla JS, no build step.
/* global Terminal, FitAddon */

// ---------------------------------------------------------------- helpers
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('piharbor.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('piharbor.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};

const ICONS = {
  terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>',
  radar: '<path d="M19.07 4.93A10 10 0 1 0 22 12"/><path d="M16.24 7.76A6 6 0 1 0 18 12"/><circle cx="12" cy="12" r="1.6"/><path d="M12 12l6.5-6.5"/>',
  play: '<polygon points="7 4 19 12 7 20 7 4"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  restart: '<path d="M3 12a9 9 0 0 1 15.36-6.36L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.36 6.36L3 16"/><path d="M3 21v-5h5"/>',
  search: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  power: '<path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  star: '<polygon points="12 2.5 15 8.6 21.6 9.5 16.8 14.2 18 20.8 12 17.6 6 20.8 7.2 14.2 2.4 9.5 9 8.6 12 2.5"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
  cpu: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/>',
  thermo: '<path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/>',
  disk: '<line x1="22" y1="12" x2="2" y2="12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" y1="16" x2="6.01" y2="16"/><line x1="10" y1="16" x2="10.01" y2="16"/>',
  memory: '<rect x="2" y="7" width="20" height="10" rx="1.5"/><path d="M6 7v4M10 7v4M14 7v4M18 7v4M2 17v3M22 17v3"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  branch: '<line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="M21 2l-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  box: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
  locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><line x1="12" y1="1" x2="12" y2="4"/><line x1="12" y1="20" x2="12" y2="23"/><line x1="1" y1="12" x2="4" y2="12"/><line x1="20" y1="12" x2="23" y2="12"/>',
  layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  plug: '<path d="M12 22v-5"/><path d="M9 8V2M15 8V2"/><path d="M18 8v5a6 6 0 0 1-12 0V8z"/>',
  wifi: '<path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/>',
  alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  chevron: '<polyline points="6 9 12 15 18 9"/>',
  info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
};
const I = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24">${ICONS[n] || ''}</svg>`;

async function api(method, path, body) {
  const opts = { method, headers: {} };
  if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const r = await fetch(path, opts);
  let data = null;
  try { data = await r.json(); } catch { /* not json */ }
  if (!r.ok) {
    const e = new Error((data && data.error) || `HTTP ${r.status}`);
    e.code = data && data.code; e.status = r.status;
    if (r.status === 401 && e.code === 'unauthorized') showUnauthorized();
    throw e;
  }
  return data;
}

const fmtBytes = (b) => {
  if (b == null) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; let n = b;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n >= 100 || i === 0 ? 0 : 1)} ${u[i]}`;
};
const fmtUptime = (s) => {
  if (s == null) return '—';
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};
const ago = (t) => {
  if (!t) return 'never';
  const s = Math.max(0, Date.now() / 1000 - t);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
};
const dur = (a, b) => {
  if (!a) return '';
  const s = Math.max(0, (b || Date.now() / 1000) - a);
  return s < 60 ? `${s.toFixed(s < 10 ? 1 : 0)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
};
const meterCls = (pct, warn, bad) => (pct >= bad ? 'bad' : pct >= warn ? 'warn' : '');

function toast(msg, level = 'ok', ms = 3600) {
  const el = document.createElement('div');
  el.className = `toast ${level}`;
  el.innerHTML = `${I(level === 'error' ? 'alert' : level === 'info' ? 'info' : 'check')}<div>${esc(msg)}</div>`;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), level === 'error' ? ms + 2500 : ms);
}

async function withBusy(btn, fn) {
  const html = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = `<span class="spinner"></span>${btn.dataset.busy ? ' ' + esc(btn.dataset.busy) : ''}`; }
  try { return await fn(); } finally { if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = html; } }
}

// ---------------------------------------------------------------- modal
function modal({ title, body, actions = [], wide = false, onOpen }) {
  return new Promise((resolve) => {
    const root = $('#modal-root');
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog">
      <div class="modal-head"><h2>${title}</h2><button class="icon-btn" data-x>${I('x')}</button></div>
      <div class="modal-body">${body}</div>
      ${actions.length ? `<div class="modal-foot">${actions.map((a, i) => `<button class="btn ${a.cls || ''}" data-i="${i}" ${a.style ? `style="${a.style}"` : ''}>${a.label}</button>`).join('')}</div>` : ''}
    </div>`;
    const close = (v) => { bg.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => {
      if (e.key === 'Escape') close(null);
      if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') {
        const primary = actions.findIndex((a) => (a.cls || '').includes('primary'));
        if (primary >= 0) { e.preventDefault(); bg.querySelector(`[data-i="${primary}"]`).click(); }
      }
    };
    document.addEventListener('keydown', onKey);
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(null); });
    bg.querySelector('[data-x]').onclick = () => close(null);
    actions.forEach((a, i) => {
      bg.querySelector(`[data-i="${i}"]`).onclick = async (e) => {
        if (!a.run) return close(a.value ?? i);
        const btn = e.currentTarget;
        try {
          const v = await withBusy(btn, () => a.run(bg));
          if (v !== false) close(v === undefined ? true : v);
        } catch (err) {
          const box = bg.querySelector('.modal-err');
          if (box) { box.textContent = err.message; box.classList.remove('hidden'); } else toast(err.message, 'error');
        }
      };
    });
    root.appendChild(bg);
    const first = bg.querySelector('input:not([type=checkbox]), textarea, select');
    if (first) setTimeout(() => first.focus(), 30);
    if (onOpen) onOpen(bg, close);
  });
}
const confirmBox = (title, text, label = 'Confirm', danger = false) => modal({
  title, body: `<p>${text}</p>`,
  actions: [{ label: 'Cancel', value: false }, { label, cls: danger ? 'danger' : 'primary', value: true }],
});

function popMenu(anchor, items) {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = items.map((it, i) => `<button data-i="${i}">${it.icon ? I(it.icon) : ''}<span>${esc(it.label)}${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span></button>`).join('');
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  m.style.top = `${Math.min(r.bottom + 6, innerHeight - m.offsetHeight - 10)}px`;
  m.style.left = `${Math.min(r.left, innerWidth - m.offsetWidth - 10)}px`;
  m.onclick = (e) => { const b = e.target.closest('button'); if (b) { m.remove(); items[+b.dataset.i].run(); } };
  setTimeout(() => document.addEventListener('mousedown', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off); } }), 0);
}

// ---------------------------------------------------------------- state
const S = {
  devices: [], candidates: [], scan: {}, settings: {}, networks: [], vncviewer: null, platform: '', version: '',
  sel: store.get('sel', null), tab: store.get('tab', 'overview'),
  ov: {}, svc: {}, docker: {}, pl: {}, terms: {}, vnc: {}, logs: null, timers: {},
};
const dev = (id = S.sel) => S.devices.find((d) => d.id === id);
const isWin = () => S.platform.startsWith('win');
const isMac = () => S.platform === 'darwin';
const launcher = () => (isWin() ? 'run.bat' : './run.sh');
const termApp = () => (isWin() ? 'Windows Terminal' : isMac() ? 'Terminal' : 'terminal app');

function upsertDevice(d) {
  const i = S.devices.findIndex((x) => x.id === d.id);
  if (i >= 0) S.devices[i] = d; else S.devices.push(d);
}

async function refreshState() {
  const st = await api('GET', '/api/state');
  Object.assign(S, {
    devices: st.devices, candidates: st.candidates, scan: st.scan, settings: st.settings,
    networks: st.networks, vncviewer: st.vncviewer, platform: st.platform, version: st.version,
  });
  if (!dev(S.sel)) S.sel = S.devices[0] ? S.devices[0].id : null;
}

function showUnauthorized() {
  if ($('#unauth')) return;
  $('#main').innerHTML = `<div class="welcome" id="unauth"><h1>Session expired</h1>
    <p>This window isn't signed in to PiHarbor. Close it and start PiHarbor again (${launcher()}), or open the link PiHarbor printed when it started.</p></div>`;
}

// ---------------------------------------------------------------- events socket
let evSocketOpened = false;
function connectEvents() {
  const ws = new WebSocket(`ws://${location.host}/ws/events`);
  ws.onopen = async () => {
    if (evSocketOpened) { try { await refreshState(); renderAll(); } catch { /* ignore */ } }
    evSocketOpened = true;
  };
  ws.onmessage = (m) => { try { onEvent(JSON.parse(m.data)); } catch (e) { console.error(e); } };
  ws.onclose = () => setTimeout(connectEvents, 1500);
}

function onEvent(ev) {
  switch (ev.type) {
    case 'device': {
      const before = dev(ev.device.id);
      upsertDevice(ev.device);
      renderSidebar();
      if (ev.device.id === S.sel) {
        renderHead();
        if (before && !before.online && ev.device.online && ['overview', 'services'].includes(S.tab)) showTab(S.tab);
      }
      break;
    }
    case 'devices':
      S.devices = ev.devices;
      if (!dev(S.sel)) S.sel = S.devices[0] ? S.devices[0].id : null;
      renderAll();
      break;
    case 'scan_progress': S.scan = { ...S.scan, ...ev }; renderScan(); break;
    case 'scan_result':
      S.candidates = ev.candidates; S.scan = ev.scan;
      renderSidebar();
      if (!S.sel) renderMain();
      break;
    case 'run_update': onRunUpdate(ev.run); break;
    case 'run_log': onRunLog(ev); break;
    case 'toast': toast(ev.message, ev.level || 'info'); break;
    default: break;
  }
}

// ---------------------------------------------------------------- sidebar
function renderAll() { renderSidebar(); renderMain(); }

function renderSidebar() {
  $('#version').textContent = S.version ? `v${S.version}` : '';
  $('#btn-app-settings').innerHTML = I('sliders');
  const list = $('#device-list');
  list.innerHTML = S.devices.length ? S.devices.map((d) => {
    const dot = d.locating ? 'busy' : d.online ? 'on' : 'off';
    const sub = d.locating ? 'locating…' : (d.last_ip || 'unknown');
    return `<div class="dev-item ${d.id === S.sel ? 'active' : ''}" data-dev="${d.id}">
      <span class="dot ${dot}"></span>
      <div style="min-width:0"><div class="name">${esc(d.name)}</div><div class="sub">${esc(sub)}</div></div>
      ${d.connected ? `<span class="faint" title="SSH session open">${I('plug')}</span>` : ''}
    </div>`;
  }).join('') : '<div class="empty-side">None yet — add one from the scan below.</div>';

  const btn = $('#btn-scan');
  btn.innerHTML = S.scan.running ? '<span class="spinner"></span> Scanning' : `${I('radar')} Scan`;
  btn.disabled = !!S.scan.running;
  renderScan();

  const cl = $('#candidate-list');
  if (!S.candidates.length) {
    cl.innerHTML = `<div class="empty-side">${S.scan.running ? 'Looking around…' : S.scan.last ? 'No SSH devices found. Is the Pi powered and on the same network?' : 'Scan to find Pis on your network.'}</div>`;
  } else {
    cl.innerHTML = S.candidates.map((c, i) => {
      const saved = c.matched_device && dev(c.matched_device);
      return `<div class="cand ${i === 0 && c.score >= 60 && !saved ? 'top' : ''}">
        <div class="cand-row"><span class="ip">${esc(c.ip)}</span>
          ${saved ? `<span class="badge saved">${esc(saved.name)}</span>` : `<button class="btn btn-xs ${c.is_pi_mac || i === 0 ? 'primary' : ''}" data-add="${esc(c.ip)}">${I('plus')} Add</button>`}
        </div>
        ${c.hostname ? `<div class="host">${esc(c.hostname)}</div>` : ''}
        <div class="badges">
          ${c.is_pi_mac ? '<span class="badge pi">Raspberry Pi</span>' : ''}
          ${c.ssh_port ? `<span class="badge ok">SSH${c.ssh_port !== 22 ? ' :' + c.ssh_port : ''}</span>` : '<span class="badge">no SSH</span>'}
          ${c.vnc_ports.length ? `<span class="badge ok">VNC</span>` : ''}
          ${c.mac ? `<span class="badge mono" title="MAC">${esc(c.mac)}</span>` : ''}
        </div>
      </div>`;
    }).join('');
  }
  $('#net-info').innerHTML = S.networks.map((n) => `${esc(n.network)} · ${esc(n.iface)}`).join('<br>');
}

function renderScan() {
  const box = $('#scan-progress');
  const sc = S.scan || {};
  box.classList.toggle('on', !!sc.running);
  if (!sc.running) return;
  const pct = sc.total ? Math.round((sc.done / sc.total) * 100) : 4;
  const label = sc.phase === 'identify' ? 'Identifying devices…' : sc.phase === 'sweep' ? `Sweeping ${sc.done || 0}/${sc.total || '…'} addresses` : 'Starting…';
  box.innerHTML = `<div class="bar"><i style="width:${sc.phase === 'identify' ? 92 : pct * 0.9}%"></i></div><div class="lbl">${label}</div>`;
  const big = $('#welcome-scan');
  if (big) big.innerHTML = box.innerHTML;
}

async function startScan() {
  S.scan = { ...S.scan, running: true, phase: 'start' };
  renderSidebar();
  if (!S.sel) renderMain();
  try { await api('POST', '/api/scan'); } catch (e) { toast(e.message, 'error'); }
}

// ---------------------------------------------------------------- add a device
async function addDevice(ip) {
  const c = S.candidates.find((x) => x.ip === ip) || { ip, ssh_port: 22 };
  let key = c.fingerprint ? { fingerprint: c.fingerprint, type: (c.host_key || '').split(' ')[0] } : null;
  if (!key) {
    try { key = await api('GET', `/api/hostkey?ip=${encodeURIComponent(ip)}&port=${c.ssh_port || 22}`); }
    catch (e) { toast(`${ip}: ${e.message}`, 'error'); return; }
  }
  const guessName = c.hostname ? c.hostname.replace(/\.local$|\.lan$|\.home$/i, '') : 'Raspberry Pi';
  const res = await modal({
    title: `Add ${esc(ip)}`,
    body: `<div class="form">
      <div class="grid2">
        <label class="field"><span>Name</span><input type="text" id="f-name" value="${esc(guessName)}"></label>
        <label class="field"><span>SSH user on the Pi</span><input type="text" id="f-user" value="pi" spellcheck="false"></label>
      </div>
      <div class="grid2">
        <label class="field"><span>SSH port</span><input type="number" id="f-port" value="${c.ssh_port || 22}"></label>
        <label class="field"><span>Shortcut alias</span><input type="text" id="f-alias" value="${S.devices.length ? 'pi' + (S.devices.length + 1) : 'pi'}" spellcheck="false"></label>
      </div>
      <div class="hint">The alias goes into your ~/.ssh/config and is kept pointed at the Pi's current IP, so <span class="mono">ssh ${S.devices.length ? 'pi' + (S.devices.length + 1) : 'pi'}</span> and VS Code Remote-SSH just work.</div>
      <div class="field"><span>SSH host key (${esc(key.type || 'unknown')}) — PiHarbor recognises the Pi by this, not by its IP</span>
        <div class="fp">${esc(key.fingerprint)}</div>
        <div class="hint">To double-check on the Pi: <span class="mono">ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub</span></div>
      </div>
      <div class="banner red hidden modal-err"></div>
    </div>`,
    actions: [{ label: 'Cancel', value: null }, {
      label: 'Trust & add', cls: 'primary',
      run: async (m) => api('POST', '/api/devices', {
        ip, fingerprint: key.fingerprint, mac: c.mac || '', hostname: c.hostname || '',
        name: $('#f-name', m).value, user: $('#f-user', m).value.trim(),
        ssh_port: +$('#f-port', m).value || 22, ssh_alias: $('#f-alias', m).value.trim(),
      }),
    }],
  });
  if (!res || res === true) return;
  upsertDevice(res.device);
  S.candidates.forEach((x) => { if (x.ip === ip || (x.fingerprint && x.fingerprint === key.fingerprint)) x.matched_device = res.device.id; });
  S.sel = res.device.id; store.set('sel', S.sel);
  S.tab = 'overview';
  renderAll();
  if (res.auth === 'auth_required') await promptLogin(res.device, true);
  else if (res.auth === 'error') toast(res.message, 'error');
  else toast(`Added ${res.device.name} — key login works.`);
}

async function promptLogin(d, firstTime = false) {
  const ok = await modal({
    title: `Log in to ${esc(d.name)}`,
    body: `<div class="form">
      <p>${firstTime ? "Your SSH key isn't on this Pi yet." : 'Key login was refused.'} Enter the password for <span class="mono">${esc(d.user)}@${esc(d.last_ip)}</span>.</p>
      <label class="field"><span>Password</span><input type="password" id="f-pw" autocomplete="off"></label>
      <label class="check"><input type="checkbox" id="f-key" checked><span>Install my SSH key on the Pi so I never type this again <span class="hint">(creates ~/.ssh/id_ed25519 if you don't have one)</span></span></label>
      <div class="hint">The password is used once and kept in memory only — never written to disk.</div>
      <div class="banner red hidden modal-err"></div>
    </div>`,
    actions: [{ label: 'Cancel', value: false }, {
      label: 'Log in', cls: 'primary',
      run: async (m) => {
        const password = $('#f-pw', m).value;
        if (!password) throw new Error('Enter the password');
        if ($('#f-key', m).checked) {
          const r = await api('POST', `/api/devices/${d.id}/setup-key`, { password });
          toast(r.message);
          upsertDevice(r.device);
        } else {
          upsertDevice(await api('POST', `/api/devices/${d.id}/connect`, { password }));
          toast('Logged in');
        }
        return true;
      },
    }],
  });
  if (ok) { renderSidebar(); renderHead(); showTab(S.tab); }
  return ok;
}

// Shared error rendering inside a pane. Returns true if handled.
function paneError(el, e, retry) {
  const d = dev();
  let html;
  if (e.code === 'auth_required') {
    html = `<div class="empty">${I('key')}<h3>Login needed</h3><div>${esc(e.message)}</div>
      <button class="btn primary" data-act="login">${I('key')} Log in</button></div>`;
  } else if (e.code === 'offline') {
    html = `<div class="empty">${I('wifi')}<h3>Can't reach ${esc(d ? d.name : 'the Pi')}</h3><div class="muted">${esc(e.message)}</div>
      <div class="actions-row"><button class="btn primary" data-act="locate">${I('locate')} Find it again</button><button class="btn" data-retry>${I('refresh')} Retry</button></div></div>`;
  } else if (e.code === 'hostkey_mismatch') {
    html = `<div class="empty">${I('shield')}<h3>Host key doesn't match</h3><div class="muted" style="max-width:520px">${esc(e.message)}</div>
      <div class="actions-row"><button class="btn" data-act="retrust">${I('shield')} Re-trust…</button><button class="btn" data-retry>${I('refresh')} Retry</button></div></div>`;
  } else {
    html = `<div class="empty">${I('alert')}<h3>Something went wrong</h3><div class="muted">${esc(e.message)}</div><button class="btn" data-retry>${I('refresh')} Retry</button></div>`;
  }
  el.innerHTML = html;
  const r = el.querySelector('[data-retry]');
  if (r && retry) r.onclick = retry;
}

// ---------------------------------------------------------------- main area
function renderMain() {
  const m = $('#main');
  const d = dev();
  if (!d) {
    m.dataset.dev = '';
    m.innerHTML = welcomeHTML();
    renderScan();
    return;
  }
  if (m.dataset.dev !== d.id) {
    closeLogs();
    m.dataset.dev = d.id;
    m.innerHTML = `<header class="devhead" id="devhead"></header>
      <nav class="tabs" id="tabs"></nav>
      <div class="panes">
        <section class="pane" data-pane="overview" id="p-overview"></section>
        <section class="pane flush" data-pane="terminal" id="p-terminal"></section>
        <section class="pane flush" data-pane="display" id="p-display"></section>
        <section class="pane flush" data-pane="services" id="p-services"></section>
        <section class="pane flush" data-pane="pipelines" id="p-pipelines"></section>
        <section class="pane" data-pane="settings" id="p-settings"></section>
      </div>`;
  }
  renderHead();
  showTab(S.tab);
}

function welcomeHTML() {
  const top = S.candidates.filter((c) => !c.matched_device).slice(0, 4);
  return `<div class="welcome">
    <div class="logo" style="width:46px;height:46px;font-size:30px;border-radius:13px">π</div>
    <h1>Let's find your Pi</h1>
    <p>PiHarbor sweeps your network and picks out Raspberry Pis by their network chip, name and SSH server.
       Once added, it recognises the Pi by its SSH host key — so it finds it again whatever IP the router hands out.</p>
    <div><button class="btn primary" data-act="scan" ${S.scan.running ? 'disabled' : ''}>${S.scan.running ? '<span class="spinner"></span> Scanning…' : I('radar') + ' Scan my network'}</button></div>
    <div id="welcome-scan" class="scan-progress ${S.scan.running ? 'on' : ''}" style="margin:0;max-width:420px"></div>
    <div class="bigcands">${top.map((c, i) => `<div class="card bigcand">
      <div><div class="ip">${esc(c.ip)} ${c.hostname ? `<span class="muted" style="font:500 13px var(--sans)">· ${esc(c.hostname)}</span>` : ''}</div>
        <div class="why">${esc(c.reasons.join(' · '))}</div></div>
      <button class="btn ${i === 0 ? 'primary' : ''}" data-add="${esc(c.ip)}">${I('plus')} ${i === 0 && c.score >= 60 ? 'This is my Pi' : 'Add'}</button>
    </div>`).join('')}</div>
    ${S.scan.last && !S.candidates.length ? `<div class="banner">${I('alert')}<div class="grow">Nothing with SSH turned up. Make sure the Pi is on and SSH is enabled
      (Raspberry Pi Imager → OS customisation → Services → Enable SSH), and that this PC is on the same network.</div></div>` : ''}
  </div>`;
}

function renderHead() {
  const d = dev(); const h = $('#devhead');
  if (!d || !h) return;
  const st = d.locating ? ['busy', 'Locating…'] : d.online ? ['on', d.connected ? 'Connected' : 'Online'] : ['off', d.status_note || 'Offline'];
  h.innerHTML = `<h1>${esc(d.name)}</h1>
    <div class="chips">
      <span class="chip ${st[0]}"><span class="dot ${st[0]}"></span>${esc(st[1])}</span>
      <span class="chip click" data-copy="${esc(d.last_ip)}" title="Copy IP">${I('wifi')}<span class="mono">${esc(d.last_ip || '—')}</span></span>
      <span class="chip click" data-copy="${esc(d.ssh_command)}" title="Copy SSH command">${I('copy')}<span class="mono">${esc(d.ssh_command)}</span></span>
    </div>
    <div class="head-actions">
      <button class="btn btn-sm" data-act="locate" title="Re-discover this Pi's IP">${I('locate')} Find</button>
      <button class="btn btn-sm" data-act="native-ssh">${I('external')} ${termApp()}</button>
      <button class="btn btn-sm" data-act="native-vnc">${I('monitor')} TigerVNC</button>
    </div>`;
}

const TABS = [
  ['overview', 'Overview', 'activity'], ['terminal', 'Terminal', 'terminal'], ['display', 'Display', 'monitor'],
  ['services', 'Services', 'box'], ['pipelines', 'Pipelines', 'layers'], ['settings', 'Settings', 'sliders'],
];

function renderTabs() {
  const d = dev(); const t = $('#tabs');
  if (!t || !d) return;
  const ov = S.ov[d.id] && S.ov[d.id].data;
  t.innerHTML = TABS.map(([k, label, ic]) => {
    let extra = '';
    if (k === 'services' && ov && ov.failed_units) extra = `<span class="count bad">${ov.failed_units} failed</span>`;
    if (k === 'pipelines' && d.pipeline_count) extra = `<span class="count">${d.pipeline_count}</span>`;
    return `<button class="tab ${S.tab === k ? 'active' : ''}" data-tab="${k}">${I(ic)}${label}${extra}</button>`;
  }).join('');
}

function showTab(tab) {
  const d = dev();
  if (!d) return;
  if (S.tab === 'services' && tab !== 'services') closeLogs();
  S.tab = tab; store.set('tab', tab);
  renderTabs();
  $$('.pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === tab));
  clearTimeout(S.timers.ov);
  if (tab === 'overview') loadOverview();
  else if (tab === 'terminal') openTerminalPane(d);
  else if (tab === 'display') renderDisplay(d);
  else if (tab === 'services') loadServices();
  else if (tab === 'pipelines') loadPipelines();
  else if (tab === 'settings') renderSettings(d);
}

// ---------------------------------------------------------------- overview
async function loadOverview() {
  const d = dev(); const p = $('#p-overview');
  if (!d || !p) return;
  const id = d.id;
  if (!S.ov[id]) p.innerHTML = `<div class="empty"><span class="spinner"></span><div>Reading ${esc(d.name)}…</div></div>`;
  else renderOverview();
  try {
    const [data, svcs] = await Promise.all([
      api('GET', `/api/devices/${id}/overview`),
      (d.pinned_services || []).length ? api('GET', `/api/devices/${id}/services`).catch(() => null) : null,
    ]);
    S.ov[id] = { data, at: Date.now() };
    if (svcs) S.svc[id] = { ...(S.svc[id] || {}), list: svcs };
    if (S.sel === id && S.tab === 'overview') { renderOverview(); renderTabs(); }
  } catch (e) {
    if (S.sel === id && S.tab === 'overview') paneError(p, e, loadOverview);
    return;
  }
  clearTimeout(S.timers.ov);
  S.timers.ov = setTimeout(() => { if (S.sel === id && S.tab === 'overview' && !document.hidden) loadOverview(); }, 10000);
}

function stat(icon, label, value, unit, sub, pct, cls) {
  return `<div class="card stat"><div class="k">${I(icon)}${label}</div>
    <div class="v">${value}${unit ? `<small>${unit}</small>` : ''}</div>
    ${pct != null ? `<div class="meter"><i class="${cls || ''}" style="width:${Math.max(2, Math.min(100, pct))}%"></i></div>` : ''}
    <div class="s">${sub || '&nbsp;'}</div></div>`;
}

function renderOverview() {
  const d = dev(); const p = $('#p-overview');
  const o = S.ov[d.id] && S.ov[d.id].data;
  if (!o) return;
  const memUsed = o.mem_total - o.mem_avail; const memPct = (memUsed / o.mem_total) * 100;
  const diskUsed = o.disk_total - o.disk_avail; const diskPct = (diskUsed / o.disk_total) * 100;
  const loadPct = o.load.length ? (o.load[0] / o.ncpu) * 100 : null;
  const temp = o.temp_c;
  const powerOk = !o.throttle_flags.length;
  const nowFlags = o.throttle_flags.filter((f) => f.endsWith('now'));
  const pinned = (S.svc[d.id] && S.svc[d.id].list || []).filter((s) => s.pinned);
  p.innerHTML = `
    ${d.has_password ? `<div class="banner blue">${I('key')}<div class="grow">You're logged in with a password (kept in memory only). Install your SSH key so PiHarbor connects on its own.</div><button class="btn btn-sm" data-act="setup-key">Set up key login</button></div>` : ''}
    ${o.failed_units ? `<div class="banner red">${I('alert')}<div class="grow">${o.failed_units} service${o.failed_units > 1 ? 's have' : ' has'} failed.</div><button class="btn btn-sm" data-act="show-failed">Show</button></div>` : ''}
    ${!o.passwordless_sudo ? `<div class="banner">${I('shield')}<div class="grow">Your Pi user can't use sudo without a password, so start/stop/restart and reboot won't work from here.</div></div>` : ''}
    <div class="stats">
      ${stat('cpu', 'CPU', o.cpu_pct != null ? Math.round(o.cpu_pct) : '—', '%', `load ${o.load.map((x) => x.toFixed(2)).join(' · ')} · ${o.ncpu} cores`, o.cpu_pct, meterCls(o.cpu_pct, 70, 90))}
      ${stat('thermo', 'Temperature', temp != null ? temp.toFixed(1) : '—', '°C', temp == null ? 'no sensor' : temp >= 80 ? 'throttling territory' : temp >= 70 ? 'warm' : 'cool', temp != null ? (temp / 85) * 100 : null, meterCls(temp || 0, 70, 80))}
      ${stat('memory', 'Memory', fmtBytes(memUsed).split(' ')[0], fmtBytes(memUsed).split(' ')[1], `of ${fmtBytes(o.mem_total)}${o.swap_total ? ` · swap ${fmtBytes(o.swap_total - o.swap_free)}` : ''}`, memPct, meterCls(memPct, 80, 92))}
      ${stat('disk', 'Disk /', fmtBytes(diskUsed).split(' ')[0], fmtBytes(diskUsed).split(' ')[1], `of ${fmtBytes(o.disk_total)} · ${fmtBytes(o.disk_avail)} free`, diskPct, meterCls(diskPct, 80, 92))}
      ${stat('clock', 'Uptime', fmtUptime(o.uptime_s), '', loadPct != null ? `load ${Math.round(loadPct)}% of capacity` : '')}
      ${stat('zap', 'Power', powerOk ? 'OK' : nowFlags.length ? 'Throttled' : 'Warning', '', powerOk ? (o.throttled ? 'no under-voltage or throttling' : 'vcgencmd not available') : nowFlags.length ? esc(nowFlags.join(', ')) : 'under-voltage/throttling happened since boot — check the PSU')}
    </div>
    <div class="cols" style="margin-top:16px">
      <div>
        <div class="section-title">System</div>
        <div class="card pad"><dl class="kv">
          <dt>Model</dt><dd>${esc(o.model || '—')}</dd>
          <dt>OS</dt><dd>${esc(o.os || '—')}</dd>
          <dt>Kernel</dt><dd class="mono">${esc(o.kernel)} · ${esc(o.arch)}</dd>
          <dt>Hostname</dt><dd class="mono">${esc(o.hostname)}</dd>
          <dt>Addresses</dt><dd class="mono">${esc(o.ips.join('  ') || d.last_ip)}</dd>
          <dt>Docker</dt><dd>${o.has_docker ? 'installed' : '<span class="faint">not installed</span>'}</dd>
        </dl></div>
        <div class="section-title">Power</div>
        <div class="actions-row">
          <button class="btn" data-act="reboot">${I('restart')} Reboot</button>
          <button class="btn danger" data-act="poweroff">${I('power')} Shut down</button>
          <button class="btn ghost" data-act="refresh-ov">${I('refresh')} Refresh</button>
          <span class="faint" style="align-self:center;font-size:12px">auto-refreshes every 10s</span>
        </div>
      </div>
      <div>
        <div class="section-title">Pinned services</div>
        <div class="card">${pinned.length ? `<div class="svc-mini">${pinned.map((s) => `<div class="row">
            <span class="pill ${esc(s.active === 'active' ? s.sub : s.active)}">${esc(s.active === 'active' ? s.sub : s.active)}</span>
            <div class="grow"><div class="mono" style="font-size:12.5px">${esc(s.unit.replace(/\.service$/, ''))}</div></div>
            <button class="btn btn-xs" data-svc="${esc(s.unit)}" data-do="restart" data-busy="">${I('restart')} Restart</button>
            <button class="btn btn-xs ghost" data-logs="${esc(s.unit)}">${I('file')}</button></div>`).join('')}</div>`
            : `<div class="empty" style="padding:26px">${I('star')}<div>Star the services you care about (your site, nginx, cloudflared…) in <a href="#" data-tab-link="services" style="color:var(--accent)">Services</a> and they'll show up here.</div></div>`}
        </div>
      </div>
    </div>`;
}

// ---------------------------------------------------------------- terminal
const TERM_THEME = {
  background: '#07090b', foreground: '#d9dfe7', cursor: '#e5406e', cursorAccent: '#07090b',
  selectionBackground: 'rgba(229,64,110,.32)',
  black: '#1b1f25', red: '#f0605d', green: '#39c98a', yellow: '#efb02e', blue: '#5ea8ff', magenta: '#d48af5', cyan: '#4fd1d9', white: '#d9dfe7',
  brightBlack: '#5a6370', brightRed: '#ff8783', brightGreen: '#6ee2ad', brightYellow: '#ffcd5c', brightBlue: '#8cc3ff', brightMagenta: '#e5b0ff', brightCyan: '#82e6ec', brightWhite: '#ffffff',
};

function openTerminalPane(d) {
  const p = $('#p-terminal');
  let t = S.terms[d.id];
  if (!t) {
    const el = document.createElement('div');
    el.className = 'term';
    const term = new Terminal({
      theme: TERM_THEME, fontFamily: '"Cascadia Code", "Cascadia Mono", "JetBrains Mono", Consolas, Menlo, "DejaVu Sans Mono", monospace',
      fontSize: store.get('fontSize', 14), cursorBlink: true, scrollback: 8000, allowProposedApi: false,
    });
    const fit = new FitAddon.FitAddon();
    term.loadAddon(fit);
    t = S.terms[d.id] = { el, term, fit, ws: null, state: 'idle', opened: false, dev: d.id };
    term.attachCustomKeyEventHandler((e) => {
      // Ctrl+Shift+C / Ctrl+Shift+V like Windows Terminal and most Linux terminals (Cmd+C / Cmd+V work natively on macOS)
      if (e.type === 'keydown' && e.ctrlKey && e.shiftKey && e.code === 'KeyC') { navigator.clipboard.writeText(term.getSelection()); return false; }
      if (e.type === 'keydown' && e.ctrlKey && e.shiftKey && e.code === 'KeyV') { navigator.clipboard.readText().then((x) => termSend(t, x)); return false; }
      return true;
    });
  }
  p.innerHTML = `<div class="termbar">
      <span id="term-status" class="muted"></span><span class="grow"></span>
      <button class="btn btn-sm ghost" data-term="font-" title="Smaller text">A−</button>
      <button class="btn btn-sm ghost" data-term="font+" title="Bigger text">A+</button>
      <button class="btn btn-sm" data-term="reconnect">${I('refresh')} Reconnect</button>
      <button class="btn btn-sm" data-act="native-ssh">${I('external')} Open in ${termApp()}</button>
    </div>
    <div class="termwrap" id="termwrap"></div>`;
  const wrap = $('#termwrap');
  wrap.appendChild(t.el);
  if (!t.opened) {
    t.term.open(t.el);
    t.opened = true;
    t.term.onData((data) => termSend(t, data));
    t.term.onResize(({ cols, rows }) => {
      if (t.ws && t.ws.readyState === 1) t.ws.send(JSON.stringify({ type: 'resize', cols, rows }));
    });
  }
  if (t.ro) t.ro.disconnect();
  t.ro = new ResizeObserver(() => { try { if (wrap.offsetWidth) t.fit.fit(); } catch { /* not visible */ } });
  t.ro.observe(wrap);
  requestAnimationFrame(() => {
    try { t.fit.fit(); } catch { /* ignore */ }
    if (!t.ws || t.ws.readyState > 1) connectTerm(d, t); else termStatus(t);
    t.term.focus();
  });
}

function termSend(t, data) {
  if (t.ws && t.ws.readyState === 1) t.ws.send(new TextEncoder().encode(data));
}

function termStatus(t, overlay) {
  const d = dev(t.dev);
  const s = $('#term-status');
  if (s && S.sel === t.dev) {
    s.innerHTML = t.state === 'connected' ? `<span class="dot on" style="display:inline-block;margin-right:8px"></span><span class="mono">${esc(d.user)}@${esc(d.last_ip)}</span>`
      : t.state === 'connecting' ? '<span class="spinner"></span> Connecting…' : 'Disconnected';
  }
  const wrap = $('#termwrap');
  if (!wrap || S.sel !== t.dev) return;
  const old = wrap.querySelector('.overlay');
  if (old) old.remove();
  if (overlay) {
    const o = document.createElement('div');
    o.className = 'overlay';
    o.innerHTML = `<div class="box">${overlay}</div>`;
    wrap.appendChild(o);
    const rb = o.querySelector('[data-term="reconnect"]');
    if (rb) rb.onclick = () => connectTerm(dev(t.dev), t);
  }
}

function connectTerm(d, t) {
  if (t.ws && t.ws.readyState <= 1) t.ws.close();
  t.state = 'connecting'; termStatus(t);
  const { cols, rows } = t.term;
  const ws = new WebSocket(`ws://${location.host}/ws/term/${d.id}?cols=${cols}&rows=${rows}`);
  ws.binaryType = 'arraybuffer';
  t.ws = ws;
  ws.onmessage = (m) => {
    if (typeof m.data !== 'string') { t.term.write(new Uint8Array(m.data)); return; }
    const msg = JSON.parse(m.data);
    if (msg.type === 'ready') {
      t.state = 'connected'; termStatus(t);
      ws.send(JSON.stringify({ type: 'resize', cols: t.term.cols, rows: t.term.rows }));
      t.term.focus();
    } else if (msg.type === 'error') {
      t.state = 'error';
      const login = msg.code === 'auth_required' ? `<button class="btn primary" data-act="login">${I('key')} Log in</button>` : '';
      termStatus(t, `<h3>Couldn't open a shell</h3><div class="muted">${esc(msg.message)}</div><div class="actions-row">${login}<button class="btn" data-term="reconnect">${I('refresh')} Try again</button></div>`);
    } else if (msg.type === 'exit') {
      t.state = 'closed';
      termStatus(t, `<h3>Session ended</h3><button class="btn primary" data-term="reconnect">${I('terminal')} New session</button>`);
    }
  };
  ws.onclose = () => {
    if (t.ws !== ws) return;
    if (t.state === 'connected' || t.state === 'connecting') {
      t.state = 'closed';
      termStatus(t, `<h3>Disconnected</h3><div class="muted">The connection to the Pi dropped.</div><button class="btn primary" data-term="reconnect">${I('refresh')} Reconnect</button>`);
    }
  };
}

// ---------------------------------------------------------------- display (VNC)
function renderDisplay(d) {
  const p = $('#p-display');
  const v = S.vnc[d.id];
  if (v && v.rfb) {
    if (!p.querySelector('.vncwrap')) {
      p.innerHTML = `<div class="termbar"><span id="vnc-status" class="muted"></span><span class="grow"></span>
        <button class="btn btn-sm ghost" data-vnc="scale">${I('maximize')} Scale: ${v.rfb.scaleViewport ? 'fit' : '1:1'}</button>
        <button class="btn btn-sm" data-vnc="cad">${I('keyboard')} Ctrl+Alt+Del</button>
        <button class="btn btn-sm" data-vnc="full">${I('maximize')} Fullscreen</button>
        <button class="btn btn-sm danger" data-vnc="disconnect">${I('x')} Disconnect</button></div>
        <div class="vncwrap" id="vncwrap"></div>`;
      $('#vncwrap').appendChild(v.el);
    }
    vncStatus(d.id);
    return;
  }
  const viewer = S.vncviewer;
  p.innerHTML = `<div style="overflow:auto;height:100%"><div class="display-choice">
    <div class="card choice">
      <h3>${I('external')} TigerVNC viewer</h3>
      <p>Opens your installed TigerVNC viewer${d.vnc_mode === 'ssh' ? ', pointed at a local port that PiHarbor tunnels through SSH to the Pi — nothing to open on the Pi’s firewall' : ` pointed straight at ${esc(d.last_ip)}::${d.vnc_port}`}.</p>
      ${viewer ? `<div class="hint mono">${esc(viewer)}</div>` : `<div class="banner" style="margin:0">${I('alert')}<div class="grow">TigerVNC viewer not found. Set its path in app settings.</div><button class="btn btn-sm" data-act="app-settings">Settings</button></div>`}
      <div><button class="btn primary" data-act="native-vnc" ${viewer ? '' : 'disabled'}>${I('external')} Open TigerVNC</button></div>
    </div>
    <div class="card choice">
      <h3>${I('monitor')} In-app viewer</h3>
      <p>Shows the Pi's desktop right here (noVNC). Works with TigerVNC, RealVNC (with VNC-password auth) and wayvnc servers.</p>
      <label class="field"><span>VNC password <span class="faint">(only if the server asks; not saved)</span></span><input type="password" id="vnc-pw" autocomplete="off"></label>
      <div><button class="btn primary" data-vnc="connect">${I('play')} Connect</button></div>
    </div>
  </div>
  <div style="padding:0 22px 22px;max-width:1000px">
    <div class="section-title">Connection</div>
    <div class="card pad"><div class="grid3">
      <label class="field"><span>VNC port on the Pi</span><input type="number" id="vnc-port" value="${d.vnc_port}"></label>
      <label class="field"><span>Route</span><select id="vnc-mode">
        <option value="ssh" ${d.vnc_mode === 'ssh' ? 'selected' : ''}>Tunnel through SSH (recommended)</option>
        <option value="direct" ${d.vnc_mode === 'direct' ? 'selected' : ''}>Direct to the Pi</option></select></label>
      <div style="display:flex;align-items:flex-end"><button class="btn" data-vnc="save">Save</button></div>
    </div>
    <div class="hint" style="margin-top:10px">Display :0 is port 5900, :1 is 5901 and so on. No VNC server yet? On Raspberry Pi OS: <span class="mono">sudo raspi-config</span> → Interface Options → VNC.
    For a TigerVNC server: <span class="mono">sudo apt install tigervnc-standalone-server</span> then <span class="mono">vncserver :1 -localhost yes</span> (port 5901 — the SSH tunnel reaches it).</div></div>
  </div></div>`;
}

async function vncConnect(d) {
  const pw = ($('#vnc-pw') || {}).value || '';
  const btn = $('[data-vnc="connect"]');
  try {
    await withBusy(btn, () => api('POST', `/api/devices/${d.id}/vnc-check`));
  } catch (e) {
    if (e.code === 'auth_required') { await promptLogin(d); return; }
    toast(e.message, 'error', 6000); return;
  }
  let RFB;
  try { ({ default: RFB } = await import('/static/vendor/novnc/core/rfb.js')); } catch (e) { toast(`Couldn't load the VNC viewer: ${e.message}`, 'error'); return; }
  const el = document.createElement('div');
  el.className = 'vncscreen';
  const v = S.vnc[d.id] = { el, rfb: null, state: 'connecting', dev: d.id };
  $('#p-display').innerHTML = '';
  // RFB needs its target in the document to size itself
  v.rfb = { scaleViewport: true };
  renderDisplay(d);
  const rfb = new RFB(el, `ws://${location.host}/ws/vnc/${d.id}`, { credentials: pw ? { password: pw } : {}, wsProtocols: ['binary'] });
  v.rfb = rfb;
  rfb.scaleViewport = true;
  rfb.resizeSession = false;
  rfb.background = '#050607';
  rfb.addEventListener('connect', () => { v.state = 'connected'; vncStatus(d.id); rfb.focus(); });
  rfb.addEventListener('disconnect', (e) => {
    const was = v.state;
    delete S.vnc[d.id];
    if (S.sel === d.id && S.tab === 'display') renderDisplay(dev(d.id));
    if (was !== 'closing' && !v.secfail) toast(e.detail.clean ? 'VNC session closed' : 'VNC connection dropped', e.detail.clean ? 'info' : 'error');
  });
  rfb.addEventListener('securityfailure', (e) => { v.secfail = true; toast(`VNC login failed: ${e.detail.reason || 'wrong password?'}`, 'error', 6000); });
  rfb.addEventListener('credentialsrequired', async (e) => {
    const types = (e.detail && e.detail.types) || ['password'];
    const creds = await modal({
      title: 'VNC login',
      body: `<div class="form">${types.includes('username') ? '<label class="field"><span>Username</span><input type="text" id="vc-user"></label>' : ''}
        <label class="field"><span>Password</span><input type="password" id="vc-pw"></label></div>`,
      actions: [{ label: 'Cancel', value: null }, { label: 'Connect', cls: 'primary', run: async (m) => ({ username: ($('#vc-user', m) || {}).value, password: $('#vc-pw', m).value }) }],
    });
    if (creds && creds !== true) rfb.sendCredentials(creds); else { v.state = 'closing'; rfb.disconnect(); }
  });
  rfb.addEventListener('desktopname', (e) => { v.name = e.detail.name; vncStatus(d.id); });
}

function vncStatus(id) {
  const v = S.vnc[id]; const s = $('#vnc-status');
  if (!v || !s || S.sel !== id) return;
  s.innerHTML = v.state === 'connected' ? `<span class="dot on" style="display:inline-block;margin-right:8px"></span>${esc(v.name || 'Connected')}` : '<span class="spinner"></span> Connecting…';
}

// ---------------------------------------------------------------- services
function svcState(id) {
  if (!S.svc[id]) S.svc[id] = {};
  const s = S.svc[id];
  if (!s.filter) s.filter = 'running';
  if (s.q === undefined) s.q = '';
  if (s.showSys === undefined) s.showSys = false;
  return s;
}

async function loadServices() {
  const d = dev(); const p = $('#p-services');
  if (!d || !p) return;
  if (!p.querySelector('.split')) {
    p.innerHTML = `<div class="split"><div class="top" id="svc-top"></div>
      <div class="logdock hidden" id="logdock"><div class="bar">${I('file')}<span class="title" id="log-title"></span><span class="grow"></span>
        <label class="check" style="font-size:12px;color:var(--muted)"><input type="checkbox" id="log-follow" checked> Follow</label>
        <button class="btn btn-xs ghost" data-logbtn="clear">Clear</button>
        <button class="icon-btn" data-logbtn="close">${I('x')}</button></div>
        <pre class="logout" id="log-out"></pre></div></div>`;
  }
  const s = svcState(d.id);
  const top = $('#svc-top');
  if (!s.list) top.innerHTML = `<div class="empty"><span class="spinner"></span><div>Listing services…</div></div>`;
  else renderServices();
  try {
    const id = d.id;
    const [list, docker] = await Promise.all([
      api('GET', `/api/devices/${id}/services`),
      api('GET', `/api/devices/${id}/docker`).catch(() => ({ available: false, containers: [] })),
    ]);
    s.list = list; S.docker[id] = docker;
    if (S.sel === id && S.tab === 'services') renderServices();
  } catch (e) {
    paneError(top, e, loadServices);
  }
}

function renderServices() {
  const d = dev(); const s = svcState(d.id); const top = $('#svc-top');
  if (!top || !s.list) return;
  const q = s.q.toLowerCase();
  const visible = s.list.filter((x) => s.showSys || !x.system || x.pinned || x.active === 'failed');
  const counts = {
    running: visible.filter((x) => x.active === 'active').length,
    failed: visible.filter((x) => x.active === 'failed').length,
    pinned: s.list.filter((x) => x.pinned).length,
    all: visible.length,
  };
  const rows = visible.filter((x) => {
    if (s.filter === 'running' && x.active !== 'active') return false;
    if (s.filter === 'failed' && x.active !== 'failed') return false;
    if (s.filter === 'pinned' && !x.pinned) return false;
    return !q || x.unit.toLowerCase().includes(q) || x.description.toLowerCase().includes(q);
  });
  const dk = S.docker[d.id];
  top.innerHTML = `<div class="toolbar">
      <div class="search">${I('search')}<input type="text" id="svc-q" placeholder="Filter services" value="${esc(s.q)}"></div>
      <div class="seg">${['running', 'failed', 'pinned', 'all'].map((f) => `<button class="${s.filter === f ? 'on' : ''}" data-filter="${f}">${f[0].toUpperCase() + f.slice(1)}<span class="n">${counts[f]}</span></button>`).join('')}</div>
      <label class="check" style="font-size:12.5px;color:var(--muted)"><input type="checkbox" id="svc-sys" ${s.showSys ? 'checked' : ''}> Show system services</label>
      <span class="grow" style="flex:1"></span>
      <button class="btn btn-sm ghost" data-act="refresh-svc">${I('refresh')} Refresh</button>
    </div>
    <div class="card">${rows.length ? `<table class="tbl"><thead><tr><th style="width:34px"></th><th>Service</th><th>State</th><th>On boot</th><th></th></tr></thead><tbody>
      ${rows.map((x) => {
        const shown = x.active === 'active' ? x.sub : x.active;
        const canBoot = x.enabled === 'enabled' || x.enabled === 'disabled';
        return `<tr class="${x.system ? 'sys' : ''}">
          <td><button class="icon-btn ${x.pinned ? 'on' : ''}" data-pin="${esc(x.unit)}" title="${x.pinned ? 'Unpin' : 'Pin to overview'}">${I('star')}</button></td>
          <td><div class="unit">${esc(x.unit.replace(/\.service$/, ''))}</div><div class="desc" title="${esc(x.description)}">${esc(x.description)}</div></td>
          <td><span class="pill ${esc(shown)}">${esc(shown)}</span></td>
          <td>${canBoot ? `<button class="switch ${x.enabled === 'enabled' ? 'on' : ''}" data-svc="${esc(x.unit)}" data-do="${x.enabled === 'enabled' ? 'disable' : 'enable'}" title="${x.enabled === 'enabled' ? 'Starts at boot — click to disable' : 'Disabled at boot — click to enable'}"></button>` : `<span class="faint" style="font-size:12px">${esc(x.enabled || '—')}</span>`}</td>
          <td class="acts">
            ${x.active === 'active' ? `<button class="btn btn-xs" data-svc="${esc(x.unit)}" data-do="restart">${I('restart')} Restart</button>
              <button class="btn btn-xs" data-svc="${esc(x.unit)}" data-do="stop">${I('stop')} Stop</button>`
              : `<button class="btn btn-xs" data-svc="${esc(x.unit)}" data-do="start">${I('play')} Start</button>`}
            <button class="btn btn-xs ghost" data-logs="${esc(x.unit)}">${I('file')} Logs</button>
          </td></tr>`;
      }).join('')}</tbody></table>` : `<div class="empty" style="padding:30px"><div>No services match.</div></div>`}</div>
    ${dk && dk.available ? `<div class="section-title">${I('box')} Docker containers</div>
      <div class="card">${dk.containers.length ? `<table class="tbl"><thead><tr><th>Container</th><th>Image</th><th>State</th><th></th></tr></thead><tbody>
        ${dk.containers.map((c) => `<tr><td><div class="unit">${esc(c.name)}</div><div class="desc">${esc(c.ports || c.status)}</div></td>
          <td class="mono muted" style="font-size:12px">${esc(c.image)}</td>
          <td><span class="pill ${esc(c.state)}">${esc(c.state)}</span></td>
          <td class="acts">${c.state === 'running' ? `<button class="btn btn-xs" data-ctr="${esc(c.name)}" data-do="restart">${I('restart')} Restart</button>
            <button class="btn btn-xs" data-ctr="${esc(c.name)}" data-do="stop">${I('stop')} Stop</button>` : `<button class="btn btn-xs" data-ctr="${esc(c.name)}" data-do="start">${I('play')} Start</button>`}
            <button class="btn btn-xs ghost" data-clogs="${esc(c.name)}">${I('file')} Logs</button></td></tr>`).join('')}
      </tbody></table>` : `<div class="empty" style="padding:24px">${esc(dk.error || 'No containers.')}</div>`}</div>` : ''}`;
  const qi = $('#svc-q');
  qi.oninput = () => { s.q = qi.value; const pos = qi.selectionStart; renderServices(); const n = $('#svc-q'); n.focus(); n.setSelectionRange(pos, pos); };
  $('#svc-sys').onchange = (e) => { s.showSys = e.target.checked; renderServices(); };
}

async function serviceAction(btn, unit, action) {
  const d = dev();
  if (action === 'stop' && !(await confirmBox(`Stop ${esc(unit)}?`, 'It stays stopped until you start it again or the Pi reboots (if it starts at boot).', 'Stop', true))) return;
  try {
    const r = await withBusy(btn, () => api('POST', `/api/devices/${d.id}/services/${encodeURIComponent(unit)}/${action}`));
    const s = svcState(d.id);
    const row = (s.list || []).find((x) => x.unit === unit);
    if (row && r.state) {
      row.active = r.state.active || row.active;
      row.sub = row.active === 'active' ? 'running' : row.active === 'failed' ? 'failed' : 'dead';
      if (r.state.enabled) row.enabled = r.state.enabled;
    }
    toast(`${unit.replace(/\.service$/, '')}: ${action} ✓ (${r.state.active || 'ok'})`);
    if (S.tab === 'services') renderServices(); else loadOverview();
  } catch (e) {
    toast(e.message, 'error', 6000);
  }
}

async function togglePin(unit) {
  const d = dev();
  const set = new Set(d.pinned_services || []);
  if (set.has(unit)) set.delete(unit); else set.add(unit);
  const updated = await api('PATCH', `/api/devices/${d.id}`, { pinned_services: [...set] });
  upsertDevice(updated);
  const s = svcState(d.id);
  (s.list || []).forEach((x) => { x.pinned = set.has(x.unit); });
  renderServices();
}

function closeLogs() {
  if (S.logs && S.logs.ws) { S.logs.closing = true; S.logs.ws.close(); }
  S.logs = null;
  const dock = $('#logdock');
  if (dock) dock.classList.add('hidden');
}

function openLogs(target) {
  const d = dev();
  if (S.tab !== 'services') { showTab('services'); setTimeout(() => openLogs(target), 50); return; }
  closeLogs();
  const dock = $('#logdock'); const out = $('#log-out');
  if (!dock) return;
  dock.classList.remove('hidden');
  $('#log-title').textContent = target.unit ? `journalctl -u ${target.unit}` : `docker logs ${target.container}`;
  out.innerHTML = '<span class="meta">connecting…</span>\n';
  const qs = target.unit ? `unit=${encodeURIComponent(target.unit)}` : `container=${encodeURIComponent(target.container)}`;
  const ws = new WebSocket(`ws://${location.host}/ws/logs/${d.id}?${qs}&lines=300`);
  const L = S.logs = { ws, target, count: 0 };
  let first = true;
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.type === 'error') { out.innerHTML += `<span class="err">${esc(msg.message)}</span>\n`; return; }
    if (msg.type === 'end') { out.innerHTML += '<span class="meta">— stream ended —</span>\n'; return; }
    if (first) { out.innerHTML = ''; first = false; }
    const follow = $('#log-follow').checked;
    const frag = msg.lines.map((l) => {
      const cls = /\b(error|fail(ed|ure)?|fatal|critical|exception|traceback|denied)\b/i.test(l) ? 'err' : /\bwarn(ing)?\b/i.test(l) ? 'warn' : '';
      return cls ? `<span class="${cls}">${esc(l)}</span>` : esc(l);
    }).join('\n') + '\n';
    out.insertAdjacentHTML('beforeend', frag);
    L.count += msg.lines.length;
    if (L.count > 4000) { // trim the oldest half
      const txt = out.innerHTML.split('\n'); out.innerHTML = txt.slice(-2500).join('\n'); L.count = 2500;
    }
    if (follow) out.scrollTop = out.scrollHeight;
  };
  ws.onclose = () => { if (!L.closing && S.logs === L) out.insertAdjacentHTML('beforeend', '<span class="meta">— disconnected —</span>\n'); };
}

// ---------------------------------------------------------------- pipelines
function plState(id) {
  if (!S.pl[id]) S.pl[id] = { pipelines: null, runs: [], active: {}, templates: {}, selPl: null, selRun: null, run: null, open: {} };
  return S.pl[id];
}

async function loadPipelines() {
  const d = dev(); const p = $('#p-pipelines');
  const st = plState(d.id);
  if (!st.pipelines) p.innerHTML = `<div class="empty"><span class="spinner"></span></div>`;
  try {
    const r = await api('GET', `/api/devices/${d.id}/pipelines`);
    Object.assign(st, { pipelines: r.pipelines, runs: r.runs, active: r.active, templates: r.templates });
    if (!st.selPl || !st.pipelines.find((x) => x.id === st.selPl)) st.selPl = st.pipelines[0] ? st.pipelines[0].id : null;
    if (S.sel === d.id && S.tab === 'pipelines') {
      renderPipelines();
      if (st.selPl && !st.run) selectRun(latestRun(st, st.selPl));
    }
  } catch (e) { paneError(p, e, loadPipelines); }
}

const latestRun = (st, pid) => { const r = st.runs.find((x) => x.pipeline_id === pid); return r ? r.id : null; };

function renderPipelines() {
  const d = dev(); const st = plState(d.id); const p = $('#p-pipelines');
  if (!st.pipelines) return;
  if (!st.pipelines.length) {
    p.innerHTML = `<div class="empty" style="height:100%">${I('layers')}<h3>No pipelines yet</h3>
      <div style="max-width:480px">A pipeline is a button that deploys: it pulls your code on the Pi, runs your build steps, restarts the service and checks it came back up. It can also run by itself when you push new commits.</div>
      <button class="btn primary" data-act="new-pl">${I('plus')} New pipeline</button></div>`;
    return;
  }
  p.innerHTML = `<div class="pl-layout"><div class="pl-list" id="pl-list"></div><div class="pl-main" id="pl-main"></div></div>`;
  renderPlList();
  renderRun();
}

function renderPlList() {
  const d = dev(); const st = plState(d.id); const el = $('#pl-list');
  if (!el) return;
  el.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:2px">
      <span class="section-title" style="margin:0">Pipelines</span>
      <button class="btn btn-sm" data-act="new-pl">${I('plus')} New</button></div>
    ${st.pipelines.map((pl) => {
      const last = st.runs.find((r) => r.pipeline_id === pl.id);
      const running = st.active[pl.id];
      const auto = pl.trigger && pl.trigger.mode === 'poll';
      return `<div class="card pl-card ${st.selPl === pl.id ? 'active' : ''}" data-pl="${pl.id}">
        <div class="name"><span>${esc(pl.name)}</span>
          ${running ? `<button class="btn btn-xs danger" data-cancel="${running}">${I('stop')} Cancel</button>`
            : `<button class="btn btn-xs primary" data-run="${pl.id}">${I('play')} Run</button>`}</div>
        <div class="meta">${pl.workdir ? `<span class="mono">${esc(pl.workdir)}</span>` : '<span>no working dir</span>'}
          ${pl.branch ? `<span>${I('branch')} ${esc(pl.branch)}</span>` : ''}</div>
        <div class="row">${last ? `<span class="pill ${esc(last.status)} ${last.status === 'running' ? 'prog' : ''}">${esc(last.status)}</span><span class="faint" style="font-size:11.5px">${ago(last.started)}</span>` : '<span class="faint" style="font-size:11.5px">never run</span>'}
          <span class="grow" style="flex:1"></span>
          ${auto ? `<span class="badge ok" title="Checks the remote every ${pl.trigger.interval_min} min while PiHarbor is open">auto · ${pl.trigger.interval_min}m</span>` : '<span class="badge">manual</span>'}
          <button class="icon-btn" data-edit-pl="${pl.id}" title="Edit">${I('edit')}</button></div>
      </div>`;
    }).join('')}`;
}

async function selectRun(runId) {
  const d = dev(); const st = plState(d.id);
  st.selRun = runId;
  if (!runId) { st.run = null; renderRun(); return; }
  try {
    const full = await api('GET', `/api/runs/${runId}`);
    if (st.selRun !== runId) return;
    full.steps.forEach((s) => { s.base = (s.n || s.log.length) - s.log.length; });
    st.run = full;
    st.open = {};
    full.steps.forEach((s, i) => { if (s.status === 'running' || s.status === 'failed') st.open[i] = true; });
    renderRun();
  } catch (e) { toast(e.message, 'error'); }
}

function stepIcon(status) {
  const ic = status === 'success' ? I('check') : status === 'failed' ? I('x') : status === 'cancelled' ? I('stop') : '';
  return `<span class="sicon ${esc(status)}">${ic}</span>`;
}

function logHTML(lines) {
  return lines.map((l) => {
    const cls = /^!!|\b(error|failed|fatal|exception|traceback|denied)\b/i.test(l) ? 'err' : /\bwarn(ing)?\b|^NOTE:/i.test(l) ? 'warn' : '';
    return cls ? `<span class="${cls}">${esc(l)}</span>` : esc(l);
  }).join('\n');
}

function renderRun() {
  const d = dev(); const st = plState(d.id); const el = $('#pl-main');
  if (!el) return;
  const pl = st.pipelines.find((x) => x.id === st.selPl);
  if (!pl) { el.innerHTML = ''; return; }
  const run = st.run && st.run.pipeline_id === pl.id ? st.run : null;
  const hist = st.runs.filter((r) => r.pipeline_id === pl.id);
  const running = st.active[pl.id];
  el.innerHTML = `<div class="run-head">
      <h2>${esc(pl.name)}</h2>
      ${run ? `<span class="pill ${esc(run.status)} ${run.status === 'running' ? 'prog' : ''}">${esc(run.status)}</span>
        <span class="muted" style="font-size:12.5px">${esc(run.trigger)} · ${ago(run.started)} · ${dur(run.started, run.finished)}</span>` : '<span class="muted">Not run yet</span>'}
      <span style="flex:1"></span>
      <button class="btn btn-sm" data-edit-pl="${pl.id}">${I('edit')} Edit</button>
      ${running ? `<button class="btn btn-sm danger" data-cancel="${running}">${I('stop')} Cancel</button>` : `<button class="btn btn-sm primary" data-run="${pl.id}">${I('play')} Run now</button>`}
    </div>
    ${run ? `<div class="steps">${run.steps.map((s, i) => `<div class="step" data-step="${i}">
        <div class="step-head" data-toggle-step="${i}">${stepIcon(s.status)}<span class="nm" title="${esc(s.name)}">${esc(s.name)}</span>
          ${s.exit != null && s.exit !== 0 ? `<span class="faint mono" style="font-size:11.5px">exit ${s.exit}</span>` : ''}
          <span class="dur">${s.started ? dur(s.started, s.finished) : ''}</span>${I('chevron', 'faint')}</div>
        ${st.open[i] ? `<pre class="logout" id="steplog-${i}">${s.log.length ? logHTML(s.log) : '<span class="meta">no output</span>'}</pre>` : ''}
      </div>`).join('')}</div>`
      : `<div class="empty">${I('play')}<div>Hit <b>Run now</b> to deploy.</div></div>`}
    ${hist.length ? `<div class="history"><div class="section-title">History</div>
      ${hist.map((r) => `<div class="h-row ${run && r.id === run.id ? 'active' : ''}" data-select-run="${r.id}">
        <span class="pill ${esc(r.status)} ${r.status === 'running' ? 'prog' : ''}">${esc(r.status)}</span>
        <span class="muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.trigger)}</span>
        <span class="faint mono" style="font-size:11.5px">${dur(r.started, r.finished)}</span>
        <span class="faint" style="font-size:11.5px">${ago(r.started)}</span></div>`).join('')}</div>` : ''}`;
  $$('.step .logout', el).forEach((pre) => { pre.scrollTop = pre.scrollHeight; });
}

function onRunUpdate(run) {
  const st = S.pl[run.device_id];
  if (!st || !st.pipelines) return;
  const i = st.runs.findIndex((r) => r.id === run.id);
  if (i >= 0) st.runs[i] = run; else st.runs.unshift(run);
  if (run.status === 'running') st.active[run.pipeline_id] = run.id; else delete st.active[run.pipeline_id];
  if (st.run && st.run.id === run.id) {
    run.steps.forEach((s, idx) => {
      const cur = st.run.steps[idx];
      if (!cur) return;
      Object.assign(cur, { status: s.status, started: s.started, finished: s.finished, exit: s.exit });
      if (s.status === 'running' || s.status === 'failed') st.open[idx] = true;
    });
    Object.assign(st.run, { status: run.status, finished: run.finished });
  } else if (run.status === 'running' && st.selPl === run.pipeline_id && S.sel === run.device_id) {
    selectRun(run.id);
    return;
  }
  if (S.sel === run.device_id && S.tab === 'pipelines') {
    renderPlList();
    // re-render the run view but keep log scroll positions
    renderRun();
  }
  if (run.finished && S.sel === run.device_id && !st._toasted?.[run.id]) {
    st._toasted = { ...(st._toasted || {}), [run.id]: true };
    if (run.status === 'success') toast(`${run.pipeline_name}: deployed ✓`);
    else if (run.status === 'failed') toast(`${run.pipeline_name}: failed`, 'error');
  }
}

function onRunLog(ev) {
  for (const st of Object.values(S.pl)) {
    if (!st.run || st.run.id !== ev.run_id) continue;
    const step = st.run.steps[ev.step];
    if (!step) return;
    if (step.base === undefined) step.base = 0;
    const end = step.base + step.log.length;
    if (ev.offset > end) { selectRun(ev.run_id); return; } // missed some lines - resync
    const fresh = ev.lines.slice(end - ev.offset);
    if (!fresh.length) return;
    step.log.push(...fresh);
    const pre = document.getElementById(`steplog-${ev.step}`);
    if (pre) {
      const stick = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 30;
      if (pre.querySelector('.meta')) pre.innerHTML = '';
      pre.insertAdjacentHTML('beforeend', (pre.innerHTML ? '\n' : '') + logHTML(fresh));
      if (stick) pre.scrollTop = pre.scrollHeight;
    }
  }
}

async function runPipeline(pid) {
  const d = dev(); const st = plState(d.id);
  try {
    const run = await api('POST', `/api/devices/${d.id}/pipelines/${pid}/run`);
    st.selPl = pid;
    st.active[pid] = run.id;
    if (!st.runs.find((r) => r.id === run.id)) st.runs.unshift(run);
    await selectRun(run.id);
    renderPlList();
  } catch (e) {
    if (e.code === 'auth_required') promptLogin(d); else toast(e.message, 'error');
  }
}

function newPipelineMenu(anchor) {
  const d = dev(); const st = plState(d.id);
  const items = Object.entries(st.templates).map(([k, t]) => ({
    label: t.label, icon: k === 'git' ? 'branch' : k === 'compose' ? 'box' : 'refresh',
    sub: k === 'git' ? 'git pull → build → restart → health check' : k === 'compose' ? 'docker compose pull && up -d' : 'apt update && full-upgrade',
    run: () => editPipeline(null, t),
  }));
  items.push({ label: 'Blank', icon: 'plus', sub: 'Start from scratch', run: () => editPipeline(null, { name: 'Pipeline', workdir: '', branch: '', steps: '', restart: '', health: { type: '', target: '', retries: 5, delay: 2 }, trigger: { mode: 'manual', interval_min: 5 } }) });
  popMenu(anchor, items);
}

async function editPipeline(pid, template) {
  const d = dev(); const st = plState(d.id);
  const pl = pid ? st.pipelines.find((x) => x.id === pid) : template;
  const h = pl.health || {}; const t = pl.trigger || {};
  const actions = [];
  if (pid) {
    actions.push({ label: `${I('trash')} Delete`, cls: 'danger', style: 'margin-right:auto', run: async () => {
      if (!(await confirmBox('Delete pipeline?', `“${esc(pl.name)}” and its settings will be removed. Run history stays on disk until it rotates out.`, 'Delete', true))) return false;
      await api('DELETE', `/api/devices/${d.id}/pipelines/${pid}`);
      st.pipelines = st.pipelines.filter((x) => x.id !== pid);
      if (st.selPl === pid) { st.selPl = st.pipelines[0] ? st.pipelines[0].id : null; st.run = null; }
      return 'deleted';
    } });
  }
  actions.push({ label: 'Cancel', value: null });
  actions.push({ label: pid ? 'Save' : 'Create', cls: 'primary', run: async (m) => {
    const body = {
      name: $('#pl-name', m).value, workdir: $('#pl-wd', m).value, branch: $('#pl-br', m).value,
      steps: $('#pl-steps', m).value, restart: $('#pl-restart', m).value,
      health: { type: $('#pl-htype', m).value, target: $('#pl-htarget', m).value, retries: +$('#pl-hret', m).value, delay: +$('#pl-hdelay', m).value },
      trigger: { mode: $('#pl-auto', m).checked ? 'poll' : 'manual', interval_min: +$('#pl-int', m).value || 5 },
    };
    if (body.trigger.mode === 'poll' && (!body.branch || !body.workdir)) throw new Error('Auto-deploy needs a working dir and a git branch');
    return pid ? api('PUT', `/api/devices/${d.id}/pipelines/${pid}`, body) : api('POST', `/api/devices/${d.id}/pipelines`, body);
  } });
  const res = await modal({
    title: pid ? `Edit ${esc(pl.name)}` : 'New pipeline', wide: true,
    body: `<div class="form">
      <label class="field"><span>Name</span><input type="text" id="pl-name" value="${esc(pl.name)}"></label>
      <div class="grid2">
        <label class="field"><span>Working directory on the Pi</span><input type="text" id="pl-wd" class="mono" value="${esc(pl.workdir)}" placeholder="~/Projects/turbobrain.me" spellcheck="false"></label>
        <label class="field"><span>Git branch to pull <span class="faint">(empty = don't pull)</span></span><input type="text" id="pl-br" class="mono" value="${esc(pl.branch)}" placeholder="main" spellcheck="false"></label>
      </div>
      <label class="field"><span>Build steps — one shell command per line, run in the working dir; the first failure stops the run</span>
        <textarea id="pl-steps" rows="6" spellcheck="false">${esc(pl.steps)}</textarea></label>
      <label class="field"><span>Restart these services afterwards <span class="faint">(space-separated systemd units)</span></span>
        <input type="text" id="pl-restart" class="mono" value="${esc(pl.restart)}" placeholder="turbobrain nginx" spellcheck="false"></label>
      <div class="grid2" style="grid-template-columns: 170px 1fr 80px 80px">
        <label class="field"><span>Health check</span><select id="pl-htype">
          <option value="" ${!h.type ? 'selected' : ''}>None</option>
          <option value="http" ${h.type === 'http' ? 'selected' : ''}>HTTP URL (from the Pi)</option>
          <option value="cmd" ${h.type === 'cmd' ? 'selected' : ''}>Command</option></select></label>
        <label class="field"><span>URL or command</span><input type="text" id="pl-htarget" class="mono" value="${esc(h.target)}" placeholder="http://localhost:8000/health" spellcheck="false"></label>
        <label class="field"><span>Tries</span><input type="number" id="pl-hret" value="${h.retries || 5}"></label>
        <label class="field"><span>Every (s)</span><input type="number" id="pl-hdelay" value="${h.delay ?? 2}"></label>
      </div>
      <div class="card pad" style="background:var(--panel-2)">
        <label class="check"><input type="checkbox" id="pl-auto" ${t.mode === 'poll' ? 'checked' : ''}>
          <span><b>Deploy automatically</b> when new commits land on the branch — check every
          <input type="number" id="pl-int" value="${t.interval_min || 5}" style="width:64px;height:26px;display:inline-block;margin:0 4px"> minutes
          <div class="hint">Runs while PiHarbor is open. The Pi needs to be able to <span class="mono">git fetch</span> on its own (deploy key or public repo).</div></span></label>
      </div>
      <div class="banner red hidden modal-err"></div>
    </div>`,
    actions,
  });
  if (!res || res === true) return;
  if (res !== 'deleted') {
    const i = st.pipelines.findIndex((x) => x.id === res.id);
    if (i >= 0) st.pipelines[i] = res; else st.pipelines.push(res);
    st.selPl = res.id;
    if (!pid) { st.run = null; toast('Pipeline created — hit Run when ready'); }
  }
  const dd = dev(); if (dd) { dd.pipeline_count = st.pipelines.length; renderTabs(); }
  renderPipelines();
}

// ---------------------------------------------------------------- settings
function renderSettings(d) {
  const p = $('#p-settings');
  p.innerHTML = `<div class="settings-wrap">
    <div class="section-title">This Pi</div>
    <div class="card pad form">
      <div class="grid2">
        <label class="field"><span>Name</span><input type="text" id="s-name" value="${esc(d.name)}"></label>
        <label class="field"><span>SSH user</span><input type="text" id="s-user" value="${esc(d.user)}" spellcheck="false"></label>
      </div>
      <div class="grid3">
        <label class="field"><span>SSH port</span><input type="number" id="s-port" value="${d.ssh_port}"></label>
        <label class="field"><span>VNC port</span><input type="number" id="s-vport" value="${d.vnc_port}"></label>
        <label class="field"><span>VNC route</span><select id="s-vmode">
          <option value="ssh" ${d.vnc_mode === 'ssh' ? 'selected' : ''}>Through SSH tunnel</option>
          <option value="direct" ${d.vnc_mode === 'direct' ? 'selected' : ''}>Direct</option></select></label>
      </div>
      <div class="grid2">
        <label class="field"><span>SSH alias</span><input type="text" id="s-alias" value="${esc(d.ssh_alias)}" spellcheck="false"></label>
        <label class="field"><span>mDNS hostname <span class="faint">(helps find it faster)</span></span><input type="text" id="s-host" value="${esc(d.hostname)}" placeholder="raspberrypi.local" spellcheck="false"></label>
      </div>
      <div class="hint">${S.settings.sync_ssh_config ? `PiHarbor keeps <span class="mono">Host ${esc(d.ssh_alias)}</span> in your ~/.ssh/config pointed at the current IP — so <span class="mono">ssh ${esc(d.ssh_alias)}</span>, scp and VS Code Remote-SSH all work from anywhere.` : 'Turn on “Keep ~/.ssh/config in sync” in app settings to get a stable ssh alias.'}</div>
      <div><button class="btn primary" data-act="save-device">Save</button></div>
    </div>

    <div class="section-title">Identity & login</div>
    <div class="card pad form">
      <div class="field"><span>Trusted SSH host key (${esc(d.host_key_type || '?')})</span><div class="fp">${esc(d.fingerprint || 'none')}</div></div>
      <dl class="kv"><dt>MAC</dt><dd class="mono">${esc(d.mac || 'unknown')}</dd><dt>Last IP</dt><dd class="mono">${esc(d.last_ip || '—')}</dd><dt>Session</dt><dd>${d.connected ? (d.has_password ? 'connected (password)' : 'connected (key)') : 'not connected'}</dd></dl>
      <div class="actions-row">
        <button class="btn" data-act="setup-key">${I('key')} Set up key login</button>
        <button class="btn" data-act="retrust">${I('shield')} Re-trust host key</button>
        <button class="btn" data-act="disconnect">${I('plug')} Disconnect</button>
      </div>
    </div>

    <div class="section-title">Remove</div>
    <div class="card pad" style="display:flex;align-items:center;gap:14px">
      <div class="grow muted" style="flex:1">Forget this Pi in PiHarbor (removes its ssh alias too). Nothing on the Pi changes.</div>
      <button class="btn danger" data-act="remove-device">${I('trash')} Remove</button>
    </div>
  </div>`;
}

async function appSettings() {
  const s = S.settings;
  const res = await modal({
    title: 'App settings',
    body: `<div class="form">
      <label class="field"><span>TigerVNC viewer</span><input type="text" id="a-vnc" class="mono" value="${esc(s.vnc_viewer_path)}" placeholder="${esc(S.vncviewer || (isWin() ? 'C:\\Program Files\\TigerVNC\\vncviewer.exe' : isMac() ? '/Applications/TigerVNC Viewer.app/Contents/MacOS/TigerVNC Viewer' : '/usr/bin/vncviewer'))}" spellcheck="false">
        <span class="hint">${S.vncviewer ? `Detected: <span class="mono">${esc(S.vncviewer)}</span>. Leave empty to auto-detect.` : (isWin() ? 'Not found automatically — paste the full path to vncviewer.exe (the standalone vncviewer64-*.exe works too).' : isMac() ? 'Not found automatically — install it with: brew install --cask tigervnc-viewer, or paste the path to the viewer.' : 'Not found automatically — install it with: sudo apt install tigervnc-viewer, or paste the path to vncviewer.')}</span></label>
      <label class="field"><span>Also scan these subnets <span class="faint">(space-separated, optional)</span></span><input type="text" id="a-nets" class="mono" value="${esc((s.extra_networks || []).join(' '))}" placeholder="192.168.1.0/24" spellcheck="false">
        <span class="hint">For a Pi plugged into a different router than this PC — e.g. the ISP's router while this PC is behind a second router.</span></label>
      <label class="check"><input type="checkbox" id="a-sync" ${s.sync_ssh_config ? 'checked' : ''}><span>Keep <span class="mono">~/.ssh/config</span> in sync <span class="hint">— adds a managed <span class="mono">Host pi</span> block with the current IP (your own entries are left alone; a backup is saved first)</span></span></label>
      <label class="check"><input type="checkbox" id="a-app" ${s.open_app_window ? 'checked' : ''}><span>Open as an app window <span class="hint">(Edge/Chrome without tabs or address bar)</span></span></label>
      <div class="banner red hidden modal-err"></div>
    </div>`,
    actions: [{ label: `${I('power')} Quit PiHarbor`, cls: 'ghost', style: 'margin-right:auto', run: async () => {
      if (!(await confirmBox('Quit PiHarbor?', 'Closes SSH sessions and stops the background app. Auto-deploy pipelines pause until you start it again.', 'Quit', true))) return false;
      await api('POST', '/api/quit');
      setTimeout(() => { document.body.innerHTML = '<div class="welcome"><h1>PiHarbor has stopped</h1><p>You can close this window. Start it again with ' + launcher() + '.</p></div>'; }, 400);
      return true;
    } }, { label: 'Cancel', value: null }, { label: 'Save', cls: 'primary', run: async (m) => api('PUT', '/api/settings', {
      vnc_viewer_path: $('#a-vnc', m).value, sync_ssh_config: $('#a-sync', m).checked, open_app_window: $('#a-app', m).checked,
      extra_networks: $('#a-nets', m).value,
    }) }],
  });
  if (res && res !== true && res.settings) {
    S.settings = res.settings; S.vncviewer = res.vncviewer;
    toast('Settings saved');
    await refreshState(); renderAll();
  }
}

// ---------------------------------------------------------------- actions
const ACTIONS = {
  scan: () => startScan(),
  'app-settings': () => appSettings(),
  login: () => promptLogin(dev()),
  async locate(btn) {
    const d = dev();
    btn && (btn.dataset.busy = 'Finding');
    const r = await withBusy(btn, () => api('POST', `/api/devices/${d.id}/locate`));
    upsertDevice(r.device); renderSidebar(); renderHead();
    toast(r.online ? `${d.name} is at ${r.device.last_ip}` : `${d.name} wasn't found. Is it powered on?`, r.online ? 'ok' : 'error');
    if (r.online && ['overview', 'services', 'pipelines'].includes(S.tab)) showTab(S.tab);
  },
  async 'native-ssh'(btn) {
    const r = await withBusy(btn, () => api('POST', `/api/devices/${dev().id}/native-ssh`));
    toast(`Opened SSH in ${r.opened}`);
  },
  async 'native-vnc'(btn) {
    try {
      const r = await withBusy(btn, () => api('POST', `/api/devices/${dev().id}/native-vnc`));
      toast(`TigerVNC → ${r.target}`);
    } catch (e) {
      if (e.code === 'no_viewer') { toast(e.message, 'error'); appSettings(); } else if (e.code === 'auth_required') promptLogin(dev()); else throw e;
    }
  },
  async 'setup-key'() {
    const d = dev();
    if (d.has_password) {
      const r = await api('POST', `/api/devices/${d.id}/setup-key`, {});
      upsertDevice(r.device); toast(r.message); renderHead(); showTab(S.tab);
    } else promptLogin(d);
  },
  async disconnect() {
    const id = dev().id;
    upsertDevice(await api('POST', `/api/devices/${id}/disconnect`));
    const t = S.terms[id];
    if (t) { t.state = 'closed'; if (t.ws) t.ws.close(); if (t.ro) t.ro.disconnect(); t.term.dispose(); delete S.terms[id]; }
    renderSidebar(); renderHead(); showTab(S.tab);
  },
  async retrust() {
    const d = dev();
    const k = await api('POST', `/api/devices/${d.id}/retrust`, {});
    const same = k.fingerprint === k.previous;
    const ok = await modal({
      title: 'Re-trust host key',
      body: `<div class="form"><p>${same ? 'The key at this address is the one you already trust.' : `The SSH server at <span class="mono">${esc(k.ip)}</span> presents a different key. Only accept it if you re-flashed or re-installed the Pi.`}</p>
        <div class="field"><span>Previously trusted</span><div class="fp">${esc(k.previous || 'none')}</div></div>
        <div class="field"><span>Now presented (${esc(k.type)})</span><div class="fp">${esc(k.fingerprint)}</div></div></div>`,
      actions: [{ label: 'Cancel', value: false }, { label: 'Trust new key', cls: same ? '' : 'danger', value: true }],
    });
    if (!ok) return;
    upsertDevice(await api('POST', `/api/devices/${d.id}/retrust`, { fingerprint: k.fingerprint, ip: k.ip }));
    toast('Host key updated'); renderAll();
  },
  async 'save-device'(btn) {
    const d = dev();
    const body = {
      name: $('#s-name').value, user: $('#s-user').value.trim(), ssh_port: +$('#s-port').value, vnc_port: +$('#s-vport').value,
      vnc_mode: $('#s-vmode').value, ssh_alias: $('#s-alias').value.trim(), hostname: $('#s-host').value.trim(),
    };
    const updated = await withBusy(btn, () => api('PATCH', `/api/devices/${d.id}`, body));
    upsertDevice(updated); toast('Saved'); renderSidebar(); renderHead(); renderSettings(updated);
  },
  async 'remove-device'() {
    const d = dev();
    if (!(await confirmBox(`Remove ${esc(d.name)}?`, 'PiHarbor forgets this Pi, its pipelines and its ssh alias. Nothing on the Pi itself changes.', 'Remove', true))) return;
    await api('DELETE', `/api/devices/${d.id}`);
    S.devices = S.devices.filter((x) => x.id !== d.id);
    S.sel = S.devices[0] ? S.devices[0].id : null; store.set('sel', S.sel);
    renderAll();
  },
  async reboot() {
    const d = dev();
    if (!(await confirmBox(`Reboot ${esc(d.name)}?`, 'Your site and services will be down for about a minute. PiHarbor will reconnect when it’s back.', 'Reboot', true))) return;
    await api('POST', `/api/devices/${d.id}/power/reboot`);
    toast('Rebooting…', 'info');
  },
  async poweroff() {
    const d = dev();
    if (!(await confirmBox(`Shut down ${esc(d.name)}?`, 'You’ll need physical access (unplug and replug power) to turn it back on.', 'Shut down', true))) return;
    await api('POST', `/api/devices/${d.id}/power/poweroff`);
    toast('Shutting down', 'info');
  },
  'refresh-ov': () => loadOverview(),
  'refresh-svc': () => loadServices(),
  'show-failed': () => { svcState(dev().id).filter = 'failed'; showTab('services'); },
  'new-pl': (btn) => newPipelineMenu(btn),
};

document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-act],[data-dev],[data-tab],[data-add],[data-copy],[data-svc],[data-logs],[data-clogs],[data-ctr],[data-pin],[data-filter],[data-term],[data-vnc],[data-logbtn],[data-pl],[data-run],[data-cancel],[data-edit-pl],[data-select-run],[data-toggle-step],[data-tab-link]');
  if (!t) return;
  const ds = t.dataset;
  try {
    if (ds.act) {
      if (ds.act === 'login' && t.closest('#modal-root')) return;
      await ACTIONS[ds.act](t);
    } else if (ds.dev) {
      S.sel = ds.dev; store.set('sel', S.sel); renderAll();
    } else if (ds.tab) showTab(ds.tab);
    else if (ds.tabLink) { e.preventDefault(); showTab(ds.tabLink); }
    else if (ds.add) addDevice(ds.add);
    else if (ds.copy !== undefined) { await navigator.clipboard.writeText(ds.copy); toast(`Copied ${ds.copy}`); }
    else if (ds.svc) await serviceAction(t, ds.svc, ds.do);
    else if (ds.logs) openLogs({ unit: ds.logs });
    else if (ds.clogs) openLogs({ container: ds.clogs });
    else if (ds.ctr) {
      const d = dev();
      await withBusy(t, () => api('POST', `/api/devices/${d.id}/docker/${encodeURIComponent(ds.ctr)}/${ds.do}`));
      toast(`${ds.ctr}: ${ds.do} ✓`); loadServices();
    } else if (ds.pin) await togglePin(ds.pin);
    else if (ds.filter) { svcState(dev().id).filter = ds.filter; renderServices(); }
    else if (ds.term) {
      const d = dev(); const tt = S.terms[d.id];
      if (ds.term === 'reconnect' && tt) connectTerm(d, tt);
      if (ds.term.startsWith('font') && tt) {
        const size = Math.max(10, Math.min(22, tt.term.options.fontSize + (ds.term === 'font+' ? 1 : -1)));
        Object.values(S.terms).forEach((x) => { x.term.options.fontSize = size; });
        store.set('fontSize', size); tt.fit.fit();
      }
    } else if (ds.vnc) {
      const d = dev(); const v = S.vnc[d.id];
      if (ds.vnc === 'connect') await vncConnect(d);
      else if (ds.vnc === 'save') {
        upsertDevice(await api('PATCH', `/api/devices/${d.id}`, { vnc_port: +$('#vnc-port').value, vnc_mode: $('#vnc-mode').value }));
        toast('Saved'); renderDisplay(dev());
      } else if (v && v.rfb) {
        if (ds.vnc === 'disconnect') { v.state = 'closing'; v.rfb.disconnect(); }
        if (ds.vnc === 'cad') v.rfb.sendCtrlAltDel();
        if (ds.vnc === 'full') $('#vncwrap').requestFullscreen();
        if (ds.vnc === 'scale') { v.rfb.scaleViewport = !v.rfb.scaleViewport; t.innerHTML = `${I('maximize')} Scale: ${v.rfb.scaleViewport ? 'fit' : '1:1'}`; }
      }
    } else if (ds.logbtn) {
      if (ds.logbtn === 'close') closeLogs();
      if (ds.logbtn === 'clear') $('#log-out').innerHTML = '';
    } else if (ds.run) { e.stopPropagation(); await withBusy(t, () => runPipeline(ds.run)); }
    else if (ds.cancel) { e.stopPropagation(); await api('POST', `/api/runs/${ds.cancel}/cancel`); }
    else if (ds.editPl) { e.stopPropagation(); await editPipeline(ds.editPl); }
    else if (ds.selectRun) await selectRun(ds.selectRun);
    else if (ds.toggleStep !== undefined) {
      const st = plState(dev().id); const i = +ds.toggleStep;
      st.open[i] = !st.open[i]; renderRun();
    } else if (ds.pl) {
      const st = plState(dev().id);
      if (st.selPl !== ds.pl) { st.selPl = ds.pl; st.run = null; renderPlList(); renderRun(); selectRun(latestRun(st, ds.pl)); }
    }
  } catch (err) {
    if (err.code === 'auth_required') promptLogin(dev());
    else toast(err.message, 'error', 6000);
  }
});

$('#btn-scan').onclick = () => startScan();
$('#btn-app-settings').onclick = () => appSettings();
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.tab === 'overview' && dev()) loadOverview(); });

// ---------------------------------------------------------------- boot
(async function boot() {
  try { await refreshState(); } catch (e) { if (e.status !== 401) $('#main').innerHTML = `<div class="welcome"><h1>PiHarbor isn't responding</h1><p>${esc(e.message)}</p></div>`; return; }
  connectEvents();
  renderAll();
}());
