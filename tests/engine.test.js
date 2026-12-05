import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, breakCountdownInfo, formatLocalDateTime, initialLiveState, courtPositions, getRecentRallies } from '../lib/engine.js';

function mk(discipline, scoring_method, scoring_type = 'sets', win_point = 21, interval_point = 11) {
  const dbl = ['MD', 'WD', 'XD'].includes(discipline);
  return {
    match_number: 'T-1',
    discipline,
    rules: { scoring_method, scoring_type, win_point, interval_point, max_point: null },
    teams: {
      team_a: { p1: 'Budi', p2: dbl ? 'Agus' : null, club: 'A' },
      team_b: { p1: 'Hendro', p2: dbl ? 'Rudy' : null, club: 'B' },
    },
    court_number: 3,
    live_state: initialLiveState(),
  };
}
function act(m, type, payload) {
  const r = applyAction(m, { type, payload });
  m.live_state = r.live_state;
  m.teams = r.teams;
  return r;
}
const start = (m, server = 'a1', receiver = 'b1') =>
  act(m, 'SETUP_START', { left: 'a', positions: { a: { even: 'a1', odd: 'a2' }, b: { even: 'b1', odd: 'b2' } }, server_id: server, receiver_id: receiver });

test('rally point doubles: serving team wins -> server switches court', () => {
  const m = mk('MD', 'rally_point');
  start(m);
  act(m, 'WIN_RALLY', { side: 'left' });
  const st = m.live_state;
  assert.deepEqual(st.score, { a: 1, b: 0 });
  assert.equal(st.service_status.player_id, 'a1');
  assert.deepEqual(st.positions.a, { even: 'a2', odd: 'a1' });
  assert.equal(st.service_status.receiver_id, 'b2'); // diagonal odd court
});

test('rally point doubles: receiving team wins -> serve passes by parity', () => {
  const m = mk('MD', 'rally_point');
  start(m);
  act(m, 'WIN_RALLY', { team: 'b' });
  const ss = m.live_state.service_status;
  assert.equal(ss.side, 'b');
  assert.equal(ss.player_id, 'b2'); // b score 1 -> odd court -> b2
  assert.equal(ss.receiver_id, 'a2');
  assert.deepEqual(m.live_state.positions.b, { even: 'b1', odd: 'b2' });
});

test('side out doubles: opening serve starts at 2nd serve, then opponent gets 1st -> 2nd -> side-out', () => {
  const m = mk('MD', 'side_out', 'continuous', 30, 15);
  start(m);
  // Opening serve of the match starts directly at 2nd serve (turn === 2)
  assert.equal(m.live_state.service_status.turn, 2);
  assert.equal(m.live_state.service_status.player_id, 'a1');

  // Team A loses opening rally -> immediately side-out to Team B as 1st serve
  let r = act(m, 'WIN_RALLY', { team: 'b' });
  assert.equal(r.event_type, 'SIDE_OUT');
  assert.deepEqual(m.live_state.score, { a: 0, b: 0 });
  assert.equal(m.live_state.service_status.side, 'b');
  assert.equal(m.live_state.service_status.turn, 1);
  assert.equal(m.live_state.service_status.player_id, 'b1');

  // Team B wins a point on 1st serve -> stays 1st serve, switches court
  act(m, 'WIN_RALLY', { team: 'b' });
  assert.deepEqual(m.live_state.score, { a: 0, b: 1 });
  assert.equal(m.live_state.service_status.turn, 1);

  // Team B loses 1st serve -> moves to 2nd serve (partner b2)
  r = act(m, 'WIN_RALLY', { team: 'a' });
  assert.equal(r.event_type, 'SIDE_OUT_2ND');
  assert.equal(m.live_state.service_status.side, 'b');
  assert.equal(m.live_state.service_status.turn, 2);
  assert.equal(m.live_state.service_status.player_id, 'b2');

  // Team B loses 2nd serve -> side-out back to Team A as 1st serve
  r = act(m, 'WIN_RALLY', { team: 'a' });
  assert.equal(r.event_type, 'SIDE_OUT');
  assert.equal(m.live_state.service_status.side, 'a');
  assert.equal(m.live_state.service_status.turn, 1);
});

