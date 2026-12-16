/* Shared helpers for all four pages. */
window.EA = (function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const COLORS = { NPP: '#2563EB', NDC: '#16A34A', CPP: '#DC2626', LPG: '#D97706', IND: '#9333EA' };
  const color = (p) => COLORS[p] || '#64748B';
  const KEY = 'ea_election';
  let elections = [];
  const exportData = {};

  async function api(path, opts) {
    const res = await fetch(path, opts);
    let body = null;
    try { body = await res.json(); } catch (e) { /* not json */ }
    if (!res.ok) throw new Error((body && body.error) || 'Request failed (' + res.status + ')');
    return body;
  }

  function banner(msg, kind) {
    let el = document.getElementById('ea-banner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ea-banner';
      el.setAttribute('role', 'alert');
      el.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:9999;max-width:640px;padding:12px 18px;border-radius:10px;font:500 14px Inter,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.18);cursor:pointer';
      el.addEventListener('click', () => el.remove());
      document.body.appendChild(el);
    }
    const ok = kind === 'ok';
    el.style.background = ok ? '#dcfce7' : '#ffdad6';
    el.style.color = ok ? '#14532d' : '#93000a';
    el.textContent = msg;
    clearTimeout(el._t);
    el._t = setTimeout(() => el.remove(), ok ? 4000 : 9000);
  }

  function initials(name) {
    const p = String(name).trim().split(/\s+/);
    return (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  const surname = (name) => String(name).trim().split(/\s+/).slice(-1)[0];
  const stripBgHex = (el) => { el.className = el.className.split(/\s+/).filter((c) => !/^bg-\[#/.test(c)).join(' '); };

  async function initElections() {
    elections = await api('/api/elections');
    let id = Number(localStorage.getItem(KEY));
    if (!elections.some((e) => e.id === id)) id = elections[0].id;
    $$('select[data-election-select]').forEach((sel) => {
      sel.innerHTML = elections.map((e) => '<option value="' + e.id + '">' + e.label + '</option>').join('');
      sel.value = id;
    });
    return id;
  }
  function onElectionChange(cb) {
    $$('select[data-election-select]').forEach((sel) => sel.addEventListener('change', () => {
      localStorage.setItem(KEY, sel.value);
      $$('select[data-election-select]').forEach((o) => { o.value = sel.value; });
      cb(Number(sel.value));
    }));
  }
  const currentElection = () => {
    const s = $('select[data-election-select]');
    return s ? Number(s.value) : null;
  };

  function toCsv(rows) {
    const esc = (v) => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return rows.map((r) => r.map(esc).join(',')).join('\n');
  }
  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  }

  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-export]');
    if (!b) return;
    const kind = b.getAttribute('data-export');
    if (kind === 'print') window.print();
    else if (kind === 'dataset') window.location.href = '/api/export/constituencies.csv?election_id=' + (currentElection() || '');
    else if (exportData[kind]) download(kind + '.csv', toCsv(exportData[kind]));
  });

  return { $, $$, fmt, color, api, banner, initials, surname, stripBgHex, initElections, onElectionChange, currentElection, exportData };
})();
