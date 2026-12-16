(function () {
  const { $, fmt, api, banner, initElections, onElectionChange, currentElection } = EA;
  const page = document.body.id;
  let regions = [];
  let constituencies = [];
  let parties = [];
  let currentPage = 1;
  let totalPages = 1;
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const params = (extra) => {
    const p = new URLSearchParams({ election_id: currentElection(), ...extra });
    return p.toString();
  };

  async function loadFilters() {
    regions = await api('/api/regions');
    $('#filter-region').innerHTML = '<option value="">All regions</option>' + regions.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join('');
    if ($('#filter-constituency')) $('#filter-constituency').innerHTML = '<option value="">All constituencies</option>';
    if (page === 'page-candidates') {
      const result = await api('/api/parties?election_id=' + currentElection());
      parties = result.rows;
      $('#filter-party').innerHTML = '<option value="">All parties</option>' + parties.map((p) => `<option value="${p.id || 'IND'}">${esc(p.name)} (${esc(p.abbreviation)})</option>`).join('');
    }
    await loadConstituencies();
  }

  async function loadConstituencies() {
    if (!$('#filter-constituency')) return;
    const rid = $('#filter-region').value;
    const query = params({ ...(rid ? { region_id: rid } : {}) });
    constituencies = await api('/api/constituencies?' + query);
    const selected = $('#filter-constituency').value;
    $('#filter-constituency').innerHTML = '<option value="">All constituencies</option>' + constituencies.map((c) => `<option value="${c.id}">${esc(c.name)} (${esc(c.code)})</option>`).join('');
    if (constituencies.some((c) => String(c.id) === selected)) $('#filter-constituency').value = selected;
  }

  function stationRow(s) {
    const result = s.registered_voters == null
      ? '<span class="text-on-surface-variant">No return</span>'
      : `${fmt(s.registered_voters)}<div class="text-xs text-on-surface-variant">${fmt(s.valid_votes)} valid · ${fmt(s.rejected_ballots)} rejected</div>`;
    return `<tr class="border-b border-outline-variant/50 hover:bg-surface-container-low"><td class="py-space-md pr-4"><a class="font-semibold text-primary hover:underline" href="/data-entry?station_code=${encodeURIComponent(s.code)}">${esc(s.code)}</a><div class="text-body-sm text-on-surface-variant">${esc(s.name)}</div></td><td class="py-space-md pr-4">${esc(s.constituency)}<div class="text-xs text-on-surface-variant">${esc(s.constituency_code)}</div></td><td class="py-space-md pr-4">${esc(s.region)}</td><td class="py-space-md pr-4 text-right">${result}</td><td class="py-space-md pr-4 text-right">${s.ballots_cast == null ? '—' : fmt(s.ballots_cast)}</td><td class="py-space-md text-right font-semibold">${s.turnout_pct == null ? '—' : Number(s.turnout_pct).toFixed(2) + '%'}</td></tr>`;
  }

  function candidateRow(c) {
    return `<tr class="border-b border-outline-variant/50 hover:bg-surface-container-low"><td class="py-space-md pr-4 font-semibold">${esc(c.name)}</td><td class="py-space-md pr-4"><span class="inline-flex rounded-full bg-secondary-container px-2 py-1 text-xs font-semibold">${esc(c.party)} · ${esc(c.party_name)}</span></td><td class="py-space-md pr-4"><a class="text-primary hover:underline" href="/constituencies?constituency=${c.constituency_id}">${esc(c.constituency)}</a><div class="text-xs text-on-surface-variant">${esc(c.constituency_code)}</div></td><td class="py-space-md pr-4">${esc(c.region)}</td><td class="py-space-md text-right font-semibold">${fmt(c.votes)}</td></tr>`;
  }

  function partyRow(p) {
    return `<tr class="border-b border-outline-variant/50 hover:bg-surface-container-low"><td class="py-space-md pr-4 font-semibold">${esc(p.name)}</td><td class="py-space-md pr-4"><span class="rounded-full bg-secondary-container px-2 py-1 text-xs font-semibold">${esc(p.abbreviation)}</span></td><td class="py-space-md pr-4 text-right">${fmt(p.candidates)}</td><td class="py-space-md pr-4 text-right">${fmt(p.votes)}</td><td class="py-space-md pr-4 text-right">${Number(p.vote_share).toFixed(2)}%</td><td class="py-space-md text-right font-semibold">${fmt(p.seats)}</td></tr>`;
  }

  async function loadStations() {
    const query = params({
      page: currentPage, page_size: 25, q: $('#catalog-search').value.trim(),
      ...( $('#filter-region').value ? { region_id: $('#filter-region').value } : {}),
      ...( $('#filter-constituency').value ? { constituency_id: $('#filter-constituency').value } : {})
    });
    const data = await api('/api/polling-stations?' + query);
    totalPages = Math.max(1, data.pages);
    $('#metric-total').textContent = fmt(data.total);
    $('#metric-returns').textContent = fmt(data.summary.stations_with_returns);
    $('#metric-turnout').textContent = data.summary.average_turnout == null ? '—' : Number(data.summary.average_turnout).toFixed(2) + '%';
    $('#catalog-body').innerHTML = data.rows.length ? data.rows.map(stationRow).join('') : '<tr><td colspan="6" class="py-space-lg text-on-surface-variant">No polling stations match these filters.</td></tr>';
    $('#catalog-note').textContent = `${fmt(data.total)} polling stations · Showing ${fmt(data.rows.length)} per page`;
    updatePager(data);
    EA.exportData.stations = [['Station code', 'Station', 'Constituency', 'Region', 'Registered voters', 'Valid votes', 'Rejected ballots', 'Ballots cast', 'Turnout %']]
      .concat(data.rows.map((s) => [s.code, s.name, s.constituency, s.region, s.registered_voters, s.valid_votes, s.rejected_ballots, s.ballots_cast, s.turnout_pct]));
  }

  async function loadCandidates() {
    const query = params({
      q: $('#catalog-search').value.trim(),
      ...( $('#filter-region').value ? { region_id: $('#filter-region').value } : {}),
      ...( $('#filter-constituency').value ? { constituency_id: $('#filter-constituency').value } : {}),
      ...( $('#filter-party').value === 'IND' ? { party: 'IND' } : ($('#filter-party').value ? { party_id: $('#filter-party').value } : {}))
    });
    const data = await api('/api/candidates?' + query);
    $('#metric-total').textContent = fmt(data.total);
    $('#metric-parties').textContent = fmt(new Set(data.rows.map((r) => r.party)).size);
    $('#metric-votes').textContent = fmt(data.rows.reduce((sum, r) => sum + Number(r.votes), 0));
    $('#catalog-body').innerHTML = data.rows.length ? data.rows.map(candidateRow).join('') : '<tr><td colspan="5" class="py-space-lg text-on-surface-variant">No candidates match these filters.</td></tr>';
    $('#catalog-note').textContent = `${fmt(data.total)} candidates · Select a candidate constituency to view full results`;
    $('#catalog-page-label').textContent = `${fmt(data.total)} candidates`;
    $('#catalog-prev').disabled = true; $('#catalog-next').disabled = true;
    EA.exportData.candidates = [['Candidate', 'Party', 'Constituency', 'Region', 'Votes']].concat(data.rows.map((r) => [r.name, r.party, r.constituency, r.region, r.votes]));
  }

  async function loadParties() {
    const data = await api('/api/parties?election_id=' + currentElection());
    const needle = $('#catalog-search').value.trim().toLowerCase();
    const rows = data.rows.filter((p) => !needle || `${p.name} ${p.abbreviation}`.toLowerCase().includes(needle));
    $('#metric-total').textContent = fmt(data.rows.length);
    $('#metric-votes').textContent = fmt(data.total_votes);
    $('#metric-seats').textContent = fmt(data.rows.reduce((sum, p) => sum + Number(p.seats), 0));
    $('#catalog-body').innerHTML = rows.length ? rows.map(partyRow).join('') : '<tr><td colspan="6" class="py-space-lg text-on-surface-variant">No parties match this search.</td></tr>';
    $('#catalog-note').textContent = `${fmt(rows.length)} parties · ${fmt(data.total_votes)} total votes`;
    $('#catalog-page-label').textContent = `${fmt(rows.length)} parties`;
    $('#catalog-prev').disabled = true; $('#catalog-next').disabled = true;
    EA.exportData.parties = [['Party', 'Abbreviation', 'Candidates', 'Votes', 'Vote share %', 'Seats']].concat(rows.map((p) => [p.name, p.abbreviation, p.candidates, p.votes, p.vote_share, p.seats]));
  }

  function updatePager(data) {
    $('#catalog-page-label').textContent = `Page ${data.page} of ${Math.max(1, data.pages)}`;
    $('#catalog-prev').disabled = data.page <= 1;
    $('#catalog-next').disabled = data.page >= data.pages;
  }

  async function load() {
    try {
      if (page === 'page-polling-stations') await loadStations();
      else if (page === 'page-candidates') await loadCandidates();
      else await loadParties();
    } catch (e) { banner('Could not load records: ' + e.message); }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      await initElections();
      const exportType = {
        'page-polling-stations': ['stations', 'Export stations CSV'],
        'page-candidates': ['candidates', 'Export candidates CSV'],
        'page-political-parties': ['parties', 'Export parties CSV']
      }[page];
      const headerExport = document.querySelector('header [data-export="dataset"]');
      if (headerExport && exportType) {
        headerExport.dataset.export = exportType[0];
        const label = headerExport.querySelector('span:last-child');
        if (label) label.textContent = exportType[1];
      }
      if (page !== 'page-political-parties') await loadFilters();
      $('#catalog-search-button').addEventListener('click', () => { currentPage = 1; load(); });
      $('#catalog-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') { currentPage = 1; load(); } });
      $('#catalog-prev').addEventListener('click', () => { currentPage = Math.max(1, currentPage - 1); load(); });
      $('#catalog-next').addEventListener('click', () => { currentPage = Math.min(totalPages, currentPage + 1); load(); });
      if ($('#filter-region')) $('#filter-region').addEventListener('change', async () => { await loadConstituencies(); currentPage = 1; load(); });
      if ($('#filter-constituency')) $('#filter-constituency').addEventListener('change', () => { currentPage = 1; load(); });
      if ($('#filter-party')) $('#filter-party').addEventListener('change', load);
      onElectionChange(async () => { currentPage = 1; if (page !== 'page-political-parties') await loadFilters(); load(); });
      await load();
    } catch (e) { banner('Could not reach the server: ' + e.message); }
  });
})();
