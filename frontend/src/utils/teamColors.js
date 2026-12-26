import { getTeamColor } from './team.js';

/**
 * Primary team colours keyed by tricode, used to colour shot dots and ticker
 * accents. Values are the teams' primary brand hex. A neutral fallback keeps
 * unknown tricodes rendering.
 */
export const TEAM_COLORS = {
  ATL: '#E03A3E', BOS: '#007A33', BKN: '#000000', CHA: '#1D1160',
  CHI: '#CE1141', CLE: '#860038', DAL: '#00538C', DEN: '#0E2240',
  DET: '#C8102E', GSW: '#1D428A', HOU: '#CE1141', IND: '#002D62',
  LAC: '#C8102E', LAL: '#552583', MEM: '#5D76A9', MIA: '#98002E',
  MIL: '#00471B', MIN: '#0C2340', NOP: '#0C2340', NYK: '#006BB6',
  OKC: '#007AC1', ORL: '#0077C0', PHI: '#006BB6', PHX: '#1D1160',
  POR: '#E03A3E', SAC: '#5A2D81', SAS: '#C4CED4', TOR: '#CE1141',
  UTA: '#002B5C', WAS: '#002B5C',
};

const FALLBACK = '#8a8a94';

export function teamColor(tricode) {
  return TEAM_COLORS[tricode] || FALLBACK;
}

// Some primaries are very dark (BKN, DEN); for dots on a dark court we lift those
// toward their secondary so made/missed stays readable. Returns a display colour.
const DISPLAY_OVERRIDES = {
  BKN: '#c9c9cf', DEN: '#FEC524', MIN: '#78BE21', NOP: '#C8102E',
  UTA: '#F9A01B', WAS: '#E31837', DAL: '#2b7bd4', SAS: '#C4CED4',
};

export function teamDotColor(tricode) {
  return DISPLAY_OVERRIDES[tricode] || teamColor(tricode);
}

// Home wears the light Association kit, away the dark Icon/Statement kit.
// The value is the colour that actually reads on the dark court, so two blue
// teams (Philadelphia at Indiana, for example) no longer draw the same dots.
// Home Philadelphia is the red trim of the white jersey, not the road blue.
// Away Indiana is Pacers navy, lifted with the gold they wear on that uniform.
const HOME_KIT = {
  ATL: '#E03A3E', BOS: '#007A33', BKN: '#FFFFFF', CHA: '#1D1160',
  CHI: '#CE1141', CLE: '#860038', DAL: '#00538C', DEN: '#FEC524',
  DET: '#C8102E', GSW: '#1D428A', HOU: '#CE1141', IND: '#002D62',
  LAC: '#C8102E', LAL: '#FDB927', MEM: '#5D76A9', MIA: '#98002E',
  MIL: '#00471B', MIN: '#0C2340', NOP: '#0C2340', NYK: '#006BB6',
  OKC: '#007AC1', ORL: '#0077C0', PHI: '#ED174C', PHX: '#E56020',
  POR: '#E03A3E', SAC: '#5A2D81', SAS: '#C4CED4', TOR: '#CE1141',
  UTA: '#002B5C', WAS: '#002B5C',
};

const AWAY_KIT = {
  ATL: '#C1D32F', BOS: '#BA9653', BKN: '#000000', CHA: '#00788C',
  CHI: '#000000', CLE: '#FDBB30', DAL: '#B8C4CA', DEN: '#0E2240',
  DET: '#1D42BA', GSW: '#FFC72C', HOU: '#000000', IND: '#002D62',
  LAC: '#1D428A', LAL: '#552583', MEM: '#12173F', MIA: '#F9A01B',
  MIL: '#EEE1C6', MIN: '#78BE20', NOP: '#C8102E', NYK: '#F58426',
  OKC: '#EF3B24', ORL: '#C4CED4', PHI: '#002D62', PHX: '#1D1160',
  POR: '#000000', SAC: '#63727A', SAS: '#000000', TOR: '#000000',
  UTA: '#F9A01B', WAS: '#E31837',
};

// Navy and black kits disappear on this floor, so those dots use the trim colour.
const AWAY_ON_COURT = {
  BKN: '#FFFFFF', CHI: '#CE1141', DEN: '#FEC524', IND: '#FDBB30',
  MEM: '#5D76A9', PHI: '#006BB6', POR: '#E03A3E', SAS: '#C4CED4', TOR: '#CE1141',
};

/** Colour for a team's uniform in this game. side is 'home' or 'away'. */
export function kitColor(tricode, side) {
  const tri = String(tricode || '').toUpperCase();
  if (side === 'home') return HOME_KIT[tri] || '#F4F4F4';
  return AWAY_KIT[tri] || teamDotColor(tri);
}

/** Same uniform, but light enough to see on the dark court floor. */
export function shotKitColor(tricode, side) {
  const tri = String(tricode || '').toUpperCase();
  if (side === 'away' && AWAY_ON_COURT[tri]) return AWAY_ON_COURT[tri];
  return kitColor(tri, side);
}

// ---- colours for charts and bars on the page background (not the court) ----

const channels = hex => {
  const value = String(hex || '').replace('#', '');
  return [0, 2, 4].map(i => parseInt(value.slice(i, i + 2), 16) || 0);
};

/** How far apart two #rrggbb colours are, 0 (same) to ~441 (black vs white). */
export function colorDistance(a, b) {
  const [ar, ag, ab] = channels(a);
  const [br, bg, bb] = channels(b);
  return Math.hypot(ar - br, ag - bg, ab - bb);
}

const CLASH = 70;
// A theme token (styles/theme.css): pale grey on the dark page, a darker one on the light page.
// CSS variables only work in CSS, so use these colours in `style`, not in SVG attributes like fill="…".
const NEUTRAL = 'var(--team-neutral)';

/**
 * One colour per team for bars, donuts and win charts. These sit on the page, so they use each
 * team's brighter display colour (navy and purple kits would vanish). When the two are too alike
 * (76ers at Knicks, Pistons at Rockets), home turns neutral grey so the two sides stay distinguishable.
 */
export function matchupColors(awayTricode, homeTricode) {
  const away = getTeamColor(awayTricode);
  const home = getTeamColor(homeTricode);
  return { away, home: colorDistance(away, home) < CLASH ? NEUTRAL : home };
}
