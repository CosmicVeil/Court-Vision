import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { buildApiUrl } from '../config/api';
import GameProjections, { ProjectedLeaders } from './GameProjections';
import LeadersCompare from './LeadersCompare';
import PillNav from './PillNav';
import StatCompare from './StatCompare';
import TeamLogo from './TeamLogo';
import { useGameProjections } from '../hooks/useGameProjections';
import { teamNickname } from '../utils/broadcast';
import { seasonLeaderRows } from '../utils/leaders';
import { getGameDetailPath, formatGameTime } from '../utils/liveGames';
import { playerPath } from '../utils/playerPage';
import {
  PREVIEW_STAT_ROWS, estimateMatchup, findStanding, formatShortDate, injuryRows, lastGames, leagueAverage,
  predictScore, seasonSeries, standingsWindows, teamAverages, winChanceFromMargin,
} from '../utils/preview';
import { TEAMS, buildTeamEndpoint, espnLogoUrl, formatScore, getTeamPath, summarizeGames } from '../utils/team';
import { matchupColors } from '../utils/teamColors';

/**
 * The pre-game page: everything ESPN's preview has that we have data for (no tickets, odds
 * or polls). It runs on endpoints that already exist, so it needs no backend of its own:
 *
 *   /api/teams/<away>   record, season games, roster averages, injuries
 *   /api/teams/<home>
 *   /api/standings      both conferences
 *
 *   /api/game-predictions?game_id=…   this game's projections (signed in; hooks/useGameProjections)
 *
 *   -> utils/preview.js and utils/leaders.js (pure maths, unit tested) -> the cards below
 */
const teamFullName = tricode => TEAMS[String(tricode || '').toUpperCase()]?.name || teamNickname(tricode);

export default function GamePreview({ game }) {
  const awayTri = game?.away?.tricode;
  const homeTri = game?.home?.tricode;
  const [state, setState] = useState({ status: 'loading' });

  useEffect(() => {
    if (!awayTri || !homeTri) return undefined;
    const controller = new AbortController();
    const get = async endpoint => {
      const response = await fetch(buildApiUrl(endpoint), { signal: controller.signal });
      if (!response.ok) throw new Error(`Unable to load ${endpoint}`);
      return response.json();
    };
    setState({ status: 'loading' });
    Promise.all([
      get(buildTeamEndpoint(awayTri)),
      get(buildTeamEndpoint(homeTri)),
      get('standings').catch(() => null), // the table is a bonus: its failure must not hide the rest
    ]).then(([away, home, standings]) => setState({ status: 'ready', away, home, standings }))
      .catch(reason => { if (reason.name !== 'AbortError') setState({ status: 'error', message: reason.message }); });
    return () => controller.abort();
  }, [awayTri, homeTri]);

  if (state.status === 'loading') {
    return <div className="courtview-loading"><div className="spinner" /><p>LOADING PREVIEW...</p></div>;
  }
  if (state.status === 'error') {
    return <div className="courtview-error"><p>Could not load the team data for this preview.</p></div>;
  }
  return <PreviewBody game={game} away={state.away} home={state.home} standings={state.standings} />;
}

// The preview is split into sub-tabs, like the box score, so each part is a click away instead of a long scroll.
// Matchup comes first and leads with this game's projections; season numbers sit one tab over.
const SECTIONS = [
  ['matchup', 'Matchup'],
  ['projections', 'Projections'],
  ['season', 'Season stats'],
  ['form', 'Recent form'],
  ['injuries', 'Injuries'],
  ['standings', 'Standings'],
];