test('interval at interval_point locks scoring and swaps on continuous (120s for continuous, 60s for sets)', () => {
  const m = mk('MS', 'rally_point', 'continuous', 30, 15);
  start(m);
  for (let i = 0; i < 15; i += 1) act(m, 'WIN_RALLY', { team: 'a' });
  assert.equal(m.live_state.phase, 'interval');
  assert.deepEqual(m.live_state.interval_score, { a: 15, b: 0 });
  // Continuous interval must be 120 seconds (2 minutes)
  const btCont = breakCountdownInfo(m);
  assert.equal(btCont.targetSec, 120);
  assert.throws(() => act(m, 'WIN_RALLY', { team: 'a' }));
  act(m, 'CONFIRM_INTERVAL');
  assert.equal(m.live_state.sides.left, 'b');
  assert.equal(m.live_state.phase, 'live');
  act(m, 'WIN_RALLY', { team: 'b' });
  assert.deepEqual(m.live_state.interval_score, { a: 15, b: 0 });

  // Sets interval must be 60 seconds (1 minute)
  const mSets = mk('MS', 'rally_point', 'sets', 21, 11);
  start(mSets);
  for (let i = 0; i < 11; i += 1) act(mSets, 'WIN_RALLY', { team: 'a' });
  assert.equal(mSets.live_state.phase, 'interval');
  const btSets = breakCountdownInfo(mSets);
  assert.equal(btSets.targetSec, 60);
});

test('sets: deuce, set break, next set, finish', () => {
  const m = mk('MS', 'rally_point', 'sets', 21, 11);
  start(m);
  const play = (t, n) => {
    for (let i = 0; i < n; i += 1) {
      if (m.live_state.phase === 'interval') act(m, 'CONFIRM_INTERVAL');
      act(m, 'WIN_RALLY', { team: t });
    }
  };
  play('a', 20);
  play('b', 20);
  assert.equal(m.live_state.phase, 'live'); // 20-20
  play('a', 1);
  assert.equal(m.live_state.phase, 'live'); // 21-20 deuce
  play('a', 1);
  assert.equal(m.live_state.phase, 'set_break');
  assert.deepEqual(m.live_state.sets, { a: 1, b: 0 });
  act(m, 'NEXT_SET');
  assert.equal(m.live_state.phase, 'setup');
  assert.equal(m.live_state.sides.left, 'b');
  act(m, 'SETUP_START', { left: 'b', server_id: 'a1' });
  play('a', 21);
  assert.equal(m.live_state.phase, 'finished');
  assert.equal(m.live_state.winner, 'a');
});

test('screen positions mapping', () => {
  const m = mk('MD', 'rally_point');
  start(m);
  const cp = courtPositions(m);
  assert.equal(cp.left_bottom, 'a1'); // left team right court = bottom
  assert.equal(cp.right_top, 'b1'); // right team right court = top
});


