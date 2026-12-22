/**
 * Court geometry — pure helpers that map ESPN shot coordinates onto a FULL
 * horizontal SVG court and derive shot distance / zone.
 *
 * ESPN coordinate system (from the summary `plays` endpoint) is half-court-relative:
 *   x: 0..50   left-to-right across the baseline being attacked (court is 50 ft wide)
 *   y: ~-4..47 distance from that baseline toward half court (0 ≈ at the rim)
 * ESPN does NOT encode which physical basket a shot was at. Following ESPN/NBA.com
 * convention we assign each team one end: away attacks the LEFT basket, home the RIGHT.
 *
 * Full court is 94 ft long × 50 ft wide, drawn horizontally:
 *   SVG x: 0 (left baseline) .. 94 (right baseline)
 *   SVG y: 0 (top sideline)  .. 50 (bottom sideline)
 * One SVG unit = one foot, viewBox "0 0 94 50".
 */

export const FULL_COURT = {
  LENGTH: 94,
  WIDTH: 50,
  HOOP_FROM_BASELINE: 5.25,
  RIM_RADIUS: 0.75,
  BACKBOARD_FROM_BASELINE: 4,
  BACKBOARD_WIDTH: 6,
  PAINT_LENGTH: 19,        // baseline to free-throw line
  PAINT_WIDTH: 16,
  FT_CIRCLE_RADIUS: 6,
  THREE_RADIUS: 23.75,
  THREE_CORNER_INSET: 3,   // corner 3 is 3 ft from each sideline
  THREE_CORNER_LENGTH: 14, // straight corner segment length from baseline
  RESTRICTED_RADIUS: 4,
  CENTER_CIRCLE_RADIUS: 6,
};

// Half-court reference (ESPN space) for distance math.
const ESPN_WIDTH = 50;
const HALF_HOOP_FROM_BASELINE = 5.25;

// Plausible on-court bounds in ESPN space; anything outside is dropped.
const ESPN_X_MIN = 0;
const ESPN_X_MAX = 50;
const ESPN_Y_MIN = -5;
const ESPN_Y_MAX = 50;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function inEspnBounds(x, y) {
  return Number.isFinite(x) && Number.isFinite(y)
    && x >= ESPN_X_MIN && x <= ESPN_X_MAX
    && y >= ESPN_Y_MIN && y <= ESPN_Y_MAX;
}

/**
 * Map an ESPN {x, y} + side ('away' | 'home') to full-court SVG feet.
 * away = left basket, home = right basket.
 *
 * ESPN y grows from the attacked baseline toward center. On the LEFT end the
 * baseline is at svgX=0, so svgX = y. On the RIGHT end the baseline is at
 * svgX=94, so svgX = 94 - y. ESPN x (across the baseline) maps to svgY; it is
 * mirrored on the right end so left/right read symmetrically.
 */
export function espnToFullCourt(x, y, side) {
  if (!inEspnBounds(x, y)) return null;
  const yc = clamp(y, 0, FULL_COURT.LENGTH / 2);
  const xc = clamp(x, 0, ESPN_WIDTH);
  if (side === 'home') {
    return { x: FULL_COURT.LENGTH - yc, y: FULL_COURT.WIDTH - xc };
  }
  // away (and default): left end
  return { x: yc, y: xc };
}

/** Straight-line distance from the hoop, in feet. Side-independent (half-court math). */
export function shotDistanceFt(x, y) {
  if (!inEspnBounds(x, y)) return null;
  const dx = clamp(x, 0, ESPN_WIDTH) - ESPN_WIDTH / 2;
  const dy = clamp(y, 0, 47) - HALF_HOOP_FROM_BASELINE;
  return Math.round(Math.sqrt(dx * dx + dy * dy));
}

/** Coarse zone label for a shot, used in tooltips. */
export function shotZone(x, y, value) {
  const dist = shotDistanceFt(x, y);
  if (dist === null) return 'Unknown';
  if (value === 3 || dist >= 22) return '3PT';
  if (dist <= 4) return 'At rim';
  if (dist <= 10) return 'Paint';
  if (dist <= 16) return 'Mid-range';
  return 'Long 2';
}

/** The x-coordinate (SVG feet) of a team's hoop, for placing callouts near an end. */
export function hoopX(side) {
  return side === 'home'
    ? FULL_COURT.LENGTH - FULL_COURT.HOOP_FROM_BASELINE
    : FULL_COURT.HOOP_FROM_BASELINE;
}
