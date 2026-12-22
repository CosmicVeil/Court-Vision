import { FULL_COURT } from './courtGeometry.js';

/**
 * Where the ball is, how big it looks and how dark its shadow is, at any moment of a shot.
 *
 * The court is drawn from above, so height is faked the way a plan view allows it:
 *   - the ball's *shadow* travels in a straight line along the floor
 *   - the ball itself is drawn raised above its shadow and larger the higher it is
 * Everything is a pure function of elapsed milliseconds, so the animation component only
 * has to sample it once per frame (and it can be unit tested without a browser).
 *
 * Timeline:  [ flight: shooter -> rim ]  then  [ settle: drops through the net, or bounces off ]
 */

const BALL_AT_HAND = 0.8;  // ball scale when it leaves the shooter and when it reaches the rim
const BALL_AT_PEAK = 1.4;  // scale at the top of the arc (closest to the camera)

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (a, b, t) => a + (b - a) * t;
export const easeOutCubic = t => 1 - (1 - t) ** 3;
export const easeInQuad = t => t * t;

/** The rim a team shoots at: away shoots at the left basket, home at the right one. */
export function hoopPoint(side) {
  const x = side === 'home' ? FULL_COURT.LENGTH - FULL_COURT.HOOP_FROM_BASELINE : FULL_COURT.HOOP_FROM_BASELINE;
  return { x, y: FULL_COURT.WIDTH / 2 };
}

/** Everything the animation needs for one shot, worked out once. `shot` is a projected shot ({cx, cy, side, made}). */
export function buildFlight(shot) {
  const hoop = hoopPoint(shot.side);
  const from = { x: shot.cx, y: shot.cy };
  const dx = hoop.x - from.x;
  const dy = hoop.y - from.y;
  const distance = Math.hypot(dx, dy);
  // Unit vector from the shooter to the rim (pointing up-court if the shot is right under it).
  const ux = distance ? dx / distance : (shot.side === 'home' ? -1 : 1);
  const uy = distance ? dy / distance : 0;
  const made = Boolean(shot.made);
  // A miss comes off the front of the rim: back toward the shooter and a little to one side.
  const sideways = from.y <= hoop.y ? -1 : 1;
  const bounce = {
    x: hoop.x - ux * 3.4 - uy * sideways * 1.6,
    y: hoop.y - uy * 3.4 + ux * sideways * 1.6,
  };
  const flightMs = clamp(620 + distance * 16, 700, 1300);
  const settleMs = made ? 340 : 480;
  return {
    from, hoop, bounce, made, distance, flightMs, settleMs,
    totalMs: flightMs + settleMs,
    lift: clamp(distance * 0.16, 2.2, 8),
  };
}

/** Ball state `ms` milliseconds after the shot was released. */
export function ballAt(flight, ms) {
  const t = clamp(ms, 0, flight.totalMs);

  if (t <= flight.flightMs) {
    const u = t / flight.flightMs;
    const arc = 4 * u * (1 - u); // 0 at release and at the rim, 1 at the top of the arc
    const gx = lerp(flight.from.x, flight.hoop.x, u);
    const gy = lerp(flight.from.y, flight.hoop.y, u);
    return {
      phase: 'flight',
      x: gx,
      y: gy - arc * flight.lift,
      gx, gy,
      scale: lerp(BALL_AT_HAND, BALL_AT_PEAK, arc),
      opacity: 1,
      shadow: 0.38 * (1 - 0.5 * arc),
    };
  }

  const v = (t - flight.flightMs) / flight.settleMs;
  if (flight.made) {
    // Through the net: shrinks away from the camera, then fades out under the rim.
    return {
      phase: 'swish',
      x: flight.hoop.x, y: flight.hoop.y,
      gx: flight.hoop.x, gy: flight.hoop.y,
      scale: lerp(BALL_AT_HAND, 0.4, easeInQuad(v)),
      opacity: 1 - clamp((v - 0.5) / 0.5, 0, 1),
      shadow: 0.38 * (1 - v),
    };
  }
  // Off the rim: a short hop away from it that fades.
  const e = easeOutCubic(v);
  const hop = 4 * v * (1 - v);
  const gx = lerp(flight.hoop.x, flight.bounce.x, e);
  const gy = lerp(flight.hoop.y, flight.bounce.y, e);
  return {
    phase: 'clank',
    x: gx,
    y: gy - hop * flight.lift * 0.5,
    gx, gy,
    scale: BALL_AT_HAND + 0.3 * hop,
    opacity: 1 - clamp((v - 0.45) / 0.55, 0, 1),
    shadow: 0.38 * (1 - 0.6 * v),
  };
}