test('Rally & Serve History tracking: records winner, server, second serve, side out, and recent rallies', () => {
  const m = mk('MD', 'rally_point');
  start(m);

  // Initial check: empty history
  assert.deepEqual(m.live_state.rally_history, []);
  assert.deepEqual(getRecentRallies(m, 10), []);

  // 1. Serving team A wins rally -> score 1-0, server_won: true, side_out: false
  act(m, 'WIN_RALLY', { team: 'a' });
  assert.equal(m.live_state.rally_history.length, 1);
  const r1 = m.live_state.rally_history[0];
  assert.equal(r1.rally_number, 1);
  assert.equal(r1.server_side, 'a');
  assert.equal(r1.winner, 'a');
  assert.equal(r1.server_won, true);
  assert.equal(r1.side_out, false);
  assert.deepEqual(r1.score, { a: 1, b: 0 });
  assert.deepEqual(r1.point_delta, { a: 1, b: 0 });

  // 2. Receiving team B wins rally -> score 1-1, server_won: false, side_out: true (pindah servis)
  act(m, 'WIN_RALLY', { team: 'b' });
  assert.equal(m.live_state.rally_history.length, 2);
  const r2 = m.live_state.rally_history[1];
  assert.equal(r2.rally_number, 2);
  assert.equal(r2.server_side, 'a');
  assert.equal(r2.winner, 'b');
  assert.equal(r2.server_won, false);
  assert.equal(r2.side_out, true);
  assert.deepEqual(r2.score, { a: 1, b: 1 });
  assert.deepEqual(r2.point_delta, { a: 0, b: 1 });

  // 3. Team B is now serving and wins rally -> score 1-2
  act(m, 'WIN_RALLY', { team: 'b' });
  assert.equal(m.live_state.rally_history.length, 3);
  const r3 = m.live_state.rally_history[2];
  assert.equal(r3.server_side, 'b');
  assert.equal(r3.winner, 'b');
  assert.equal(r3.server_won, true);
  assert.deepEqual(r3.score, { a: 1, b: 2 });

  // Play 10 more rallies
  for (let i = 0; i < 10; i += 1) {
    act(m, 'WIN_RALLY', { team: i % 2 === 0 ? 'a' : 'b' });
  }
  assert.equal(m.live_state.rally_history.length, 13);

  // getRecentRallies(m, 10) returns only the last 10 rallies
  const last10 = getRecentRallies(m, 10);
  assert.equal(last10.length, 10);
  assert.equal(last10[0].rally_number, 4);
  assert.equal(last10[9].rally_number, 13);
});

test('Side-Out Doubles: records 2nd serve and side out correctly in rally history', () => {
  const m = mk('MD', 'side_out', 'continuous', 30, 15);
  start(m);

  // In side-out doubles opening serve, Team A starts at 2nd serve
  // Rally 1: Team A loses rally -> side-out to Team B (no score change)
  act(m, 'WIN_RALLY', { team: 'b' });
  assert.equal(m.live_state.rally_history.length, 1);
  const r1 = m.live_state.rally_history[0];
  assert.equal(r1.server_side, 'a');
  assert.equal(r1.server_turn, 2);
  assert.equal(r1.winner, 'b');
  assert.equal(r1.side_out, true);
  assert.deepEqual(r1.score, { a: 0, b: 0 });

  // Rally 2: Team B serving 1st serve, wins rally -> score 0-1
  act(m, 'WIN_RALLY', { team: 'b' });
  const r2 = m.live_state.rally_history[1];
  assert.equal(r2.server_side, 'b');
  assert.equal(r2.server_turn, 1);
  assert.equal(r2.winner, 'b');
  assert.equal(r2.server_won, true);
  assert.deepEqual(r2.score, { a: 0, b: 1 });

  // Rally 3: Team B loses rally -> moves to 2nd serve of Team B (no score change)
  act(m, 'WIN_RALLY', { team: 'a' });
  const r3 = m.live_state.rally_history[2];
  assert.equal(r3.server_side, 'b');
  assert.equal(r3.second_serve, true);
  assert.equal(r3.event, 'SIDE_OUT_2ND');
  assert.deepEqual(r3.score, { a: 0, b: 1 });
});

