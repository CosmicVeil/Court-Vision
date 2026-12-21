import { useEffect, useMemo, useRef } from 'react';
import { NetLines } from './CourtSVG';
import { ballAt, buildFlight } from '../utils/shotMotion';

/**
 * One shot, start to finish: a ring marks the shooter's spot, the ball arcs to the rim, then
 *   made  -> drops through the net (the net stretches, a ripple spreads from the rim)
 *   miss  -> clanks off the rim and bounces away (the rim flashes red)
 *
 * The ball is moved by a requestAnimationFrame loop that writes straight to the SVG
 * attributes (no React re-render per frame), sampling the pure `ballAt` function from
 * utils/shotMotion. The rim reaction is CSS, started with an animation-delay so it fires
 * the moment the ball arrives.
 *
 * `speed` > 1 plays faster when a backlog of shots is waiting. `onDone` fires once, at the end.
 */
export default function ShotFlight({ shot, speed = 1, onDone }) {
  // Keyed on the values, not the object: a poll rebuilds every shot object, and that must not restart a ball mid-air.
  const { cx, cy, side, made } = shot;
  const flight = useMemo(() => buildFlight({ cx, cy, side, made }), [cx, cy, side, made]);
  const ballRef = useRef(null);
  const shadowRef = useRef(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const reduceMotion = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      doneRef.current?.();
      return undefined;
    }
    let frame;
    let startedAt;
    const draw = ms => {
      const ball = ballAt(flight, ms);
      ballRef.current?.setAttribute('transform', `translate(${ball.x} ${ball.y}) scale(${ball.scale})`);
      ballRef.current?.setAttribute('opacity', ball.opacity);
      shadowRef.current?.setAttribute('transform', `translate(${ball.gx} ${ball.gy})`);
      shadowRef.current?.setAttribute('opacity', ball.shadow * ball.opacity);
    };
    const tick = now => {
      if (startedAt === undefined) startedAt = now;
      const ms = (now - startedAt) * speed;
      draw(ms);
      if (ms >= flight.totalMs) {
        doneRef.current?.();
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [flight, speed]);

  const start = ballAt(flight, 0);
  const arrive = `${Math.round(flight.flightMs / speed)}ms`;
  const { hoop } = flight;

  return (
    <g className="shot-flight" aria-hidden="true">
      <circle className="shot-origin" cx={flight.from.x} cy={flight.from.y} r="1.5" />

      {/* What the rim does when the ball gets there. Starts hidden, fires after `arrive`. */}
      <g className={`hoop-react ${flight.made ? 'is-swish' : 'is-clank'}`}
        style={{ '--arrive': arrive }} transform={`translate(${hoop.x} ${hoop.y})`}>
        <circle className="hoop-ripple" r="0.75" />
        <g className="hoop-net"><NetLines cx={0} cy={0} r={0.75} /></g>
      </g>

      <ellipse ref={shadowRef} className="ball-shadow" rx="0.95" ry="0.6"
        transform={`translate(${start.gx} ${start.gy})`} opacity={start.shadow} />
      <g ref={ballRef} className="ball" transform={`translate(${start.x} ${start.y}) scale(${start.scale})`}>
        <circle r="1.1" className="ball-body" />
        <path d="M -1.1 0 H 1.1 M 0 -1.1 V 1.1" className="ball-seam" />
        <path d="M -0.78 -0.78 Q 0 0 -0.78 0.78 M 0.78 -0.78 Q 0 0 0.78 0.78" className="ball-seam" />
      </g>
    </g>
  );
}
