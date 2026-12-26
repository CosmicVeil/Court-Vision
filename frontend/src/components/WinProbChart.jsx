import { useMemo, useState } from 'react';
import { estimateWinProbability, winProbabilitySeries } from '../utils/gameClock';
import { matchupColors } from '../utils/teamColors';
import { teamNickname } from '../utils/broadcast';
import { formatPeriod } from '../utils/liveGames';

/**
 * Win probability over the whole game, like ESPN's chart: time runs left to right
 * (the axis is always a full game, so you can see how much is left), the home side's
 * chance is the height, and the area between the line and 50% is filled in the colour
 * of whoever is ahead. Quarter lines sit behind it.
 *
 * Hovering (or arrow keys once focused) picks the moment nearest the pointer and shows
 * that moment's clock, score and both teams' chances.
 */
const W = 400;
const H = 120;
const TOP = 8;
const BOTTOM = H - 8;
const MID = (TOP + BOTTOM) / 2;

const xFor = (minutes, total) => (minutes / total) * W;
const yFor = homePct => TOP + ((100 - homePct) / 100) * (BOTTOM - TOP);

// The series point whose time is closest to `minutes` (the series is sorted by time).
function nearestIndex(series, minutes) {
  let bestIndex = 0;
  series.forEach((point, index) => {
    if (Math.abs(point.x - minutes) < Math.abs(series[bestIndex].x - minutes)) bestIndex = index;
  });
  return bestIndex;
}

export default function WinProbChart({ plays, teams }) {
  const series = useMemo(() => winProbabilitySeries(plays), [plays]);
  const [picked, setPicked] = useState(null); // index into series, or null when not hovering
  const latest = plays[plays.length - 1] || {};
  const now = estimateWinProbability({
    homeScore: latest.homeScore, awayScore: latest.awayScore, period: latest.period, clock: latest.clock,
  });
  const { away: awayColor, home: homeColor } = matchupColors(teams.away, teams.home);

  const total = Math.max(48, Math.ceil((series[series.length - 1]?.x || 0) / 5) * 5 || 48);
  const points = series.map(p => [xFor(p.x, total), yFor(p.home)]);
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  // Closed shape between the curve and the 50% line, so each half can be clipped and coloured separately.
  const area = points.length
    ? `M ${points[0][0].toFixed(1)} ${MID} ${points.map(([x, y]) => `L ${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')} L ${points[points.length - 1][0].toFixed(1)} ${MID} Z`
    : '';
  const end = points[points.length - 1];
  const quarters = [12, 24, 36].filter(minute => minute < total);
  const hovered = picked !== null && series[picked] ? series[picked] : null;
  const hoverAt = hovered ? [xFor(hovered.x, total), yFor(hovered.home)] : null;

  const pick = event => {
    if (!series.length) return;
    const box = event.currentTarget.getBoundingClientRect();
    const minutes = ((event.clientX - box.left) / box.width) * total;
    setPicked(nearestIndex(series, minutes));
  };
  const step = event => {
    if (!series.length || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const from = picked ?? series.length - 1;
    setPicked(Math.min(series.length - 1, Math.max(0, from + (event.key === 'ArrowRight' ? 1 : -1))));
  };

  return (
    <section className="winprob" aria-label="Win probability">
      <h3 className="gc-card-title">Win probability</h3>
      <div className="winprob-readout">
        <span style={{ '--team': awayColor }}><b data-numeric>{now.away}%</b> {teamNickname(teams.away)}</span>
        <span style={{ '--team': homeColor }}>{teamNickname(teams.home)} <b data-numeric>{now.home}%</b></span>
      </div>
      <div className="winprob-plot">
      <svg className="winprob-svg" viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0}
        aria-label={`${teamNickname(teams.away)} ${now.away} percent, ${teamNickname(teams.home)} ${now.home} percent. Use the arrow keys to step through the game.`}
        onPointerMove={pick} onPointerLeave={() => setPicked(null)} onKeyDown={step} onBlur={() => setPicked(null)}>
        <defs>
          <clipPath id="winprob-home"><rect x="0" y="0" width={W} height={MID} /></clipPath>
          <clipPath id="winprob-away"><rect x="0" y={MID} width={W} height={H - MID} /></clipPath>
        </defs>
        {quarters.map(minute => (
          <line key={minute} className="winprob-grid" x1={xFor(minute, total)} x2={xFor(minute, total)} y1={TOP} y2={BOTTOM} />
        ))}
        <line className="winprob-mid" x1="0" x2={W} y1={MID} y2={MID} />
        {area && (
          <>
            <path d={area} style={{ fill: homeColor }} className="winprob-area" clipPath="url(#winprob-home)" />
            <path d={area} style={{ fill: awayColor }} className="winprob-area" clipPath="url(#winprob-away)" />
            <polyline points={line} className="winprob-line" />
            {end && !hoverAt && <circle cx={end[0]} cy={end[1]} r="3.2" className="winprob-dot" />}
          </>
        )}
        {hoverAt && (
          <>
            <line className="winprob-guide" x1={hoverAt[0]} x2={hoverAt[0]} y1={TOP} y2={BOTTOM} />
            <circle cx={hoverAt[0]} cy={hoverAt[1]} r="3.6" className="winprob-dot" />
          </>
        )}
        <text x="4" y={TOP + 9} className="winprob-tag">{teams.home}</text>
        <text x="4" y={BOTTOM - 3} className="winprob-tag">{teams.away}</text>
      </svg>
      {hovered && (
        <div className={`winprob-tip ${hoverAt[0] > W * 0.6 ? 'is-left' : ''}`} role="status"
          style={{ left: `${(hoverAt[0] / W) * 100}%` }}>
          <span className="winprob-tip-when" data-numeric>{[formatPeriod(hovered.period), hovered.clock].filter(Boolean).join(' · ')}</span>
          <span className="winprob-tip-score" data-numeric>{teams.away} {hovered.awayScore} – {hovered.homeScore} {teams.home}</span>
          <span className="winprob-tip-row" style={{ '--team': awayColor }}><span>{teamNickname(teams.away)}</span> <b data-numeric>{hovered.away}%</b></span>
          <span className="winprob-tip-row" style={{ '--team': homeColor }}><span>{teamNickname(teams.home)}</span> <b data-numeric>{hovered.home}%</b></span>
        </div>
      )}
      </div>
      <div className="winprob-axis" aria-hidden="true"
        style={{ gridTemplateColumns: `repeat(4, ${(12 / total) * 100}%) 1fr` }}>
        <span>Q1</span><span>Q2</span><span>Q3</span><span>Q4</span>{total > 48 && <span>OT</span>}
      </div>
    </section>
  );
}
