/**
 * Game-clock maths shared by the win-probability bar and chart.
 *
 * ESPN's displayClock is "7:22" with a minute or more left, but just seconds ("45.3", "0.0")
 * once under a minute. Reading "45.3" as 45 minutes made the win bar wrong in the last minute
 * of every period, which is exactly when it matters most.
 */

/** Minutes left in the current period. */
export function clockMinutes(clock) {
  const text = String(clock ?? '').trim();
  if (!text) return 0;
  if (text.includes(':')) {
    const [minutes, seconds] = text.split(':');
    return (parseFloat(minutes) || 0) + (parseFloat(seconds) || 0) / 60;
  }
  return (parseFloat(text) || 0) / 60;
}

// Quarters are 12 minutes, overtimes 5.
const periodLength = period => (period <= 4 ? 12 : 5);

function periodAndLeft(period, clock) {
  const number = Math.max(1, Math.floor(Number(period)) || 1);
  return [number, Math.min(clockMinutes(clock), periodLength(number))];
}

/** Minutes of game time played so far (0 at tip-off, 48 at the end of regulation). */
export function elapsedMinutes(period, clock) {
  const [number, left] = periodAndLeft(period, clock);
  if (number <= 4) return (number - 1) * 12 + (12 - left);
  return 48 + (number - 5) * 5 + (5 - left);
}

/** Minutes left in regulation, or in the current overtime. */
export function minutesRemaining(period, clock) {
  const [number, left] = periodAndLeft(period, clock);
  return number <= 4 ? (4 - number) * 12 + left : left;
}

/**
 * A simple live win probability from the score and the time left.
 * This is not ESPN's model. It only says how much the current margin usually
 * matters given how many minutes are left, and it is 50/50 when the game is tied.
 */
export function estimateWinProbability({ homeScore = 0, awayScore = 0, period = 1, clock = '12:00' } = {}) {
  const minutesLeft = minutesRemaining(period, clock);
  const margin = Number(homeScore) - Number(awayScore);
  // Nothing left to play: whoever is ahead has won (a tie at the buzzer means overtime, so it stays 50/50).
  if (minutesLeft <= 0 && margin !== 0) return margin > 0 ? { home: 100, away: 0 } : { home: 0, away: 100 };
  // About 2.2 points of random swing per minute still to play.
  const swing = Math.sqrt(Math.max(minutesLeft, 0.35) * 2.2);
  const home = 1 / (1 + Math.exp(-margin / swing));
  const homePct = Math.round(home * 1000) / 10;
  const awayPct = Math.round((100 - homePct) * 10) / 10;
  return { home: homePct, away: awayPct };
}

/**
 * The win-probability curve for a game: one point per play, x = minutes played, y = home win %.
 * Plays that share a minute mark collapse to the last one so the line stays a clean function of time.
 * Each point also keeps that moment's period, clock and score, for the chart's hover readout.
 */
export function winProbabilitySeries(plays = []) {
  const points = [];
  for (const play of plays) {
    if (!play || !play.period) continue;
    const x = elapsedMinutes(play.period, play.clock);
    const { home, away } = estimateWinProbability({
      homeScore: play.homeScore, awayScore: play.awayScore, period: play.period, clock: play.clock,
    });
    const point = {
      x, home, away, period: play.period, clock: play.clock,
      homeScore: Number(play.homeScore) || 0, awayScore: Number(play.awayScore) || 0,
    };
    const last = points[points.length - 1];
    if (last && Math.abs(last.x - x) < 0.05) points[points.length - 1] = point;
    else points.push(point);
  }
  return points;
}
