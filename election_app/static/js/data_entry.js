(function () {
  const { $, fmt, api, color, banner, initials, initElections, onElectionChange } = EA;
  const tpl = (id) => document.getElementById(id).content.firstElementChild;
  const f = (row, name) => row.querySelector('[data-f="' + name + '"]');
  let regions = [];
  let current = null;   // data from /api/station/<id>
  let original = null;  // values as loaded, used by Reset
  let inputs = [];

  const regEl = () => $('#input-registered');
  const rejEl = () => $('#input-rejected');

  function setHidden(el, hide) { el.classList.toggle('hidden', hide); }

  function calculate() {
    const reg = parseInt(regEl().value, 10) || 0;
    const rej = parseInt(rejEl().value, 10) || 0;
    const votes = inputs.map((i) => parseInt(i.value, 10) || 0);
    const valid = votes.reduce((a, b) => a + b, 0);
    const cast = valid + rej;
    $('#metric-valid-votes').textContent = fmt(valid);
    $('#metric-total-cast').textContent = fmt(cast);
    $('#metric-turnout').textContent = (reg > 0 ? (100 * cast / reg).toFixed(2) : '0.00') + '%';
    $('#metric-turnout-note').textContent = 'Participation relative to ' + fmt(reg) + ' registered electors.';
    inputs.forEach((inp, i) => {
      const share = valid > 0 ? 100 * votes[i] / valid : 0;
      const row = inp.closest('tr');
      f(row, 'share').textContent = share.toFixed(2) + '%';
      f(row, 'bar').style.width = Math.min(100, share) + '%';
    });
    let problem = '';
    if (reg < 1) problem = 'Registered voters must be at least 1.';
    else if (cast > reg) problem = 'Votes plus rejected ballots (' + fmt(cast) + ') cannot exceed registered voters (' + fmt(reg) + ').';
    const save = $('#btn-save');
    if (problem) {
      setHidden($('#validation-valid'), true); setHidden($('#validation-invalid'), false);
      $('#validation-error-title').textContent = 'Validation Error: ' + problem;
      $('#validation-error-desc').textContent = cast > reg ? 'Over by ' + fmt(cast - reg) + ' ballot' + (cast - reg === 1 ? '' : 's') + '. Check the station figures before saving.' : '';
      save.disabled = true; save.classList.add('opacity-50', 'cursor-not-allowed');
    } else {
      setHidden($('#validation-invalid'), true); setHidden($('#validation-valid'), false);
      $('#validation-valid-text').textContent = 'Check passed: Total Ballots Cast (' + fmt(cast) + ') ≤ Registered Voters (' + fmt(reg) + ')';
      save.disabled = false; save.classList.remove('opacity-50', 'cursor-not-allowed');
    }
  }

  function showStation(d) {
    current = d;
    $('#ps-code').textContent = 'Code: ' + d.station.code;
    regEl().value = d.registered_voters;
    rejEl().value = d.rejected_ballots;
    const body = $('#cand-body');
    body.innerHTML = '';
    inputs = [];
    d.candidates.forEach((c) => {
      const row = tpl('tpl-cand').cloneNode(true);
      f(row, 'initials').textContent = initials(c.name);
      f(row, 'name').textContent = c.name;
      f(row, 'sub').textContent = c.party_name;
      f(row, 'party').textContent = c.party_name + (c.party === 'IND' ? '' : ' (' + c.party + ')');
      f(row, 'pdot').style.backgroundColor = color(c.party);
      f(row, 'pdot').className = 'w-2 h-2 rounded-full';
      const inp = f(row, 'input');
      inp.value = c.votes; inp.dataset.candidateId = c.candidate_id;
      inp.addEventListener('input', calculate);
      f(row, 'bar').style.backgroundColor = color(c.party);
      f(row, 'bar').classList.remove('bg-secondary');
      inputs.push(inp);
      body.appendChild(row);
    });
    original = { reg: d.registered_voters, rej: d.rejected_ballots, votes: d.candidates.map((c) => c.votes) };
    $('#ps-status').textContent = d.has_return ? '' : 'No return recorded yet for this station. Enter the figures and save.';
    calculate();
  }

  async function loadStation() {
    const id = $('#select-ps').value;
    if (!id) return;
    try { showStation(await api('/api/station/' + id + '?election_id=' + EA.currentElection())); }
    catch (e) { banner('Could not load this station: ' + e.message); }
  }
  async function loadStations(prefer) {
    const list = await api('/api/stations?constituency_id=' + $('#select-constituency').value);
    $('#select-ps').innerHTML = list.map((s) => '<option value="' + s.id + '">' + s.code + ' · ' + s.name + '</option>').join('');
    const want = list.find((s) => s.code === prefer);
    if (want) $('#select-ps').value = want.id;
  }
  async function loadConstituencies(prefer) {
    const list = await api('/api/constituencies?election_id=' + EA.currentElection() + '&region_id=' + $('#select-region').value);
    $('#select-constituency').innerHTML = list.map((c) => '<option value="' + c.id + '">' + c.name + ' (' + c.code + ')</option>').join('');
    const want = list.find((c) => c.code === prefer);
    if (want) $('#select-constituency').value = want.id;
  }

  async function save() {
    const btn = $('#btn-save');
    if (btn.disabled) return;
    const html = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="material-symbols-outlined text-[20px] animate-spin">refresh</span><span>Saving...</span>';
    try {
      const res = await api('/api/station/' + current.station.id, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          election_id: EA.currentElection(),
          registered_voters: parseInt(regEl().value, 10),
          rejected_ballots: parseInt(rejEl().value, 10) || 0,
          votes: inputs.map((i) => ({ candidate_id: Number(i.dataset.candidateId), votes: parseInt(i.value, 10) || 0 }))
        })
      });
      banner('Saved ' + res.station + ': ' + fmt(res.valid_votes) + ' valid votes, ' + fmt(res.ballots_cast) + ' ballots cast, turnout ' + res.turnout_pct.toFixed(2) + '%.', 'ok');
      await loadStation();
    } catch (e) { banner('Not saved: ' + e.message); }
    finally { btn.innerHTML = html; calculate(); }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      await initElections();
      regions = await api('/api/regions');
      $('#select-region').innerHTML = regions.map((r) => '<option value="' + r.id + '">' + r.name + ' Region</option>').join('');
      $('#select-region').value = regions.find((r) => r.name === 'Greater Accra').id;
      await loadConstituencies('ACC-012');
      await loadStations(new URLSearchParams(location.search).get('station_code') || 'ACC-012-042');
      await loadStation();
      $('#select-region').addEventListener('change', async () => { await loadConstituencies(); await loadStations(); await loadStation(); });
      $('#select-constituency').addEventListener('change', async () => { await loadStations(); await loadStation(); });
      $('#select-ps').addEventListener('change', loadStation);
      onElectionChange(async () => { await loadConstituencies(); await loadStations(); await loadStation(); });
      regEl().addEventListener('input', calculate);
      rejEl().addEventListener('input', calculate);
      $('#btn-save').addEventListener('click', save);
      $('#btn-cancel').addEventListener('click', loadStation);
      $('#btn-reset').addEventListener('click', () => {
        if (!original) return;
        regEl().value = original.reg; rejEl().value = original.rej;
        inputs.forEach((i, k) => { i.value = original.votes[k]; });
        calculate();
      });
    } catch (e) { banner('Could not reach the server: ' + e.message); }
  });
})();
