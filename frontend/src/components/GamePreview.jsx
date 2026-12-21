import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { buildApiUrl } from '../config/api';
import GameProjections from './GameProjections';
import LeadersCompare from './LeadersCompare';
import StatCompare from './StatCompare';
import TeamLogo from './TeamLogo';
import { teamNickname } from '../utils/broadcast';
import { seasonLeaderRows } from '../utils/leaders';
import { getGameDetailPath, formatGameTime } from '../utils/liveGames';
import { playerPath } from '../utils/playerPage';
import {
  PREVIEW_STAT_ROWS, estimateMatchup, findStanding, formatShortDate, injuryRows, lastGames, leagueAverage,
  predictScore, seasonSeries, standingsWindows, teamAverages, winChanceFromMargin,
} from '../utils/preview';
import { buildTeamEndpoint, formatScore, getTeamPath, summarizeGames } from '../utils/team';
import { matchupColors } from '../utils/teamColors';

/**
 * The pre-game page: everything ESPN's preview has that we have data for (no tickets, odds
 * or polls). It runs on endpoints that already exist, so it needs no backend of its own:
 *
 *   /api/teams/<away>   record, season games, roster averages, injuries
 *   /api/teams/<home>
 *   /api/standings      both conferences
 *
 *   -> utils/preview.js and utils/leaders.js (pure maths, unit tested) -> the cards below
 */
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

function PreviewBody({ game, away, home, standings }) {
  const awayTri = game.away.tricode;
  const homeTri = game.home.tricode;
  const { away: awayColor, home: homeColor } = matchupColors(awayTri, homeTri);

  // One model for both numbers: the predicted score, and the win chance from its margin, so they
  // can never disagree. Without scoring in the standings it falls back to the records-only estimate.
  const score = useMemo(() => predictScore(
    findStanding(standings, awayTri), findStanding(standings, homeTri), leagueAverage(standings),
  ), [standings, awayTri, homeTri]);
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

  return (
    <div className="gp">
      <section className="gc-card">
        <h3 className="gc-card-title">Matchup predictor</h3>
        <Predictor matchup={matchup} score={score} awayTri={awayTri} homeTri={homeTri} awayColor={awayColor} homeColor={homeColor} />
      </section>

      <section className="gc-card">
        <h3 className="gc-card-title">Game information</h3>
        <GameInfo game={game} away={away} home={home} series={series} backState={backState} />
      </section>

      <section className="gc-card gp-wide">
        <LeadersCompare rows={leaderRows} awayTricode={awayTri} homeTricode={homeTri}
          title="Season leaders" middle="Avg. per game" />
      </section>

      <section className="gc-card gp-wide">
        <GameProjections gameId={game.gameId} awayTri={awayTri} homeTri={homeTri} />
      </section>

      <section className="gc-card">
        <StatCompare rows={statRows} awayTricode={awayTri} homeTricode={homeTri} title="Team stats" />
        <p className="gp-note">Points come from game scores. Rebounds, assists, steals and blocks are built from player averages, weighted by games played.</p>
      </section>

      <section className="gc-card">
        <h3 className="gc-card-title">Last five games</h3>
        <div className="gp-last">
          <LastFive team={away} tricode={awayTri} backState={backState} />
          <LastFive team={home} tricode={homeTri} backState={backState} />
        </div>
      </section>

      <section className="gc-card gp-wide">
        <h3 className="gc-card-title">Injury report</h3>
        <div className="gp-injuries">
          <Injuries roster={away.roster} tricode={awayTri} />
          <Injuries roster={home.roster} tricode={homeTri} />
        </div>
      </section>

      {tables.length > 0 && (
        <section className="gc-card gp-wide">
          <h3 className="gc-card-title">Standings</h3>
          <div className="gp-standings">
            {tables.map(table => <StandingsTable key={table.conference} table={table} />)}
          </div>
        </section>
      )}
    </div>
  );
}

// ESPN's donut: each side's share of the ring in its own colour, the two logos in the middle.
function Predictor({ matchup, score, awayTri, homeTri, awayColor, homeColor }) {
  const R = 52;
  const C = 2 * Math.PI * R;
  const awayLead = matchup.away >= matchup.home;
  return (
    <div className="gp-predictor">
      <div className={`gp-pct ${awayLead ? 'is-lead' : ''}`}>
        <b data-numeric>{matchup.away}%</b>
        <span>{awayTri}</span>
      </div>
      <svg className="gp-donut" viewBox="0 0 140 140" role="img"
        aria-label={`${teamNickname(awayTri)} ${matchup.away} percent, ${teamNickname(homeTri)} ${matchup.home} percent`}>
        <circle cx="70" cy="70" r={R} fill="none" stroke={homeColor} strokeWidth="14" />
        <circle cx="70" cy="70" r={R} fill="none" stroke={awayColor} strokeWidth="14"
          strokeDasharray={`${(C * matchup.away) / 100} ${C}`} transform="rotate(-90 70 70)" />
        <image href={`https://a.espncdn.com/i/teamlogos/nba/500/${awayTri.toLowerCase()}.png`} x="32" y="49" width="34" height="34" />
        <image href={`https://a.espncdn.com/i/teamlogos/nba/500/${homeTri.toLowerCase()}.png`} x="74" y="49" width="34" height="34" />
      </svg>
      <div className={`gp-pct ${awayLead ? '' : 'is-lead'}`}>
        <b data-numeric>{matchup.home}%</b>
        <span>{homeTri}</span>
      </div>
      {score && (
        <div className="gp-predicted" aria-label={`Predicted score: ${awayTri} ${score.away}, ${homeTri} ${score.home}`}>
          <span className="gp-predicted-label">Predicted score</span>
          <span className="gp-predicted-line" data-numeric>
            <span className={score.away > score.home ? 'is-lead' : ''}>{awayTri} {score.away}</span>
            <span className="gp-predicted-dash">–</span>
            <span className={score.home > score.away ? 'is-lead' : ''}>{score.home} {homeTri}</span>
          </span>
        </div>
      )}
      <p className="gp-note gp-predictor-note">
        {score
          ? 'CourtVision estimate from each team’s points scored and allowed per game, plus home court. Not ESPN’s model.'
          : 'CourtVision estimate from season records and home court. Not ESPN’s model.'}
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