test('Shuttlecock usage counter & local date time formatting', () => {
  const m = mk('MD', 'rally_point', 'sets', 21, 11);
  assert.equal(m.live_state.shuttlecock_count, 0);

  // Starting the match initializes shuttlecock_count to 1
  start(m);
  assert.equal(m.live_state.shuttlecock_count, 1);

  // Referee increments shuttlecock usage (+1)
  const addRes = act(m, 'SHUTTLECOCK', { delta: 1 });
  assert.equal(addRes.event_type, 'SHUTTLECOCK_ADD');
  assert.equal(m.live_state.shuttlecock_count, 2);

  // Referee decrements shuttlecock usage (-1)
  const subRes = act(m, 'SHUTTLECOCK', { delta: -1 });
  assert.equal(subRes.event_type, 'SHUTTLECOCK_SUB');
  assert.equal(m.live_state.shuttlecock_count, 1);

  // Direct count via OVERRIDE
  act(m, 'OVERRIDE', { shuttlecock_count: 5 });
  assert.equal(m.live_state.shuttlecock_count, 5);

  // Format local date time produces standard YYYY-MM-DD HH:mm:ss
  const formatted = formatLocalDateTime('2026-11-08T04:54:19.000Z');
  assert.match(formatted, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal(formatLocalDateTime(''), '');
});

test('BWF / PBSI Penalty Cards (Yellow, Red & Black Card / Disqualification)', () => {
  // 1. Rally Point Mode: Yellow Card (warning, no score change) & Red Card (fault -> +1 point & service to opponent)
  const m = mk('MD', 'rally_point', 'sets', 21, 11);
  start(m);

  // Team A is serving at 0-0. Issue Yellow Card to Team A (a1)
  const ycRes = act(m, 'ISSUE_CARD', {
    card_type: 'yellow',
    team: 'a',
    player_id: 'a1',
    reason: 'Menunda jalannya pertandingan (Delaying Play — Law 16.4)',
  });
  assert.equal(ycRes.event_type, 'YELLOW_CARD');
  assert.deepEqual(m.live_state.score, { a: 0, b: 0 });
  assert.equal(m.live_state.cards.length, 1);
  assert.equal(m.live_state.cards[0].type, 'yellow');
  assert.equal(m.live_state.cards[0].team, 'a');
  assert.equal(m.live_state.cards[0].player_name, 'Budi');

  // Issue Red Card to Team A (a1) -> Fault for Misconduct (BWF Law 16.7.1.2)
  // Opponent (Team B) receives +1 point (score 0-1) & service transfers to Team B!
  const rcRes = act(m, 'ISSUE_CARD', {
    card_type: 'red',
    team: 'a',
    player_id: 'a1',
    reason: 'Pelanggaran berulang setelah Kartu Kuning',
  });
  assert.equal(rcRes.event_type, 'RED_CARD');
  assert.deepEqual(m.live_state.score, { a: 0, b: 1 });
  assert.equal(m.live_state.service_status.player_id, 'b2'); // B scores 1 (odd court)
  assert.equal(m.live_state.cards.length, 2);
  assert.equal(m.live_state.cards[1].type, 'red');
  assert.equal(m.live_state.rally_history.length, 1);
  assert.equal(m.live_state.rally_history[0].penalty_card, 'red');
  assert.equal(m.live_state.rally_history[0].offender_team, 'a');

  // 2. Side-Out Doubles: Red Card on serving team causes side-out / 2nd serve; Red Card on receiving team gives +1 point to server
  const mSide = mk('MD', 'side_out', 'continuous', 30, 15);
  start(mSide);
  // Team A starts at 2nd serve (0-0). Red card on Team A -> Fault -> Side-Out to Team B (still 0-0)
  act(mSide, 'ISSUE_CARD', {
    card_type: 'red',
    team: 'a',
    player_id: 'a1',
    reason: 'Perilaku tidak sportif',
  });
  assert.deepEqual(mSide.live_state.score, { a: 0, b: 0 });
  assert.equal(mSide.live_state.service_status.player_id, 'b1');

  // Now Team B is serving (1st serve). Red card on receiving Team A -> Fault -> Team B scores +1 point (0-1)!
  act(mSide, 'ISSUE_CARD', {
    card_type: 'red',
    team: 'a',
    player_id: 'a2',
    reason: 'Memukul net / merusak peralatan',
  });
  assert.deepEqual(mSide.live_state.score, { a: 0, b: 1 });

  // 3. Black Card (Disqualification — BWF Law 16.7.2) ends match immediately and awards victory to opponent
  const bcRes = act(m, 'ISSUE_CARD', {
    card_type: 'black',
    team: 'b',
    player_id: 'b1',
    reason: 'Pelanggaran berat / Diskualifikasi oleh Referee',
  });
  assert.equal(bcRes.event_type, 'BLACK_CARD');
  assert.equal(m.live_state.phase, 'finished');
  assert.equal(m.live_state.winner, 'a');
  assert.equal(m.live_state.cards.length, 3);
  assert.equal(m.live_state.cards[2].type, 'black');
});
