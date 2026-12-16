(function () {
  const { $, fmt, api, color, banner, initElections, onElectionChange } = EA;
  const tpl = (id) => document.getElementById(id).content.firstElementChild;
  const f = (row, name) => row.querySelector('[data-f="' + name + '"]');
  let data = null;
  let mode = 'votes';

  function renderParties() {
    const box = $('#party-list');
    box.innerHTML = '';
    data.parties.forEach((p) => {
      const row = tpl('tpl-party').cloneNode(true);
      const c = color(p.party);
      f(row, 'dot').style.backgroundColor = c;
      f(row, 'name').textContent = p.name + (p.party === 'IND' ? '' : ' (' + p.party + ')');
      if (mode === 'votes') {
        f(row, 'votes').textContent = fmt(p.votes) + ' votes (' + p.share.toFixed(1) + '%)';
        f(row, 'seats').textContent = p.seats + (p.seats === 1 ? ' seat' : ' seats');
        f(row, 'bar').style.width = Math.max(p.share, 0.4) + '%';
      } else {
        f(row, 'votes').textContent = p.seats + ' of ' + data.totals.constituencies + ' seats (' + p.seat_share.toFixed(1) + '%)';
        f(row, 'seats').textContent = p.share.toFixed(1) + '% of votes';
        f(row, 'bar').style.width = Math.max(p.seat_share, 0.4) + '%';
      }
      f(row, 'seats').style.color = c;
      f(row, 'bar').style.backgroundColor = c;
      box.appendChild(row);
    });
  }

  function render() {
    const t = data.totals;
    $('#kpi-registered').textContent = fmt(t.registered);
    $('#kpi-constituencies').textContent = fmt(t.constituencies) + ' Constituencies';
    $('#kpi-cast').textContent = fmt(t.ballots_cast);
    $('#kpi-turnout').textContent = t.turnout_pct.toFixed(2) + '%';
    $('#kpi-turnout-left').textContent = 'Ballots cast ÷ registered';
    $('#kpi-turnout-right').textContent = 'Valid + rejected';
    const lead = data.parties[0];
    $('#kpi-seats').textContent = lead ? lead.seats : 0;
    $('#kpi-seats-total').textContent = '/ ' + t.constituencies + ' Seats';
    $('#kpi-seats-label').textContent = lead ? 'Seats won by ' + lead.party : 'Seats won';
    $('#kpi-majority').textContent = data.majority ? 'Majority formed' : 'No majority';
    renderParties();

    const rbox = $('#region-list');
    rbox.innerHTML = '';
    data.regions.forEach((r) => {
      const row = tpl('tpl-region').cloneNode(true);
      f(row, 'name').textContent = r.region + ' Region';
      f(row, 'pct').textContent = r.turnout_pct.toFixed(1) + '%';
      f(row, 'bar').style.width = r.turnout_pct + '%';
      rbox.appendChild(row);
    });
    $('#region-note').textContent = '· ' + data.regions.length + ' regions';

    const cbody = $('#closest-body');
    cbody.innerHTML = '';
    data.closest.forEach((c) => {
      const row = tpl('tpl-closest').cloneNode(true);
      f(row, 'constituency').textContent = c.constituency;
      f(row, 'region').textContent = c.region + ' Region';
      f(row, 'winner').textContent = c.winner;
      f(row, 'winner-party').textContent = c.winner_party;
      f(row, 'winner-party').style.color = color(c.winner_party);
      f(row, 'runner').textContent = c.runner_up;
      f(row, 'runner-party').textContent = c.runner_up_party;
      f(row, 'runner-party').style.color = color(c.runner_up_party);
      f(row, 'wv').textContent = fmt(c.winner_votes);
      f(row, 'rv').textContent = fmt(c.runner_up_votes);
      f(row, 'margin').textContent = '+' + fmt(c.margin_votes) + ' votes (' + c.margin_pct.toFixed(2) + '%)';
      cbody.appendChild(row);
    });
    EA.exportData.closest = [['Constituency', 'Region', 'Winner', 'Winner party', 'Runner-up', 'Runner-up party', 'Winner votes', 'Runner-up votes', 'Margin votes', 'Margin %']]
      .concat(data.closest.map((c) => [c.constituency, c.region, c.winner, c.winner_party, c.runner_up, c.runner_up_party, c.winner_votes, c.runner_up_votes, c.margin_votes, c.margin_pct]));
  }

  async function load(eid) {
    try {
      data = await api('/api/dashboard?election_id=' + eid);
      render();
    } catch (e) { banner('Could not load the dashboard: ' + e.message); }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      const eid = await initElections();
      onElectionChange(load);
      $$toggle();
      await load(eid);
    } catch (e) { banner('Could not reach the server: ' + e.message); }
  });

  function $$toggle() {
    const btns = Array.from(document.querySelectorAll('#party-toggle button'));
    btns.forEach((b, i) => b.addEventListener('click', () => {
      mode = i === 0 ? 'votes' : 'seats';
      btns.forEach((x) => {
        x.classList.remove('bg-surface-container-lowest', 'text-on-surface', 'font-semibold', 'shadow-sm');
        x.classList.add('text-on-surface-variant');
      });
      b.classList.remove('text-on-surface-variant');
      b.classList.add('bg-surface-container-lowest', 'text-on-surface', 'font-semibold', 'shadow-sm');
      if (data) renderParties();
    }));
  }
})();
