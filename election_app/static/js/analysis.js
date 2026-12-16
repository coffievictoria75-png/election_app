(function () {
  const { $, fmt, api, color, banner, initElections, onElectionChange } = EA;
  const tpl = (id) => document.getElementById(id).content.firstElementChild;
  const f = (row, name) => row.querySelector('[data-f="' + name + '"]');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SHORT = { 'North East': 'North E.', 'Upper East': 'Upper E.', 'Upper West': 'Upper W.', 'Western North': 'W. North', 'Bono East': 'Bono E.', 'Greater Accra': 'G. Accra' };
  const TIER = { 1: 'bg-primary/10 text-primary font-semibold', 2: 'bg-secondary-container text-on-secondary-container', 3: 'bg-surface-container-high text-on-surface-variant', 4: 'bg-error-container text-on-error-container font-medium' };
  const PLOT = 300; // pixel height of the 0-100% plot area
  let elections = [];
  let data = null;

  function listNames(a) { return a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }

  function renderTurnout() {
    const t = data.totals, R = data.regions;
    const high = R[0], low = R[R.length - 1];
    $('#an-turnout').textContent = t.turnout_pct.toFixed(2) + '%';
    const ch = data.national_change_pts;
    $('#an-delta').textContent = ch == null ? 'No baseline election loaded' : (ch >= 0 ? '+' : '') + ch.toFixed(2) + ' pts vs baseline';
    $('#an-high').textContent = high.turnout_pct.toFixed(2) + '%';
    $('#an-high-region').textContent = high.region + ' Region';
    $('#an-low').textContent = low.turnout_pct.toFixed(2) + '%';
    $('#an-low-region').textContent = low.region + ' Region';
    $('#an-cast').textContent = fmt(t.ballots_cast);
    $('#an-reg').textContent = fmt(t.registered);
    $('#an-badge-turnout').textContent = t.turnout_pct.toFixed(1) + '%';
    $('#an-badge-seats').textContent = t.constituencies + ' Seats';
    $('#an-badge-regions').textContent = R.length + ' Regions';
    const over = R.filter((r) => r.turnout_pct > 82).map((r) => r.region);
    const gap = (t.turnout_pct - low.turnout_pct).toFixed(2);
    $('#an-insight').textContent = low.region + ' recorded the lowest turnout (' + low.turnout_pct.toFixed(2) + '%), ' + gap + ' points below the national figure of ' + t.turnout_pct.toFixed(2) + '%. ' +
      (over.length ? listNames(over) + (over.length === 1 ? ' was the only region' : ' were the only regions') + ' above 82%.' : 'No region was above 82%.');
    $('#an-chart-sub').textContent = $('select[data-election-select]').selectedOptions[0].textContent + ' vs national turnout (' + t.turnout_pct.toFixed(1) + '%)';
    $('#an-chart-avg-label').textContent = 'National Average (' + t.turnout_pct.toFixed(1) + '%)';
    $('#an-chart-low-label').textContent = low.region + ' (Lowest Turnout)';

    // chart with exact geometry: bar height = turnout% of a fixed 300px plot
    let grid = '';
    for (let v = 0; v <= 100; v += 20) {
      grid += '<div style="position:absolute;left:0;right:0;bottom:' + (v * PLOT / 100) + 'px;border-top:1px solid ' + (v === 0 ? '#bcc9c6' : '#e2e7ff') + '"><span style="position:absolute;left:-42px;top:-8px;width:34px;text-align:right;font-size:11px;color:#3d4947">' + v + '%</span></div>';
    }
    const bars = R.map((r) => {
      const h = r.turnout_pct * PLOT / 100;
      const isLow = r.region_id === low.region_id;
      const bg = isLow ? '#ba1a1a' : '#00685f';
      return '<div class="group" style="flex:1;position:relative;height:100%;min-width:0" title="' + esc(r.region) + ': ' + r.turnout_pct.toFixed(2) + '%">' +
        '<span style="position:absolute;left:0;right:0;text-align:center;bottom:' + (h + 4) + 'px;font-size:10px;font-weight:600;color:' + (isLow ? '#ba1a1a' : '#131b2e') + '">' + r.turnout_pct.toFixed(1) + '%</span>' +
        '<div style="position:absolute;bottom:0;left:50%;transform:translateX(-50%);width:100%;max-width:40px;height:' + h + 'px;background:' + bg + ';border-radius:6px 6px 0 0"></div></div>';
    }).join('');
    const names = R.map((r) => '<div style="flex:1;min-width:0;text-align:center;font-size:10px;color:#131b2e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="' + esc(r.region) + '">' + esc(SHORT[r.region] || r.region) + '</div>').join('');
    $('#an-chart-wrap').innerHTML =
      '<div style="position:relative;height:' + (PLOT + 70) + 'px;padding:0">' +
      '<div style="position:absolute;left:46px;right:8px;top:30px;height:' + PLOT + 'px">' + grid +
      '<div style="position:absolute;left:0;right:0;bottom:' + (t.turnout_pct * PLOT / 100) + 'px;border-top:2px dashed #dc2626;z-index:5;pointer-events:none"></div>' +
      '<div style="position:absolute;inset:0;display:flex;align-items:stretch;gap:8px;z-index:10">' + bars + '</div>' +
      '<div style="position:absolute;left:0;right:0;top:' + (PLOT + 8) + 'px;display:flex;gap:8px">' + names + '</div></div></div>';

    const body = $('#an-matrix-body');
    body.innerHTML = '';
    R.forEach((r) => {
      const row = tpl('tpl-matrix').cloneNode(true);
      f(row, 'dot').className = 'w-2 h-2 rounded-full ' + (r.tier === 1 ? 'bg-primary' : r.tier === 4 ? 'bg-error' : 'bg-secondary');
      f(row, 'region').textContent = r.region;
      f(row, 'reg').textContent = fmt(r.registered);
      f(row, 'cast').textContent = fmt(r.ballots_cast);
      f(row, 'rej').textContent = fmt(r.rejected);
      const tc = f(row, 'turnout');
      tc.textContent = r.turnout_pct.toFixed(2) + '%';
      tc.className = tc.className.replace(/text-primary|text-\[#d97706\]/g, '').trim() + (r.tier === 1 ? ' text-primary' : r.tier === 4 ? ' text-[#d97706]' : '');
      const cc = f(row, 'change');
      cc.className = cc.className.replace(/text-\[#15803d\]|text-error/g, '').trim();
      if (r.change_pts == null) { cc.textContent = 'n/a'; cc.classList.add('text-on-surface-variant'); }
      else { cc.textContent = (r.change_pts >= 0 ? '+' : '') + r.change_pts.toFixed(2); cc.classList.add(r.change_pts >= 0 ? 'text-[#15803d]' : 'text-error'); }
      const tr = f(row, 'tier');
      tr.className = 'px-2.5 py-0.5 rounded text-[11px] font-label-mono-sm ' + TIER[r.tier];
      tr.textContent = 'Tier ' + r.tier;
      body.appendChild(row);
    });
    $('#an-matrix-note').textContent = 'Showing ' + R.length + ' administrative regions';
    EA.exportData.regions = [['Region', 'Registered voters', 'Ballots cast', 'Rejected ballots', 'Turnout %', 'Change vs baseline (pts)', 'Tier']]
      .concat(R.map((r) => [r.region, r.registered, r.ballots_cast, r.rejected, r.turnout_pct, r.change_pts == null ? '' : r.change_pts, r.tier]));
  }

  const CARD = 'p-space-lg rounded-xl bg-surface-container-lowest shadow-sm flex flex-col justify-between';
  const LBL = 'font-label-mono-sm text-label-mono-sm text-on-surface-variant uppercase tracking-wider';
  const TH = 'py-3 px-4 text-xs uppercase tracking-wider text-on-surface-variant font-bold bg-surface-container-low';

  function renderPerformance() {
    const P = data.parties, m = data.margin;
    const cards = P.map((p) => '<div class="' + CARD + '"><div class="' + LBL + '" style="display:flex;align-items:center;gap:8px"><span style="width:12px;height:12px;border-radius:3px;background:' + color(p.party) + '"></span>' + esc(p.party === 'IND' ? 'Independents' : p.party) + ' valid share</div>' +
      '<div class="my-space-sm"><div class="font-display-lg text-display-lg text-on-surface tracking-tight">' + p.share.toFixed(1) + '%</div>' +
      '<div class="font-body-sm text-body-sm text-on-surface-variant">' + fmt(p.votes) + ' votes</div></div>' +
      '<div class="font-label-mono-sm text-label-mono-sm text-on-surface-variant">' + p.seats + (p.seats === 1 ? ' seat won' : ' seats won') + '</div></div>').join('');
    const margin = m ? '<div class="' + CARD + '"><div class="' + LBL + '">National net margin</div><div class="my-space-sm"><div class="font-display-lg text-display-lg text-on-surface tracking-tight">+' + fmt(m.votes) + '</div>' +
      '<div class="font-body-sm text-body-sm text-on-surface-variant">' + esc(m.first) + ' ahead of ' + esc(m.second) + ' by ' + m.pct_points.toFixed(2) + ' points</div></div></div>' : '';
    const maxSeats = Math.max(...data.party_regions.map((r) => r.constituencies), 1);
    const rows = data.party_regions.slice().sort((a, b) => b.npp_seats - a.npp_seats || a.ndc_seats - b.ndc_seats).map((r) => {
      const w = (n) => (100 * n / maxSeats) + '%';
      return '<tr class="hover:bg-surface-container-low transition-colors"><td class="py-3 px-4 font-medium">' + esc(r.region) + '</td>' +
        '<td class="py-3 px-4" style="width:46%"><div style="display:flex;height:14px;border-radius:4px;overflow:hidden;background:#eaedff">' +
        '<div style="width:' + w(r.npp_seats) + ';background:' + color('NPP') + '"></div><div style="width:' + w(r.ndc_seats) + ';background:' + color('NDC') + '"></div><div style="width:' + w(r.other_seats) + ';background:#9333EA"></div></div></td>' +
        '<td class="py-3 px-4 text-right font-label-mono-md text-label-mono-md">' + r.npp_seats + '</td><td class="py-3 px-4 text-right font-label-mono-md text-label-mono-md">' + r.ndc_seats + '</td>' +
        '<td class="py-3 px-4 text-right font-label-mono-md text-label-mono-md">' + r.other_seats + '</td></tr>';
    }).join('');
    $('#tab-panel-performance').innerHTML =
      '<div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-space-md">' + cards + margin + '</div>' +
      '<div class="p-space-lg rounded-xl bg-surface-container-lowest shadow-sm flex flex-col gap-space-md"><div class="flex flex-col"><span class="font-headline-md text-headline-md text-on-surface">Seats won in each region</span>' +
      '<span class="font-body-sm text-body-sm text-on-surface-variant">Bars show each region\'s seats split between NPP, NDC and others, from the results table.</span></div>' +
      '<div class="w-full overflow-x-auto"><table class="w-full text-left border-collapse"><thead><tr><th class="' + TH + '">Region</th><th class="' + TH + '">Seat split</th><th class="' + TH + ' text-right">NPP</th><th class="' + TH + ' text-right">NDC</th><th class="' + TH + ' text-right">Other</th></tr></thead>' +
      '<tbody class="divide-y divide-surface-container-low">' + rows + '</tbody></table></div></div>';
  }

  function renderRegional() {
    const rows = data.party_regions.map((r) => {
      const bar = (v, c) => '<div style="display:flex;align-items:center;gap:8px"><div style="flex:1;height:8px;border-radius:4px;background:#eaedff;overflow:hidden"><div style="width:' + (v || 0) + '%;height:100%;background:' + c + '"></div></div><span class="font-label-mono-sm text-label-mono-sm" style="width:46px;text-align:right">' + (v == null ? 'n/a' : v.toFixed(1) + '%') + '</span></div>';
      return '<tr class="hover:bg-surface-container-low transition-colors"><td class="py-3 px-4 font-medium">' + esc(r.region) + '</td><td class="py-3 px-4 text-right font-label-mono-md text-label-mono-md">' + r.constituencies + '</td>' +
        '<td class="py-3 px-4" style="min-width:190px">' + bar(r.turnout_pct, '#00685f') + '</td><td class="py-3 px-4" style="min-width:190px">' + bar(r.npp_two_party_pct, color('NPP')) + '</td></tr>';
    }).join('');
    $('#tab-panel-regional').innerHTML =
      '<div class="p-space-lg rounded-xl bg-surface-container-lowest shadow-sm flex flex-col gap-space-md"><div class="flex flex-col"><span class="font-headline-md text-headline-md text-on-surface">Regional Comparison Overview</span>' +
      '<span class="font-body-sm text-body-sm text-on-surface-variant">Turnout and the NPP share of the NPP and NDC vote, side by side. Regions are sorted by NPP share.</span></div>' +
      '<div class="w-full overflow-x-auto"><table class="w-full text-left border-collapse"><thead><tr><th class="' + TH + '">Region</th><th class="' + TH + ' text-right">Seats</th><th class="' + TH + '">Turnout</th><th class="' + TH + '">NPP share of two-party vote</th></tr></thead>' +
      '<tbody class="divide-y divide-surface-container-low">' + rows + '</tbody></table></div></div>';
  }

  function fillBaseline(eid) {
    const sel = $('#an-baseline');
    const others = elections.filter((e) => e.id !== eid);
    sel.innerHTML = others.length
      ? '<option value="">No baseline</option>' + others.map((e) => '<option value="' + e.id + '">' + e.label + ' baseline</option>').join('')
      : '<option value="">No baseline election loaded</option>';
  }

  async function load(eid) {
    try {
      const b = $('#an-baseline').value;
      data = await api('/api/analysis?election_id=' + eid + (b ? '&baseline_id=' + b : ''));
      renderTurnout(); renderPerformance(); renderRegional();
    } catch (e) { banner('Could not load the analysis: ' + e.message); }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      const eid = await initElections();
      elections = await api('/api/elections');
      fillBaseline(eid);
      onElectionChange((id) => { fillBaseline(id); load(id); });
      $('#an-baseline').addEventListener('change', () => load(EA.currentElection()));
      await load(eid);
    } catch (e) { banner('Could not reach the server: ' + e.message); }
  });
})();
