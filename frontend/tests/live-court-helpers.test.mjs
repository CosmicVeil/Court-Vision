import assert from 'node:assert/strict';
import test from 'node:test';

const motion = await import('../src/utils/shotMotion.js');
const clock = await import('../src/utils/gameClock.js');
const leaders = await import('../src/utils/leaders.js');
const preview = await import('../src/utils/preview.js');
const { statNumber } = await import('../src/utils/statCompare.js');
const colors = await import('../src/utils/teamColors.js');

const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: ${actual} vs ${expected}`);
const shot = (overrides = {}) => ({ cx: 20, cy: 30, side: 'away', made: true, ...overrides });

// ---- the ball ----

test('the ball leaves the shooter and arrives at the rim', () => {
  const flight = motion.buildFlight(shot());
  const start = motion.ballAt(flight, 0);
  near(start.x, 20, 'starts at the shooter x');
  near(start.y, 30, 'starts at the shooter y');
  const atRim = motion.ballAt(flight, flight.flightMs);
  near(atRim.x, flight.hoop.x, 'reaches the rim x');
  near(atRim.y, flight.hoop.y, 'reaches the rim y');
});

test('away shoots at the left basket and home at the right one', () => {
  assert.ok(motion.hoopPoint('away').x < 47);
  assert.ok(motion.hoopPoint('home').x > 47);
  assert.equal(motion.hoopPoint('away').y, 25);
});

test('the ball is highest, and looks biggest, in the middle of the flight', () => {
  const flight = motion.buildFlight(shot());
  const early = motion.ballAt(flight, flight.flightMs * 0.1);
  const peak = motion.ballAt(flight, flight.flightMs * 0.5);
  assert.ok(peak.scale > early.scale);
  // Raised above its shadow by the lift, which is how the arc reads from above.
  assert.ok(peak.gy - peak.y > early.gy - early.y);
});

test('a made shot drops through the net and fades out', () => {
  const flight = motion.buildFlight(shot({ made: true }));
  const dropping = motion.ballAt(flight, flight.flightMs + flight.settleMs * 0.3);
  assert.equal(dropping.phase, 'swish');
  near(dropping.x, flight.hoop.x, 'stays centred on the rim');
  assert.ok(dropping.scale < 0.8, 'shrinks as it falls through');
  assert.equal(motion.ballAt(flight, flight.totalMs).opacity, 0);
});

test('a missed shot comes off the rim, back toward the shooter, and fades out', () => {
  const flight = motion.buildFlight(shot({ made: false }));
  assert.equal(motion.ballAt(flight, flight.flightMs + 10).phase, 'clank');
  const end = motion.ballAt(flight, flight.totalMs);
  assert.equal(end.opacity, 0);
  near(end.gx, flight.bounce.x, 'ends at the bounce spot');
  assert.ok(flight.bounce.x > flight.hoop.x, 'away shots bounce back out toward half court (to the right of the left rim)');
});

test('longer shots take longer, within sensible limits', () => {
  const layup = motion.buildFlight(shot({ cx: 8, cy: 25 }));
  const deep = motion.buildFlight(shot({ cx: 40, cy: 25 }));
  assert.ok(deep.flightMs > layup.flightMs);
  assert.ok(layup.flightMs >= 700 && deep.flightMs <= 1300);
});

test('a shot taken from under the rim does not produce NaN', () => {
  const hoop = motion.hoopPoint('away');
  const flight = motion.buildFlight(shot({ cx: hoop.x, cy: hoop.y, made: false }));
  for (const ms of [0, 300, flight.totalMs]) {
    const ball = motion.ballAt(flight, ms);
    assert.ok(Number.isFinite(ball.x) && Number.isFinite(ball.y) && Number.isFinite(ball.scale));
  }
});

test('time outside the animation is clamped', () => {
  const flight = motion.buildFlight(shot());
  assert.deepEqual(motion.ballAt(flight, -50), motion.ballAt(flight, 0));
  assert.deepEqual(motion.ballAt(flight, 99999), motion.ballAt(flight, flight.totalMs));
});

// ---- the clock ----

test('the clock reads minutes:seconds, and bare seconds once under a minute', () => {
  near(clock.clockMinutes('7:22'), 7 + 22 / 60, '7:22');
  near(clock.clockMinutes('45.3'), 45.3 / 60, '45.3 is seconds, not minutes');
  assert.equal(clock.clockMinutes('0.0'), 0);
  assert.equal(clock.clockMinutes(''), 0);
  assert.equal(clock.clockMinutes(undefined), 0);
});

test('elapsed and remaining minutes agree through quarters and overtime', () => {
  near(clock.elapsedMinutes(1, '12:00'), 0, 'tip-off');
  near(clock.elapsedMinutes(2, '6:00'), 18, 'middle of Q2');
  near(clock.elapsedMinutes(4, '0.0'), 48, 'end of regulation');
  near(clock.elapsedMinutes(5, '5:00'), 48, 'start of OT1');
  near(clock.elapsedMinutes(6, '0.0'), 58, 'end of OT2');
  near(clock.minutesRemaining(1, '12:00'), 48, 'a full game left');
  near(clock.minutesRemaining(4, '30.0'), 0.5, 'half a minute left');
  near(clock.minutesRemaining(5, '2:30'), 2.5, 'overtime counts only the overtime');
});

test('win probability: tied is 50/50, and the last seconds make a small lead decisive', () => {
  assert.deepEqual(clock.estimateWinProbability({ homeScore: 50, awayScore: 50, period: 2, clock: '5:00' }), { home: 50, away: 50 });
  const early = clock.estimateWinProbability({ homeScore: 53, awayScore: 50, period: 1, clock: '10:00' });
  // Up 3 with 45 seconds left is far safer than up 3 early. With the old parser "45.3" meant 45 minutes, so this was ~50%.
  const late = clock.estimateWinProbability({ homeScore: 103, awayScore: 100, period: 4, clock: '45.3' });
  assert.ok(late.home > 80, `late lead should be decisive, got ${late.home}`);
  assert.ok(late.home > early.home);
  assert.deepEqual(clock.estimateWinProbability({ homeScore: 118, awayScore: 115, period: 4, clock: '0.0' }), { home: 100, away: 0 }, 'the final buzzer decides it');
  assert.deepEqual(clock.estimateWinProbability({ homeScore: 100, awayScore: 104, period: 5, clock: '0.0' }), { home: 0, away: 100 });
  assert.deepEqual(clock.estimateWinProbability({ homeScore: 100, awayScore: 100, period: 4, clock: '0.0' }), { home: 50, away: 50 }, 'tied at the end of regulation goes to overtime');
  const tot = clock.estimateWinProbability({ homeScore: 90, awayScore: 95, period: 3, clock: '4:00' });
  near(tot.home + tot.away, 100, 'always sums to 100');
});

test('the win-probability curve is one point per moment in time, oldest first', () => {
  const plays = [
    { period: 1, clock: '12:00', homeScore: 0, awayScore: 0 },
    { period: 1, clock: '10:00', homeScore: 2, awayScore: 0 },
    { period: 1, clock: '10:00', homeScore: 4, awayScore: 0 }, // same moment: the later play wins
    { period: 2, clock: '12:00', homeScore: 20, awayScore: 22 },
    { clock: '1:00', homeScore: 99, awayScore: 0 }, // no period: ignored
  ];
  const series = clock.winProbabilitySeries(plays);
  assert.equal(series.length, 3);
  assert.deepEqual(series.map(point => point.x), [0, 2, 12]);
  assert.ok(series[1].home > 50);
  assert.deepEqual(clock.winProbabilitySeries([]), []);
});

// ---- leaders ----

test('names are abbreviated like ESPN does', () => {
  assert.equal(leaders.shortName('Tyrese Maxey'), 'T. Maxey');
  assert.equal(leaders.shortName('Nickeil Alexander-Walker'), 'N. Alexander-Walker');
  assert.equal(leaders.shortName('Mitchell Robinson Jr.'), 'M. Robinson Jr.');
  assert.equal(leaders.shortName('Nene'), 'Nene');
  assert.equal(leaders.shortName(''), '');
});

test('game leaders pick the best scorer, rebounder and passer of each team', () => {
  const players = {
    away: [
      { personId: 1, name: 'A One', pts: 20, reb: 3, ast: 9, fgm: 8, fga: 15, tov: 2, min: '34' },
      { personId: 2, name: 'A Two', pts: 22, reb: 3, ast: 1, fgm: 9, fga: 20, tov: 0, min: '30' },
    ],
    home: [{ personId: 3, name: 'H Three', pts: 11, reb: 12, ast: 0, fgm: 4, fga: 9, tov: 1, min: '-' }],
  };
  const rows = leaders.gameLeaderRows(players);
  assert.deepEqual(rows.map(row => row.key), ['pts', 'reb', 'ast']);
  assert.equal(rows[0].away.name, 'A Two');
  assert.equal(rows[0].away.sub, '9-20 FG');
  assert.equal(rows[1].away.name, 'A One', 'a tie keeps the first player listed');
  assert.equal(rows[1].home.sub, '', 'a missing minutes value prints nothing');
  assert.equal(rows[2].home, null, 'nobody on that team has an assist');
  assert.deepEqual(leaders.gameLeaderRows({ away: [], home: [] }), []);
  assert.deepEqual(leaders.gameLeaderRows(undefined), []);
});

test('season leaders come from per-game averages and flag players who are out', () => {
  const away = [
    { id: 7, name: 'Joel Embiid', ppg: 24, rpg: 8.8, apg: 3, games_played: 10, fg_pct: 50, fg3_pct: 30, injury: { status_abbr: 'OUT' } },
    { id: 8, name: 'Tyrese Maxey', ppg: 24.5, rpg: 4, apg: 6.1, games_played: 28, fg_pct: 46.6, fg3_pct: 38, injury: null },
  ];
  const [points, rebounds] = leaders.seasonLeaderRows(away, []);
  assert.equal(points.away.name, 'Tyrese Maxey');
  assert.equal(points.away.display, '24.5');
  assert.equal(points.home, null);
  assert.equal(rebounds.away.name, 'Joel Embiid');
  assert.equal(rebounds.away.out, true);
});

// ---- pre-game maths ----

test('the matchup estimate favours the better record and gives the home side an edge', () => {
  const good = { wins: 19, losses: 9 };
  const bad = { wins: 9, losses: 18 };
  const strong = preview.estimateMatchup(good, bad);
  assert.ok(strong.away > strong.home, 'a much better road team is favoured');
  const level = preview.estimateMatchup({ wins: 10, losses: 10 }, { wins: 10, losses: 10 });
  assert.ok(level.home > 55 && level.home < 61, `home court is worth a few points, got ${level.home}`);
  near(level.home + level.away, 100, 'sums to 100');
  const early = preview.estimateMatchup({ wins: 3, losses: 0 }, { wins: 0, losses: 3 });
  assert.ok(early.away < 80, 'a 3-0 start is shrunk toward .500');
  assert.doesNotThrow(() => preview.estimateMatchup(undefined, undefined));
});

test('team averages: points from the scores, the rest rebuilt from player averages weighted by games played', () => {
  const games = [
    { season_type: 2, result: 'W', score: '110-100' },
    { season_type: 2, result: 'L', score: '90-100' },
  ];
  const roster = [
    { rpg: 8, apg: 5, spg: 1, bpg: 0, games_played: 2 },       // played every game: counts in full
    { rpg: 4, apg: 2, spg: 0.5, bpg: 1.2, games_played: 1 },   // played half of them: counts half
    { rpg: null, apg: null, games_played: 0 },
  ];
  assert.deepEqual(preview.teamAverages(games, roster), {
    points: 100, pointsAgainst: 100, rebounds: 10, assists: 6, steals: 1.3, blocks: 0.6,
  });
  // The record can say more games were played than the list holds (an incomplete archive).
  assert.equal(preview.teamAverages(games, roster, 4).rebounds, 5, 'a 2-of-4 player counts half');
  const empty = preview.teamAverages([], []);
  assert.equal(empty.points, null);
  assert.equal(empty.rebounds, null);
});

test('injuries list the players who are out first, with a readable return date', () => {
  const rows = preview.injuryRows([
    { id: 1, name: 'Zed Day', position: 'G', injury: { status_abbr: 'DTD', injury: 'Illness', return_date: '2026-12-21' } },
    { id: 2, name: 'Al Out', position: 'UNK', injury: { status_abbr: 'OUT', injury: 'Ankle', detail: 'Sprain', return_date: '2026-12-29' } },
    { id: 3, name: 'Healthy', position: 'F', injury: null },
  ]);
  assert.deepEqual(rows.map(row => row.name), ['Al Out', 'Zed Day']);
  assert.deepEqual(rows[0], { id: 2, name: 'Al Out', position: '', status: 'OUT', detail: 'Ankle, Sprain', returnDate: 'Dec 29' });
  assert.equal(preview.formatShortDate('2026-01-05'), 'Jan 5');
  assert.equal(preview.formatShortDate(null), '');
  assert.deepEqual(preview.injuryRows(undefined), []);
});

test('last games skip unplayed ones; the season series counts only this opponent', () => {
  const games = [
    { opponent: 'CHA', result: 'W' }, { opponent: 'DAL', result: null }, { opponent: 'CHA', result: 'L' },
    { opponent: 'ORL', result: 'L' }, { opponent: 'ATL', result: 'L' }, { opponent: 'DET', result: 'W' }, { opponent: 'BOS', result: 'W' },
  ];
  assert.deepEqual(preview.lastGames(games).map(game => game.opponent), ['CHA', 'CHA', 'ORL', 'ATL', 'DET']);
  assert.deepEqual(preview.seasonSeries(games, 'CHA'), { wins: 1, losses: 1, meetings: [games[0], games[2]] });
  assert.deepEqual(preview.seasonSeries(undefined, 'CHA'), { wins: 0, losses: 0, meetings: [] });
});

test('standings show a few rows around each team, one table per conference', () => {
  const east = Array.from({ length: 15 }, (_, i) => ({ tricode: `E${i + 1}`, rank: i + 1 }));
  const west = Array.from({ length: 15 }, (_, i) => ({ tricode: `W${i + 1}`, rank: i + 1 }));
  const [one] = preview.standingsWindows({ east, west }, ['E2', 'E14']);
  assert.equal(one.conference, 'Eastern Conference');
  assert.deepEqual(one.rows.map(row => row.tricode), ['E1', 'E2', 'E3', 'E4', 'E12', 'E13', 'E14', 'E15']);
  assert.deepEqual(one.rows.filter(row => row.highlight).map(row => row.tricode), ['E2', 'E14']);
  const both = preview.standingsWindows({ east, west }, ['E1', 'W15']);
  assert.deepEqual(both.map(table => table.conference), ['Eastern Conference', 'Western Conference']);
  assert.deepEqual(preview.standingsWindows(undefined, ['E1']), []);
});

test('stat comparison bars read shooting lines as percentages and ignore blanks', () => {
  assert.equal(statNumber('41-92'), 41 / 92);
  assert.equal(statNumber('0-0'), 0);
  assert.equal(statNumber('18'), 18);
  assert.equal(statNumber('24.5'), 24.5);
  assert.equal(statNumber('–'), null);
  assert.equal(statNumber(''), null);
  assert.equal(statNumber(undefined), null);
});

test('matchup colours stay readable on the page and never match each other', () => {
  const { away, home } = colors.matchupColors('PHI', 'BOS');
  assert.equal(away, '#006BB6');
  assert.equal(home, '#007A33');
  assert.equal(colors.matchupColors('BOS', 'CHA').home, '#00788C', 'Charlotte uses its bright teal, not the near-black purple');
  assert.equal(colors.matchupColors('PHI', 'NYK').home, 'var(--team-neutral)', 'identical blues: home goes neutral');
  assert.equal(colors.matchupColors('PHI', 'CHA').home, 'var(--team-neutral)', 'blue and teal are close enough to confuse');
  assert.notEqual(colors.matchupColors('DET', 'HOU').home, colors.matchupColors('DET', 'HOU').away, 'two reds stay distinguishable');
  assert.equal(colors.colorDistance('#000000', '#000000'), 0);
  assert.ok(colors.colorDistance('#000000', '#ffffff') > 400);
  assert.doesNotThrow(() => colors.matchupColors('???', undefined));
});

// The neutral stands in for the home colour, so it must differ from every away colour it is paired with on the light page.
test('each theme has a neutral team colour, and the light one is distinct from every away team it can face', async () => {
  const [{ readFile }, { TEAMS, getTeamColor }] = await Promise.all([import('node:fs/promises'), import('../src/utils/team.js')]);
  const css = await readFile(new URL('../src/styles/theme.css', import.meta.url), 'utf8');
  const neutrals = [...css.matchAll(/--team-neutral: (#[\da-f]{6});/g)].map(match => match[1]);
  assert.equal(neutrals.length, 2, 'one for dark, one for light');
  const light = neutrals[1];
  for (const away of Object.keys(TEAMS)) {
    const usesNeutral = Object.keys(TEAMS).some(home => home !== away && colors.matchupColors(away, home).home.startsWith('var('));
    if (usesNeutral) assert.ok(colors.colorDistance(getTeamColor(away), light) >= 70, `${away} vs the light neutral`);
  }
});

// ---- score prediction (review: "score predictions for both teams") ----

test('league average is the mean points per game over both conferences, ignoring missing rows', () => {
  const standings = { east: [{ ppg: 110 }, { ppg: 114 }], west: [{ ppg: 112 }, { ppg: null }] };
  assert.equal(preview.leagueAverage(standings), 112);
  assert.equal(preview.leagueAverage({ east: [{ ppg: null }], west: [] }), null);
  assert.equal(preview.leagueAverage(undefined), null);
  assert.deepEqual(preview.findStanding({ east: [{ tricode: 'PHI', ppg: 1 }], west: [] }, 'PHI'), { tricode: 'PHI', ppg: 1 });
  assert.equal(preview.findStanding({ east: [], west: [] }, 'PHI'), null);
});

test('predicted score: offence plus the opponent\'s defence minus the league average, with home court', () => {
  // 76ers at Hornets on Dec 21, 2026: the line was PHI -1.5, total 214.5.
  const phi = { ppg: 111.3, opp_ppg: 112.1 };
  const cha = { ppg: 103.8, opp_ppg: 108.9 };
  const score = preview.predictScore(phi, cha, 112.7);
  assert.deepEqual(score, { away: 106, home: 104, margin: -1.8 }); // PHI by 1.8, close to the line
  // Two identical teams: the home side wins by exactly the home-court edge.
  const even = { ppg: 112, opp_ppg: 112 };
  assert.deepEqual(preview.predictScore(even, even, 112), { away: 111, home: 113, margin: 2.5 });
  assert.equal(preview.predictScore(phi, { ppg: null, opp_ppg: 108 }, 112.7), null, 'a missing number means no prediction');
  assert.equal(preview.predictScore(phi, cha, null), null);
});

test('win chance follows the predicted margin, so the donut agrees with the score', () => {
  assert.deepEqual(preview.winChanceFromMargin(0), { away: 50, home: 50 });
  const close = preview.winChanceFromMargin(-2.2);
  assert.ok(close.away > 50 && close.away < 60, `a 2-point favourite is only a slight favourite, got ${close.away}`);
  assert.ok(preview.winChanceFromMargin(12).home > 80, 'a 12-point favourite usually wins');
  assert.equal(preview.winChanceFromMargin(5).home + preview.winChanceFromMargin(5).away, 100);
  assert.deepEqual(preview.winChanceFromMargin(undefined), { away: 50, home: 50 });
});

test('projections are split by team and ordered by projected points', () => {
  const rows = [
    { name: 'A', team: 'PHI', predicted_pts: 10 }, { name: 'B', team: 'CHA', predicted_pts: 18 },
    { name: 'C', team: 'PHI', predicted_pts: 24 }, { name: 'D', team: 'BOS', predicted_pts: 30 },
  ];
  const split = preview.projectionsByTeam(rows, 'PHI', 'CHA');
  assert.deepEqual(split.away.map(row => row.name), ['C', 'A']);
  assert.deepEqual(split.home.map(row => row.name), ['B']);
  assert.deepEqual(preview.projectionsByTeam(undefined, 'PHI', 'CHA'), { away: [], home: [] });
});

// ---- second review (PR #170) ----

test('projected leaders take each team\'s highest projection per stat, with minutes underneath', () => {
  const rows = [
    { id: 1, name: 'Away Star', team: 'PHX', predicted_pts: 27.4, predicted_reb: 5, predicted_ast: 6.2, predicted_fg3m: 3.1, predicted_minutes: 35.2 },
    { id: 2, name: 'Away Big', team: 'PHX', predicted_pts: 14, predicted_reb: 11.3, predicted_ast: 1, predicted_fg3m: 0 },
    { id: 3, name: 'Home Star', team: 'MIN', predicted_pts: 29.9, predicted_reb: 6, predicted_ast: 4, predicted_fg3m: 3.6, predicted_minutes: 36 },
    { id: 4, name: 'Someone Else', team: 'LAL', predicted_pts: 40 },
  ];
  const out = leaders.projectedLeaderRows(rows, 'PHX', 'MIN');
  assert.deepEqual(out.map(row => row.label), ['Points', 'Rebounds', 'Assists', '3-pointers']);
  assert.equal(out[0].away.name, 'Away Star');
  assert.equal(out[0].away.display, '27.4');
  assert.equal(out[0].away.sub, '35.2 min projected');
  assert.equal(out[0].home.name, 'Home Star', 'other teams never leak in');
  assert.equal(out[1].away.name, 'Away Big');
  assert.equal(out[1].away.sub, '', 'no minutes, no sub line');
  assert.deepEqual(leaders.projectedLeaderRows([], 'PHX', 'MIN'), []);
});

test('win-probability points carry the clock and score for the hover readout', () => {
  const series = clock.winProbabilitySeries([
    { period: 2, clock: '10:19', homeScore: 37, awayScore: 22 },
    { period: 2, clock: '10:19', homeScore: 39, awayScore: 22 }, // same moment: the later play wins
  ]);
  assert.equal(series.length, 1);
  const [point] = series;
  assert.deepEqual([point.period, point.clock, point.awayScore, point.homeScore], [2, '10:19', 22, 39]);
  near(point.home + point.away, 100, 'both chances are kept and sum to 100');
});

test('ESPN logo URLs use ESPN\'s codes for the Jazz and Pelicans', async () => {
  const { espnLogoUrl } = await import('../src/utils/team.js');
  assert.match(espnLogoUrl('UTA'), /\/utah\.png$/);
  assert.match(espnLogoUrl('NOP'), /\/no\.png$/);
  assert.match(espnLogoUrl('phx'), /\/phx\.png$/);
});

test('the box score sections reveal again and new leader cards are re-scanned', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../src/pages/LiveGameDetail.jsx', import.meta.url), 'utf8');
  // Without data-reveal the momentum bars wait at scaleY(0) for a reveal that never comes.
  assert.match(page, /className="detail-section detail-momentum" data-reveal/);
  assert.match(page, /scanKey=\{`[^`]*leaders\.map\(leader => leader\.key\)/);
});
