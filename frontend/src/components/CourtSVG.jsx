import { FULL_COURT as C } from '../utils/courtGeometry';
import { threePointPath, restrictedPath, endMarks, COURT_CENTER } from '../utils/courtPaths';

/**
 * Full horizontal NBA court (94 x 50 ft, 1 SVG unit = 1 ft), both baskets.
 * Left end is the away team's attacking basket, right end the home team's.
 * Children (shot dots, callouts) render on top in the same feet coordinate space.
 *
 * Props:
 *   awayLabel / homeLabel — tricodes drawn at each end
 *   awayColor / homeColor — team colours for the end labels
 *   children
 */
function End({ end }) {
  const m = endMarks(end);
  return (
    <g>
      <rect x={m.paint.x} y={m.paint.y} width={m.paint.w} height={m.paint.h} className="court-line court-paint" />
      <circle cx={m.ftCircle.cx} cy={m.ftCircle.cy} r={m.ftCircle.r} className="court-line court-ft-circle" />
      <path d={restrictedPath(end)} className="court-line court-restricted" />
      <line x1={m.backboard.x} y1={m.backboard.y1} x2={m.backboard.x} y2={m.backboard.y2} className="court-line court-backboard" />
      <circle cx={m.rim.cx} cy={m.rim.cy} r={m.rim.r} className="court-line court-rim" />
      <path d={threePointPath(end)} className="court-line court-three" />
    </g>
  );
}

export default function CourtSVG({ awayLabel, homeLabel, awayColor, homeColor, children, className = '' }) {
  return (
    <svg
      className={`court-svg court-svg-full ${className}`}
      viewBox={`0 0 ${C.LENGTH} ${C.WIDTH}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`Full court shot chart, ${awayLabel || 'away'} attacking left, ${homeLabel || 'home'} attacking right`}
    >
      <rect x="0" y="0" width={C.LENGTH} height={C.WIDTH} className="court-floor" />
      <rect x="0.12" y="0.12" width={C.LENGTH - 0.24} height={C.WIDTH - 0.24} className="court-line court-bounds" />

      {/* Half-court line + center circle */}
      <line x1={C.LENGTH / 2} y1="0" x2={C.LENGTH / 2} y2={C.WIDTH} className="court-line court-halfline" />
      <circle cx={COURT_CENTER.x} cy={COURT_CENTER.y} r={COURT_CENTER.r} className="court-line court-center" />

      <End end="left" />
      <End end="right" />

      {/* End labels */}
      <text x="2" y="4.2" className="court-end-label" style={{ fill: awayColor }}>{awayLabel}</text>
      <text x={C.LENGTH - 2} y="4.2" textAnchor="end" className="court-end-label" style={{ fill: homeColor }}>{homeLabel}</text>

      {children}
    </svg>
  );
}