function PreviewBody({ game, away, home, standings }) {
  const awayTri = game.away.tricode;
  const homeTri = game.home.tricode;
  const { away: awayColor, home: homeColor } = matchupColors(awayTri, homeTri);
  const [section, setSection] = useState('matchup');
  const projections = useGameProjections(game.gameId);

  const awayRow = useMemo(() => findStanding(standings, awayTri), [standings, awayTri]);
  const homeRow = useMemo(() => findStanding(standings, homeTri), [standings, homeTri]);
  // One model for both numbers: the predicted score, and the win chance from its margin, so they
  // can never disagree. Without scoring in the standings it falls back to the records-only estimate.
  const score = useMemo(() => predictScore(awayRow, homeRow, leagueAverage(standings)), [awayRow, homeRow, standings]);
  const matchup = useMemo(() => (score ? winChanceFromMargin(score.margin) : estimateMatchup(away.record, home.record)),
    [score, away, home]);
  // Games opened from this page carry it as the place their back button returns to.
  const location = useLocation();
  const backState = { backTo: location.pathname, backLabel: `${awayTri} @ ${homeTri}` };
  const leaderRows = useMemo(() => seasonLeaderRows(away.roster, home.roster), [away, home]);
  const statRows = useMemo(() => {
    const gamesOf = team => (Number(team.record?.wins) || 0) + (Number(team.record?.losses) || 0);
    const a = teamAverages(away.games, away.roster, gamesOf(away));
    const h = teamAverages(home.games, home.roster, gamesOf(home));
    const show = value => (value === null || value === undefined ? '' : value.toFixed(1));
    return PREVIEW_STAT_ROWS.map(row => ({
      label: row.label, lowerIsBetter: row.lowerIsBetter, away: show(a[row.key]), home: show(h[row.key]),
    }));
  }, [away, home]);
  const series = useMemo(() => seasonSeries(away.games, homeTri), [away, homeTri]);
  const tables = useMemo(() => standingsWindows(standings, [awayTri, homeTri]), [standings, awayTri, homeTri]);
  const sections = SECTIONS.filter(([id]) => id !== 'standings' || tables.length > 0);
  const sides = {
    away: { tricode: awayTri, color: awayColor, pct: matchup.away, points: score?.away, record: away.record, row: awayRow },
    home: { tricode: homeTri, color: homeColor, pct: matchup.home, points: score?.home, record: home.record, row: homeRow },
  };

  return (
    <div className="gp-shell">
      <PillNav className="bs-tabs gp-tabs" tabClassName="bs-tab" label="Preview section" idPrefix="gp" panelId="gp-panel"
        value={section} onChange={setSection}
        items={sections.map(([id, label]) => ({ id, label }))} />

      <div className="gp" id="gp-panel" role="tabpanel" aria-labelledby={`gp-tab-${section}`}>
        {section === 'matchup' && (
          <>
            <section className="gc-card">
              <h3 className="gc-card-title">Matchup predictor</h3>
              <Predictor sides={sides} score={score} />
            </section>
            <section className="gc-card">
              <h3 className="gc-card-title">Game information</h3>
              <GameInfo game={game} away={away} home={home} series={series} backState={backState} />
            </section>
            <section className="gc-card gp-wide">
              <ProjectedLeaders state={projections} awayTri={awayTri} homeTri={homeTri} />
            </section>
          </>
        )}

        {section === 'projections' && (
          <section className="gc-card gp-wide">
            <GameProjections state={projections} awayTri={awayTri} homeTri={homeTri} />
          </section>
        )}

        {section === 'season' && (
          <>
            <section className="gc-card gp-wide">
              <LeadersCompare rows={leaderRows} awayTricode={awayTri} homeTricode={homeTri}
                title="Season leaders" middle="Avg. per game" />
            </section>
            <section className="gc-card gp-wide">
              <StatCompare rows={statRows} awayTricode={awayTri} homeTricode={homeTri} title="Team stats" />
              <p className="gp-note">Points come from game scores. Rebounds, assists, steals and blocks are built from player averages, weighted by games played.</p>
            </section>
          </>
        )}

        {section === 'form' && (
          <section className="gc-card gp-wide">
            <h3 className="gc-card-title">Last five games</h3>
            <div className="gp-last">
              <LastFive team={away} tricode={awayTri} backState={backState} />
              <LastFive team={home} tricode={homeTri} backState={backState} />
            </div>
          </section>
        )}

        {section === 'injuries' && (
          <section className="gc-card gp-wide">
            <h3 className="gc-card-title">Injury report</h3>
            <div className="gp-injuries">
              <Injuries roster={away.roster} tricode={awayTri} />
              <Injuries roster={home.roster} tricode={homeTri} />
            </div>
          </section>
        )}

        {section === 'standings' && tables.length > 0 && (
          <section className="gc-card gp-wide">
            <h3 className="gc-card-title">Standings</h3>
            <div className="gp-standings">
              {tables.map(table => <StandingsTable key={table.conference} table={table} />)}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

// ESPN's donut: each side's share of the ring in its own colour, the two logos in the middle.
// Hovering (or focusing) a side lifts its arc and shows that team's numbers behind the estimate.
function Predictor({ sides, score }) {
  const [active, setActive] = useState(null);
  const R = 52;
  const C = 2 * Math.PI * R;
  const { away, home } = sides;
  const awayLead = away.pct >= home.pct;
  const hover = side => ({
    onMouseEnter: () => setActive(side),
    onMouseLeave: () => setActive(current => (current === side ? null : current)),
    onFocus: () => setActive(side),
    onBlur: () => setActive(current => (current === side ? null : current)),
  });
  const shown = active ? sides[active] : null;
  return (
    <div className={`gp-predictor ${active ? `is-${active}-active` : ''}`}>
      <button type="button" className={`gp-pct ${awayLead ? 'is-lead' : ''}`} {...hover('away')}>
        <b data-numeric>{away.pct}%</b>
        <span>{away.tricode}</span>
      </button>
      <div className="gp-donut-wrap">
        <svg className="gp-donut" viewBox="0 0 140 140" role="img"
          aria-label={`${teamNickname(away.tricode)} ${away.pct} percent, ${teamNickname(home.tricode)} ${home.pct} percent`}>
          <circle cx="70" cy="70" r={R} fill="none" style={{ stroke: home.color }} className={`gp-arc ${active === 'home' ? 'is-active' : ''}`}
            {...hover('home')} />
          <circle cx="70" cy="70" r={R} fill="none" style={{ stroke: away.color }} className={`gp-arc ${active === 'away' ? 'is-active' : ''}`}
            strokeDasharray={`${(C * away.pct) / 100} ${C}`} transform="rotate(-90 70 70)" {...hover('away')} />
          <image href={espnLogoUrl(away.tricode)} x="32" y="49" width="34" height="34" />
          <image href={espnLogoUrl(home.tricode)} x="74" y="49" width="34" height="34" />
        </svg>
        {shown && (
          <div className="gp-donut-tip" role="status" style={{ '--team': shown.color }}>
            <span className="gp-donut-tip-team"><TeamLogo tricode={shown.tricode} />{teamFullName(shown.tricode)}</span>
            <dl>
              <div><dt>Win chance</dt><dd data-numeric>{shown.pct}%</dd></div>
              {Number.isFinite(shown.points) && <div><dt>Predicted points</dt><dd data-numeric>{shown.points}</dd></div>}
              {shown.record && <div><dt>Record</dt><dd data-numeric>{shown.record.wins}-{shown.record.losses}</dd></div>}
              {shown.row?.ppg != null && <div><dt>Scores / allows</dt><dd data-numeric>{shown.row.ppg} / {shown.row.opp_ppg ?? '–'}</dd></div>}
            </dl>
          </div>
        )}
      </div>
      <button type="button" className={`gp-pct ${awayLead ? '' : 'is-lead'}`} {...hover('home')}>
        <b data-numeric>{home.pct}%</b>
        <span>{home.tricode}</span>
      </button>
      {score && (
        <div className="gp-predicted" aria-label={`Predicted score: ${away.tricode} ${score.away}, ${home.tricode} ${score.home}`}>
          <span className="gp-predicted-label">Predicted score</span>
          <span className="gp-predicted-line" data-numeric>
            <span className={score.away > score.home ? 'is-lead' : ''}>{away.tricode} {score.away}</span>
            <span className="gp-predicted-dash">–</span>
            <span className={score.home > score.away ? 'is-lead' : ''}>{score.home} {home.tricode}</span>
          </span>
        </div>
      )}
      <p className="gp-note gp-predictor-note">
        {score
          ? 'CourtVision estimate from each team’s points scored and allowed per game, plus home court. Hover a team for its numbers.'
          : 'CourtVision estimate from season records and home court. Hover a team for its numbers.'}
      </p>
    </div>
  );
}

function GameInfo({ game, away, home, series, backState }) {
  const awaySplit = summarizeGames(away.games);
  const homeSplit = summarizeGames(home.games);
  const time = formatGameTime(game.gameTime);
  const rows = [
    ['Tip-off', [game.statusText && !/\d{1,2}:\d{2}/.test(game.statusText) ? game.statusText : '', time].filter(Boolean).join(' · ')],
    ['Venue', game.arena],
    [`${game.away.tricode} on the road`, awaySplit.away],
    [`${game.home.tricode} at home`, homeSplit.home],
    ['Season series', series.meetings.length
      ? `${series.wins >= series.losses ? game.away.tricode : game.home.tricode} leads ${Math.max(series.wins, series.losses)}–${Math.min(series.wins, series.losses)}`
      : 'First meeting of the season'],
  ].filter(([, value]) => value);
  return (
    <dl className="gp-info">
      {rows.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd data-numeric>{value}</dd></div>
      ))}
      {series.meetings.length > 0 && (
        <ul className="gp-series">
          {series.meetings.map(meeting => (
            <li key={meeting.game_id}>
              <Link to={getGameDetailPath(meeting.game_id)} state={backState}>
                <span>{formatShortDate(meeting.date)}</span>
                <span className={`gp-result is-${meeting.result}`}>{meeting.result}</span>
                <span data-numeric>{formatScore(meeting)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </dl>
  );
}

function LastFive({ team, tricode, backState }) {
  const games = lastGames(team.games);
  return (
    <div className="gp-lastteam">
      <Link to={getTeamPath(tricode)} className="gp-teamhead"><TeamLogo tricode={tricode} />{teamNickname(tricode)}</Link>
      {games.length ? (
        <ul>
          {games.map(game => (
            <li key={game.game_id}>
              <Link to={getGameDetailPath(game.game_id)} state={backState}>
                <span className="gp-date">{formatShortDate(game.date)}</span>
                <span className="gp-opp">{game.is_home ? 'vs' : '@'} <TeamLogo tricode={game.opponent} />{game.opponent}</span>
                <span className={`gp-result is-${game.result}`}>{game.result}</span>
                <span className="gp-score" data-numeric>{formatScore(game)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="gp-empty">No games played yet.</p>}
    </div>
  );
}

function Injuries({ roster, tricode }) {
  const rows = injuryRows(roster);
  return (
    <div className="gp-injteam">
      <Link to={getTeamPath(tricode)} className="gp-teamhead"><TeamLogo tricode={tricode} />{teamNickname(tricode)}</Link>
      {rows.length ? (
        <table>
          <thead><tr><th>Name</th><th>Status</th><th>Est. return</th></tr></thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.id || row.name}>
                <td>
                  <Link to={playerPath({ id: row.id, name: row.name })} className="gp-player-link">{row.name}</Link>
                  {row.position && <span className="gp-pos"> {row.position}</span>}
                </td>
                <td><span className={`gp-status is-${row.status.toLowerCase()}`}>{row.status}</span>{row.detail && <span className="gp-detail"> {row.detail}</span>}</td>
                <td data-numeric>{row.returnDate || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="gp-empty">No injuries reported.</p>}
    </div>
  );
}

function StandingsTable({ table }) {
  return (
    <div className="gp-conf">
      <h4>{table.conference}</h4>
      <table>
        <thead><tr><th>Team</th><th>W</th><th>L</th><th>PCT</th><th>GB</th><th>STRK</th></tr></thead>
        <tbody>
          {table.rows.map((row, index) => (
            <tr key={row.tricode} className={`${row.highlight ? 'is-highlight' : ''} ${index > 0 && row.rank !== table.rows[index - 1].rank + 1 ? 'has-gap' : ''}`}>
              <td>
                <span className="gp-rank" data-numeric>{row.rank}</span>
                <Link to={getTeamPath(row.tricode)} className="gp-team-link"><TeamLogo tricode={row.tricode} />{row.team}</Link>
              </td>
              <td data-numeric>{row.wins}</td>
              <td data-numeric>{row.losses}</td>
              <td data-numeric>{Number(row.pct).toFixed(3).replace(/^0/, '')}</td>
              <td data-numeric>{row.gb ? row.gb : '–'}</td>
              <td data-numeric>{row.streak}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
