(function () {
  const { $, fmt, api, color, banner, initials, surname, stripBgHex, initElections, onElectionChange } = EA;
  const tpl = (id) => document.getElementById(id).content.firstElementChild;
  const f = (row, name) => row.querySelector('[data-f="' + name + '"]');
  let regions = [];
  const CIRC = 2 * Math.PI * 38;

  async function loadRegions() {
    regions = await api('/api/regions');
    $('#sel-region').innerHTML = regions.map((r) => '<option value="' + r.id + '">' + r.name + ' Region</option>').join('');
  }
  async function loadConstituencies(keep) {
    const eid = EA.currentElection();
    const list = await api('/api/constituencies?election_id=' + eid + '&region_id=' + $('#sel-region').value);
    $('#sel-constituency').innerHTML = list.map((c) => '<option value="' + c.id + '">' + c.name + ' (' + c.code + ')</option>').join('');
    if (keep && list.some((c) => String(c.id) === String(keep))) $('#sel-constituency').value = keep;
  }

  function renderCandidates(d) {
    const body = $('#cx-body');
    body.innerHTML = '';
    d.candidates.forEach((c, i) => {
      const row = tpl('tpl-cand').cloneNode(true);
      const col = color(c.party);
      f(row, 'initials').textContent = initials(c.name);
      f(row, 'name').textContent = c.name;
      f(row, 'sub').textContent = c.party_name;
      f(row, 'party').textContent = c.party;
      stripBgHex(f(row, 'pdot')); f(row, 'pdot').style.backgroundColor = col;
      f(row, 'votes').textContent = fmt(c.votes);
      f(row, 'share').textContent = c.share.toFixed(2) + '%';
      stripBgHex(f(row, 'bar')); f(row, 'bar').classList.remove('bg-primary'); f(row, 'bar').style.backgroundColor = col;
      f(row, 'bar').style.width = Math.max(c.share, 0.3) + '%';
      if (i === 0 && c.votes > 0) {
        row.className = row.className.replace('bg-surface-container-lowest', 'bg-surface-container-low/60');
        const nameEl = f(row, 'name');
        const wrap = document.createElement('div');
        wrap.className = 'flex items-center gap-1.5 flex-wrap';
        nameEl.parentNode.insertBefore(wrap, nameEl);
        wrap.appendChild(nameEl);
        wrap.appendChild(tpl('tpl-badge').cloneNode(true));
      }
      body.appendChild(row);
    });
  }

  function renderDonut(d) {
    const svg = $('#cx-donut');
    let html = '<circle class="text-surface-container-low" cx="50" cy="50" fill="transparent" r="38" stroke="currentColor" stroke-width="12"></circle>';
    let offset = 0;
    d.candidates.forEach((c) => {
      const len = (c.share / 100) * CIRC;
      if (len > 0) html += '<circle cx="50" cy="50" fill="transparent" r="38" stroke="' + color(c.party) + '" stroke-dasharray="' + len.toFixed(2) + ' ' + CIRC.toFixed(2) + '" stroke-dashoffset="' + (-offset).toFixed(2) + '" stroke-width="12"></circle>';
      offset += len;
    });
    svg.innerHTML = html;
    $('#cx-donut-total').textContent = fmt(d.totals.valid_votes);
    const box = $('#cx-legend');
    box.innerHTML = '';
    d.candidates.forEach((c) => {
      const row = tpl('tpl-legend').cloneNode(true);
      stripBgHex(f(row, 'dot')); f(row, 'dot').style.backgroundColor = color(c.party);
      f(row, 'label').textContent = c.party + ' (' + surname(c.name) + ')';
      f(row, 'votes').textContent = fmt(c.votes);
      f(row, 'share').textContent = c.share.toFixed(2) + '%';
      box.appendChild(row);
    });
  }

  function render(d) {
    const t = d.totals, co = d.constituency;
    $('#cx-registered').textContent = fmt(t.registered);
    $('#cx-valid').textContent = fmt(t.valid_votes);
    $('#cx-rejected').textContent = fmt(t.rejected) + ' (' + t.rejected_pct.toFixed(2) + '%)';
    $('#cx-subtitle').textContent = co.name + (/constituency/i.test(co.name) ? '' : ' Constituency') + ' · ' + co.region + ' · Total Polling Stations: ' + fmt(t.stations_total);
    renderCandidates(d);
    renderDonut(d);
    $('#cx-turnout').textContent = t.turnout_pct.toFixed(2) + '%';
    $('#cx-turnout-bar').style.width = Math.min(100, t.turnout_pct) + '%';
    $('#cx-tallied').textContent = fmt(t.ballots_cast) + ' votes tallied';
    $('#cx-regs').textContent = fmt(t.registered) + ' registered voters';
    const m = d.margin;
    $('#cx-margin-votes').textContent = m ? '+' + fmt(m.votes) : 'n/a';
    $('#cx-margin-pct').textContent = m ? '(' + m.pct.toFixed(2) + '%)' : '';
    $('#cx-formula-margin').textContent = m ? '+' + fmt(m.votes) + ' votes, ' + m.pct.toFixed(2) + '%' : 'n/a';
    $('#cx-razor').style.display = m && m.pct < 1 ? '' : 'none';
    const pctCounted = t.stations_total ? Math.round(100 * t.stations / t.stations_total) : 0;
    $('#cx-counted').textContent = pctCounted + '% Counted';
    $('#cx-stations').textContent = fmt(t.stations) + ' of ' + fmt(t.stations_total) + ' Stations';
    $('#cx-code').textContent = co.code;
    EA.exportData.candidates = [['Constituency', 'Region', 'Candidate', 'Party', 'Votes', 'Vote share %']]
      .concat(d.candidates.map((c) => [co.name, co.region, c.name, c.party, c.votes, c.share]));
  }

  async function loadConstituency() {
    const id = $('#sel-constituency').value;
    if (!id) return;
    try { render(await api('/api/constituency/' + id + '?election_id=' + EA.currentElection())); }
    catch (e) { banner('Could not load this constituency: ' + e.message); }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      await initElections();
      await loadRegions();
      const want = new URLSearchParams(location.search).get('constituency');
      const defaultRegion = regions.find((r) => r.name === 'Greater Accra');
      if (want) {
        const selected = await api('/api/constituency/' + encodeURIComponent(want) + '?election_id=' + EA.currentElection());
        $('#sel-region').value = selected.constituency.region_id;
      } else if (defaultRegion) $('#sel-region').value = defaultRegion.id;
      await loadConstituencies();
      const first = Array.from($('#sel-constituency').options).find((o) => /ACC-012/.test(o.textContent));
      if (first && !want) $('#sel-constituency').value = first.value;
      if (want) $('#sel-constituency').value = want;
      await loadConstituency();
      $('#sel-region').addEventListener('change', async () => { await loadConstituencies(); await loadConstituency(); });
      $('#sel-constituency').addEventListener('change', loadConstituency);
      onElectionChange(async () => { await loadConstituencies($('#sel-constituency').value); await loadConstituency(); });
    } catch (e) { banner('Could not reach the server: ' + e.message); }
  });
})();
