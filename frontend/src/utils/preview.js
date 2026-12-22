/**
 * Pre-game page maths. Everything here is a pure function of what /api/teams/<tricode> and
 * /api/standings already return, so the preview needs no backend of its own.
 */
import { getScoringAverages } from './team.js';

const round1 = value => Math.round(value * 10) / 10;

/**
 * Win chance for each side from the two season records. This is a CourtVision estimate, not ESPN's model:
 *   1. a record is shrunk toward .500 (the +5/+10), so 3-0 doesn't look unbeatable
 *   2. log5 turns two win percentages into one head-to-head probability
 *   3. home court adds about 0.32 on the log-odds scale (a 50/50 game becomes ~58% for the home side)
 */
export function estimateMatchup(awayRecord, homeRecord) {
  const strength = record => {
    const wins = Number(record?.wins) || 0;
    const losses = Number(record?.losses) || 0;
    return (wins + 5) / (wins + losses + 10);
  };
  const away = strength(awayRecord);
  const home = strength(homeRecord);
  const log5 = (home - home * away) / (home + away - 2 * home * away);
  const logOdds = Math.log(log5 / (1 - log5)) + 0.32;
  const homePct = round1((1 / (1 + Math.exp(-logOdds))) * 100);
  return { away: round1(100 - homePct), home: homePct };
}

// The team page has no team totals for rebounds, assists, steals and blocks, so they are rebuilt
// from the players. A player's average is per game *he played*, so each one counts in proportion
// to the share of team games he was in: a bench player who played 5 of 28 games adds 5/28 of his
// average, not all of it. (Summing the raw averages gave 58 rebounds a game for a team that gets 41.)
// Points come straight from the game scores, which are exact.
const SUMMED = { rebounds: 'rpg', assists: 'apg', steals: 'spg', blocks: 'bpg' };

export function teamAverages(games, roster, teamGames = null) {
  const { ppg, oppPpg } = getScoringAverages(games);
  const played = (games || []).filter(game => game?.season_type === 2 && game.result).length;
  const total = Number(teamGames) > 0 ? Number(teamGames) : played;
  const summed = Object.fromEntries(Object.entries(SUMMED).map(([name, key]) => {
    if (!total) return [name, null];
    const sum = (roster || []).reduce((acc, player) => {
      const average = Number(player?.[key]);
      const gamesIn = Number(player?.games_played);
      return average > 0 && gamesIn > 0 ? acc + average * Math.min(gamesIn / total, 1) : acc;
    }, 0);
    return [name, sum > 0 ? round1(sum) : null];
  }));
  return { points: ppg, pointsAgainst: oppPpg, ...summed };
}

export const PREVIEW_STAT_ROWS = [
  { key: 'points', label: 'Points' },
  { key: 'pointsAgainst', label: 'Points Against', lowerIsBetter: true },
  { key: 'rebounds', label: 'Rebounds' },
  { key: 'assists', label: 'Assists' },
  { key: 'steals', label: 'Steals' },
  { key: 'blocks', label: 'Blocks' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-29" -> "Dec 29". Parsed by hand so a time zone can never shift the day. */
export function formatShortDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return match ? `${MONTHS[Number(match[2]) - 1]} ${Number(match[3])}` : '';
}

const STATUS_ORDER = { OUT: 0, SUSP: 1, D: 2, Q: 3, DTD: 4, GTD: 4, P: 5 };

/** Injured players of one roster, the ones ruled out first. */
export function injuryRows(roster) {
  return (roster || [])
    .filter(player => player?.injury)
    .map(player => {
      const { injury } = player;
      const status = String(injury.status_abbr || injury.status || '').toUpperCase();
      return {
        id: player.id,
        name: player.name,
        position: player.position && player.position !== 'UNK' ? player.position : '',
        status,
        detail: [injury.injury, injury.detail].filter(Boolean).join(', '),
        returnDate: formatShortDate(injury.return_date),
      };
    })
    .sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || a.name.localeCompare(b.name));
}

