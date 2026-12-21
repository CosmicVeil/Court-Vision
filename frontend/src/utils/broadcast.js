import { TEAMS } from './team';

/** "Indiana Pacers" -> "Pacers", with the two names that are not a single last word. */
export function teamNickname(tricode) {
  const name = TEAMS[String(tricode || '').toUpperCase()]?.name || tricode || '';
  if (name.includes('76ers')) return '76ers';
  if (name.includes('Trail Blazers')) return 'Trail Blazers';
  const parts = name.split(' ');
  return parts[parts.length - 1] || tricode;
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
