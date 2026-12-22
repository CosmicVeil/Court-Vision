import { FULL_COURT as C } from '../utils/courtGeometry';
import { threePointPath, restrictedPath, endMarks, COURT_CENTER } from '../utils/courtPaths';

/**
 * Full horizontal NBA court (94 x 50 ft, 1 SVG unit = 1 ft), both baskets.
 * Left end is the away team's attacking basket, right end the home team's.
 * Children (shot dots, the ball) render on top in the same feet coordinate space.
 *
 * Props:
 *   awayLabel / homeLabel — tricodes drawn at each end
 *   awayColor / homeColor — team colours: they tint each end's paint and its label
 *   children
 */
const NET_SPOKES = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);

// The net seen from above: spokes running in from the rim to a smaller ring.
export function NetLines({ cx, cy, r }) {
  return (
    <g className="court-netting">
      {NET_SPOKES.map(angle => (
        <line key={angle}
          x1={cx + Math.cos(angle) * r * 0.5} y1={cy + Math.sin(angle) * r * 0.5}
          x2={cx + Math.cos(angle) * r * 0.96} y2={cy + Math.sin(angle) * r * 0.96} />
      ))}
      <circle cx={cx} cy={cy} r={r * 0.5} />
    </g>
  );
}

function End({ end, tint }) {
  const m = endMarks(end);
  return (
    <g>
      <rect x={m.paint.x} y={m.paint.y} width={m.paint.w} height={m.paint.h}
        className="court-line court-paint" style={{ fill: tint }} />
      <circle cx={m.ftCircle.cx} cy={m.ftCircle.cy} r={m.ftCircle.r} className="court-line court-ft-circle" />
      <path d={restrictedPath(end)} className="court-line court-restricted" />
      <path d={threePointPath(end)} className="court-line court-three" />
      <line x1={m.backboard.x} y1={m.backboard.y1} x2={m.backboard.x} y2={m.backboard.y2} className="court-line court-backboard" />
      <NetLines cx={m.rim.cx} cy={m.rim.cy} r={m.rim.r} />
      <circle cx={m.rim.cx} cy={m.rim.cy} r={m.rim.r} className="court-line court-rim" />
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
      <defs>
        {/* One ball for every flight: a lit orange sphere with seams. */}
        <radialGradient id="court-ball-fill" cx="35%" cy="32%" r="70%">
          <stop offset="0%" stopColor="#ffc98f" />
          <stop offset="55%" stopColor="#f27c45" />
          <stop offset="100%" stopColor="#a3441a" />
        </radialGradient>
        <linearGradient id="court-floor-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1b2027" />
          <stop offset="100%" stopColor="#141820" />
        </linearGradient>
      </defs>

      <rect x="0" y="0" width={C.LENGTH} height={C.WIDTH} className="court-floor" />
      <rect x="0.12" y="0.12" width={C.LENGTH - 0.24} height={C.WIDTH - 0.24} className="court-line court-bounds" />

      {/* Half-court line + center circle */}
      <line x1={C.LENGTH / 2} y1="0" x2={C.LENGTH / 2} y2={C.WIDTH} className="court-line court-halfline" />
      <circle cx={COURT_CENTER.x} cy={COURT_CENTER.y} r={COURT_CENTER.r} className="court-line court-center" />

      <End end="left" tint={awayColor} />
      <End end="right" tint={homeColor} />

      {/* End labels */}
      <text x="2.2" y="5" className="court-end-label" style={{ fill: awayColor }}>{awayLabel}</text>
      <text x={C.LENGTH - 2.2} y="5" textAnchor="end" className="court-end-label" style={{ fill: homeColor }}>{homeLabel}</text>

      {children}
    </svg>
  );
}
