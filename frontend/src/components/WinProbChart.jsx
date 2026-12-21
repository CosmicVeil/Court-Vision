import { useMemo } from 'react';
import { estimateWinProbability, winProbabilitySeries } from '../utils/gameClock';
import { matchupColors } from '../utils/teamColors';
import { teamNickname } from '../utils/broadcast';

/**
 * Win probability over the whole game, like ESPN's chart: time runs left to right
 * (the axis is always a full game, so you can see how much is left), the home side's
 * chance is the height, and the area between the line and 50% is filled in the colour
 * of whoever is ahead. Quarter lines sit behind it.
 */
const W = 400;
const H = 120;
const TOP = 8;
const BOTTOM = H - 8;
const MID = (TOP + BOTTOM) / 2;

const xFor = (minutes, total) => (minutes / total) * W;
const yFor = homePct => TOP + ((100 - homePct) / 100) * (BOTTOM - TOP);

export default function WinProbChart({ plays, teams }) {
  const series = useMemo(() => winProbabilitySeries(plays), [plays]);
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

  return (
    <section className="winprob" aria-label="Win probability">
      <h3 className="gc-card-title">Win probability</h3>
      <div className="winprob-readout">
        <span style={{ color: awayColor }}><b data-numeric>{now.away}%</b> {teamNickname(teams.away)}</span>
        <span style={{ color: homeColor }}>{teamNickname(teams.home)} <b data-numeric>{now.home}%</b></span>
      </div>
      <svg className="winprob-svg" viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`${teamNickname(teams.away)} ${now.away} percent, ${teamNickname(teams.home)} ${now.home} percent`}>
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
            <path d={area} fill={homeColor} className="winprob-area" clipPath="url(#winprob-home)" />
            <path d={area} fill={awayColor} className="winprob-area" clipPath="url(#winprob-away)" />
            <polyline points={line} className="winprob-line" />
            {end && <circle cx={end[0]} cy={end[1]} r="3.2" className="winprob-dot" />}
          </>
        )}
        <text x="4" y={TOP + 9} className="winprob-tag" style={{ fill: homeColor }}>{teams.home}</text>
        <text x="4" y={BOTTOM - 3} className="winprob-tag" style={{ fill: awayColor }}>{teams.away}</text>
      </svg>
      <div className="winprob-axis" aria-hidden="true"
        style={{ gridTemplateColumns: `repeat(4, ${(12 / total) * 100}%) 1fr` }}>
        <span>Q1</span><span>Q2</span><span>Q3</span><span>Q4</span>{total > 48 && <span>OT</span>}
      </div>
    </section>
  );
}
