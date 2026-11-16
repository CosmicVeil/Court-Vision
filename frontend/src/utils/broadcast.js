import { TEAMS } from './team';

/** "Indiana Pacers" -> "Pacers", with the two names that are not a single last word. */
export function teamNickname(tricode) {
  const name = TEAMS[String(tricode || '').toUpperCase()]?.name || tricode || '';
  if (name.includes('76ers')) return '76ers';
  if (name.includes('Trail Blazers')) return 'Trail Blazers';
  const parts = name.split(' ');
  return parts[parts.length - 1] || tricode;
}

/**
 * A simple live win probability from the score and the time left.
 * This is not ESPN's model. It only says how much the current margin usually
 * matters given how many minutes are left, and it is 50/50 when the game is tied.
 */
export function estimateWinProbability({ homeScore = 0, awayScore = 0, period = 1, clock = '12:00' } = {}) {
  const [minText, secText] = String(clock || '0:00').split(':');
  const minutes = (parseFloat(minText) || 0) + (parseFloat(secText) || 0) / 60;
  const quarter = Math.min(Math.max(Number(period) || 1, 1), 10);
  const minutesLeft = quarter <= 4 ? (4 - quarter) * 12 + minutes : minutes;
  const margin = Number(homeScore) - Number(awayScore);
  // About 2.2 points of random swing per minute still to play.
  const swing = Math.sqrt(Math.max(minutesLeft, 0.35) * 2.2);
  const home = 1 / (1 + Math.exp(-margin / swing));
  const homePct = Math.round(home * 1000) / 10;
  const awayPct = Math.round((100 - homePct) * 10) / 10;
  return { home: homePct, away: awayPct };
}

/** Turn one play into the full-name line shown on the celebration card. */
export function describePlay(play = {}) {
  const text = String(play.text || '');
  const name = play.player || nameFromText(text);
  const assistMatch = text.match(/\(([^)]+?)\s+assists?\)/i);
  const assist = assistMatch ? assistMatch[1].trim() : '';
  const andOne = /and[- ]one/i.test(text);
  let kind = play.category || 'event';
  if (andOne && (play.scoring || kind === 'score' || kind === 'dunk' || kind === 'three')) kind = 'andone';

  const points = kind === 'three' ? '+3 Points' : `+${play.scoreValue || 2} Points`;
  let line = '';
  if (kind === 'dunk') line = `Dunk, ${points}`;
  else if (kind === 'three') line = points;
  else if (kind === 'andone') line = `And-one, ${points}`;
  else if (kind === 'score') line = points;
  else if (kind === 'steal') line = 'Steal';
  else if (kind === 'block') line = 'Block';
  else if (kind === 'miss') line = 'Missed shot';

  if (assist && name) {
    line = `${assist} assist to ${name}, ${name} ${points}`;
  }
  return { name, line, kind, assist };
}

function nameFromText(text) {
  const made = text.match(/^(.+?)\s+(?:makes|misses|blocks|steals)\b/i);
  return made ? made[1].trim() : '';
}