/** A team's latest results, newest first. */
export const lastGames = (games, count = 5) => (games || []).filter(game => game?.result).slice(0, count);

/** This season's meetings between two teams, from the first team's game list. */
export function seasonSeries(games, opponent) {
  const meetings = (games || []).filter(game => game?.opponent === opponent && game.result);
  const wins = meetings.filter(game => game.result === 'W').length;
  return { wins, losses: meetings.length - wins, meetings };
}

/**
 * A few standings rows around each team, per conference (the full table is 15 rows).
 * Teams in one conference share a single table.
 */
export function standingsWindows(standings, tricodes, radius = 2) {
  const wanted = new Set((tricodes || []).filter(Boolean));
  return [['east', 'Eastern Conference'], ['west', 'Western Conference']].flatMap(([key, conference]) => {
    const rows = standings?.[key] || [];
    const show = new Set();
    rows.forEach((row, index) => {
      if (!wanted.has(row.tricode)) return;
      for (let i = Math.max(0, index - radius); i <= Math.min(rows.length - 1, index + radius); i += 1) show.add(i);
    });
    if (!show.size) return [];
    return [{
      conference,
      rows: [...show].sort((a, b) => a - b).map(i => ({ ...rows[i], highlight: wanted.has(rows[i].tricode) })),
    }];
  });
}

// ---- score prediction ----
//
// Additive team ratings, the simplest model that uses both ends of the floor:
//   a team's points ≈ its points per game + what the opponent allows per game − the league average
// (a good offence against a leaky defence scores above both averages; the league average is
// subtracted once because it is counted in both). Home court is worth about 2.5 points, split
// evenly: +1.25 for the home side, −1.25 for the visitors.
//
// The win chance then comes from the predicted margin, so the donut and the score always agree.
// NBA final margins spread about 12 points either side of the prediction (one standard deviation).
const HOME_COURT_POINTS = 2.5;
const MARGIN_SPREAD = 12;

const perGame = value => (value === null || value === undefined || value === '' ? NaN : Number(value));

/** Points per game across every team in the standings, or null when the standings carry no scoring. */
export function leagueAverage(standings) {
  const values = [...(standings?.east || []), ...(standings?.west || [])]
    .map(row => perGame(row.ppg)).filter(Number.isFinite);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

/** A team's row in either conference. */
export const findStanding = (standings, tricode) =>
  [...(standings?.east || []), ...(standings?.west || [])].find(row => row.tricode === tricode) || null;

/** Predicted final score from the two standings rows, or null when any number is missing. */
export function predictScore(awayRow, homeRow, league) {
  const numbers = [awayRow?.ppg, awayRow?.opp_ppg, homeRow?.ppg, homeRow?.opp_ppg, league].map(perGame);
  if (!numbers.every(Number.isFinite)) return null;
  const [awayPpg, awayOpp, homePpg, homeOpp] = numbers;
  const away = awayPpg + homeOpp - league - HOME_COURT_POINTS / 2;
  const home = homePpg + awayOpp - league + HOME_COURT_POINTS / 2;
  return { away: Math.round(away), home: Math.round(home), margin: round1(home - away) };
}

/**
 * Each side's win chance (in %) from the home side's predicted margin. The normal curve's
 * cumulative chance, using the logistic shortcut 1 / (1 + e^(−1.702·z)), which is within 1% of it.
 */
export function winChanceFromMargin(homeMargin) {
  const z = Number(homeMargin) / MARGIN_SPREAD;
  const home = round1(100 / (1 + Math.exp(-1.702 * (Number.isFinite(z) ? z : 0))));
  return { away: round1(100 - home), home };
}

/** /api/game-predictions rows for one game, split by team and ordered by projected points. */
export function projectionsByTeam(rows, awayTricode, homeTricode) {
  const side = tricode => (rows || [])
    .filter(row => row?.team === tricode)
    .sort((a, b) => (Number(b.predicted_pts) || 0) - (Number(a.predicted_pts) || 0));
  return { away: side(awayTricode), home: side(homeTricode) };
}
