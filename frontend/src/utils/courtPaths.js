/**
 * SVG path strings and geometry for the full horizontal court, in feet
 * (viewBox "0 0 94 50", 1 unit = 1 ft). Everything is derived from FULL_COURT
 * so the lines stay consistent with the shot projection in courtGeometry.js.
 *
 * end = 'left' (away basket) | 'right' (home basket).
 */
import { FULL_COURT as C } from './courtGeometry';

// Center circle for the half-court line.
export const COURT_CENTER = {
  x: C.LENGTH / 2,
  y: C.WIDTH / 2,
  r: C.CENTER_CIRCLE_RADIUS,
};

// The baseline x for an end, and the sign that points toward the middle.
function endGeom(end) {
  const isLeft = end === 'left';
  const baseline = isLeft ? 0 : C.LENGTH;
  const dir = isLeft ? 1 : -1; // toward center
  return { baseline, dir };
}

/**
 * Key marks for one end: paint rectangle, free-throw circle, rim, backboard.
 * y is centred on the court mid-line (WIDTH / 2).
 */
export function endMarks(end) {
  const { baseline, dir } = endGeom(end);
  const midY = C.WIDTH / 2;
  const hoopX = baseline + dir * C.HOOP_FROM_BASELINE;
  const backboardX = baseline + dir * C.BACKBOARD_FROM_BASELINE;

  const paintLen = C.PAINT_LENGTH;
  const paintX = end === 'left' ? baseline : baseline - paintLen;

  return {
    paint: {
      x: paintX,
      y: midY - C.PAINT_WIDTH / 2,
      w: paintLen,
      h: C.PAINT_WIDTH,
    },
    ftCircle: {
      cx: baseline + dir * C.PAINT_LENGTH,
      cy: midY,
      r: C.FT_CIRCLE_RADIUS,
    },
    backboard: {
      x: backboardX,
      y1: midY - C.BACKBOARD_WIDTH / 2,
      y2: midY + C.BACKBOARD_WIDTH / 2,
    },
    rim: {
      cx: hoopX,
      cy: midY,
      r: C.RIM_RADIUS,
    },
  };
}

/** Restricted-area arc in front of the rim. */
export function restrictedPath(end) {
  const { baseline, dir } = endGeom(end);
  const midY = C.WIDTH / 2;
  const hoopX = baseline + dir * C.HOOP_FROM_BASELINE;
  const r = C.RESTRICTED_RADIUS;
  // Semicircle opening away from the baseline (toward center court).
  const startX = hoopX;
  const startY = midY - r;
  const endX = hoopX;
  const endY = midY + r;
  // Clockwise on the left end (counter-clockwise on the right). SVG y grows
  // downward, so this is the arc in front of the rim, toward center court.
  const sweep = end === 'left' ? 1 : 0;
  return `M ${startX} ${startY} A ${r} ${r} 0 0 ${sweep} ${endX} ${endY}`;
}

/**
 * Three-point line: two straight corner segments joined by the arc.
 * Corners sit THREE_CORNER_INSET ft from each sideline and run
 * THREE_CORNER_LENGTH ft from the baseline before the arc begins.
 */
export function threePointPath(end) {
  const { baseline, dir } = endGeom(end);
  const midY = C.WIDTH / 2;
  const hoopX = baseline + dir * C.HOOP_FROM_BASELINE;

  const topY = C.THREE_CORNER_INSET;                 // near top sideline
  const botY = C.WIDTH - C.THREE_CORNER_INSET;       // near bottom sideline
  const cornerEndX = baseline + dir * C.THREE_CORNER_LENGTH;

  // Arc radius about the hoop; find where the corner lines meet the arc.
  const r = C.THREE_RADIUS;
  const dyTop = topY - midY;
  const dxTop = Math.sqrt(Math.max(0, r * r - dyTop * dyTop));
  const arcTopX = hoopX + dir * dxTop;
  const dyBot = botY - midY;
  const dxBot = Math.sqrt(Math.max(0, r * r - dyBot * dyBot));
  const arcBotX = hoopX + dir * dxBot;

  const sweep = end === 'left' ? 1 : 0;

  // Corner segment runs along the inset line from the baseline to the arc.
  void cornerEndX;
  return [
    `M ${baseline} ${topY}`,
    `L ${arcTopX} ${topY}`,
    `A ${r} ${r} 0 0 ${sweep} ${arcBotX} ${botY}`,
    `L ${baseline} ${botY}`,
  ].join(' ');
}
