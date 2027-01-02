import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { buildApiUrl } from '../config/api';
import { getScoring } from '../utils/auth';
import { fptsTitle } from '../utils/fantasy';
import { currentSeasonLabel, defaultSeason, formatAbsence, formatSeasonTeams, playerSeasons } from '../utils/gameLog';
import { getGameDetailPath } from '../utils/liveGames';
import './PlayerGameLog.css';

// Matches the backend clamp and fits a full season including preseason, play-in, and playoffs.
const SEASON_GAME_LIMIT = 200;
const AVERAGE_ROWS = [['last5', 'Last 5'], ['last10', 'Last 10'], ['season', 'Season']];
const SEASON_TYPE_TAGS = {
  1: { label: 'PRE', modifier: 'pre' },
  3: { label: 'POST', modifier: 'post' },
  5: { label: 'PLAY-IN', modifier: 'playin' },
};

const formatDate = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const pct = value => (value === null || value === undefined ? '–' : `${value}%`);
const plusMinus = value => (value > 0 ? `+${value}` : `${value ?? '–'}`);
const fpts = value => (value === null || value === undefined ? '–' : Number(value).toFixed(1));
const seasonTag = type => {
  const tag = SEASON_TYPE_TAGS[type];
  return tag && <span className={`game-log-tag game-log-tag--${tag.modifier}`}>{tag.label}</span>;
};

export default function PlayerGameLog({ playerId, history }) {
  const navigate = useNavigate();
  const [selectedSeason, setSelectedSeason] = useState(() => defaultSeason(history));
  // Keyed by player and season so switching shows the loading state.
  const [result, setResult] = useState({ playerId: null, season: selectedSeason, status: 'loading', data: null });

  useEffect(() => {
    if (!playerId) return undefined;
    const controller = new AbortController();
    setResult(prev => ({ ...prev, status: 'loading' }));
    fetch(buildApiUrl(`players/${playerId}/games?limit=${SEASON_GAME_LIMIT}&season=${encodeURIComponent(selectedSeason)}`), { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Game log unavailable');
        return response.json();
      })
      .then(data => !controller.signal.aborted && setResult({ playerId, season: selectedSeason, status: 'ready', data }))
      .catch(error => {
        if (!controller.signal.aborted && error.name !== 'AbortError') setResult({ playerId, season: selectedSeason, status: 'error', data: null });
      });
    return () => controller.abort();
  }, [playerId, selectedSeason]);

  if (!playerId) return <div className="game-log-empty">Game log is unavailable for this player.</div>;

  // The backend lists seasons newest first; without a response, offer the current and selected seasons.
  const currentSeason = currentSeasonLabel();
  const availableSeasons = playerSeasons(result.data?.available_seasons || [...new Set([currentSeason, selectedSeason])], history);
  const seasonOptions = availableSeasons.map(s => ({ value: s, label: s === currentSeason ? `${s} (Current)` : s }));

  const isLoading = result.playerId !== playerId || result.season !== selectedSeason || result.status === 'loading';
  const isError = result.status === 'error';
  const games = result.data?.games || [];
  const averages = result.data?.averages || {};
  const seasonDisplay = isLoading ? selectedSeason : result.data?.season || selectedSeason;
  const seasonTeams = isLoading ? '' : formatSeasonTeams(result.data?.teams);
  const absenceMessage = isLoading ? '' : formatAbsence(result.data?.absence, selectedSeason, result.data?.teams);
  // The API scored fpts with the user's Profile preset (sent as a header), so the tooltip names it.
  const fptsHeader = fptsTitle(getScoring());
  // The date cell holds the real link (keyboard, new tab); the row click is a plain-click shortcut that
  // skips text selection and modifier clicks, which the link handles as new-tab opens.
  const openGame = (event, gameId) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (event.target.closest('a') || window.getSelection()?.toString()) return;
    navigate(getGameDetailPath(gameId));
  };

  return (
    <div className="game-log">
      <div className="game-log-toolbar">
        <div className="game-log-season-group">
          <label htmlFor="game-log-season-select" className="game-log-season-label">
            SEASON
          </label>
          <div className="game-log-select-wrapper">
            <select
              id="game-log-season-select"
              className="game-log-season-select"
              value={selectedSeason}
              onChange={e => setSelectedSeason(e.target.value)}
              disabled={isLoading && result.status !== 'ready'}
            >
              {seasonOptions.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="game-log-season-badge">
          Season: <strong>{seasonDisplay}</strong>
          {seasonTeams && <span className="game-log-season-teams"> · {seasonTeams}</span>}
        </div>
      </div>

      {isLoading ? (
        <div className="game-log-empty">
          <div className="search-spinner game-log-spinner" />
          Loading {selectedSeason} game log...
        </div>
      ) : isError ? (
        <div className="game-log-empty">Game log is unavailable for the {selectedSeason} season.</div>
      ) : !games.length ? (
        absenceMessage ? (
          <div className="game-log-empty">{absenceMessage}</div>
        ) : (
          <div className="game-log-empty">No games recorded for this player in the {selectedSeason} season.</div>
        )
      ) : (
        <>
          <h3 className="secondary-stats-title">Recent Form · {seasonDisplay}</h3>
          <div className="stats-history-scroll-box">
            <table className="stats-history-table game-log-averages">
              <thead><tr><th>Span</th><th>GP</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>FG%</th><th>3P%</th><th title={fptsHeader}>FPTS</th></tr></thead>
              <tbody>
                {AVERAGE_ROWS.filter(([key]) => averages[key]).map(([key, label]) => {
                  const avg = averages[key];
                  return (
                    <tr key={key}>
                      <td><strong>{label}</strong></td><td>{avg.games}</td><td>{avg.minutes}</td>
                      <td className="game-log-highlight">{avg.pts}</td><td>{avg.reb}</td><td>{avg.ast}</td>
                      <td>{avg.stl}</td><td>{avg.blk}</td><td>{pct(avg.fg_pct)}</td><td>{pct(avg.fg3_pct)}</td>
                      <td>{fpts(avg.fpts)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <h3 className="secondary-stats-title game-log-title">All Games ({games.length})</h3>
          <div className="stats-history-scroll-box game-log-scroll" tabIndex={0} role="region" aria-label="Season game log">
            <table className="stats-history-table">
              <thead><tr><th>Date</th><th>Team</th><th>Opp</th><th>Result</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>TOV</th><th>FG</th><th>3PT</th><th>FT</th><th>+/-</th><th title={fptsHeader}>FPTS</th></tr></thead>
              <tbody>
                {games.map(game => (
                  <tr key={game.game_id} className="game-log-row" onClick={event => openGame(event, game.game_id)}>
                    <td><Link to={getGameDetailPath(game.game_id)} className="game-log-game-link">{formatDate(game.date)}</Link>{seasonTag(game.season_type)}</td>
                    <td className="game-log-team">{game.team && game.team !== 'UNK' ? game.team : '–'}</td>
                    <td>{game.is_home ? 'vs' : '@'} {game.opponent}</td>
                    <td><span className={game.result === 'W' ? 'game-log-win' : 'game-log-loss'}>{game.result}</span> {game.score}</td>
                    {game.did_not_play ? (
                      <td colSpan={12} className="game-log-dnp">DNP{game.dnp_reason ? `: ${game.dnp_reason.toLowerCase()}` : ''}</td>
                    ) : (
                      <>
                        <td>{game.minutes}</td><td className="game-log-highlight">{game.pts}</td><td>{game.reb}</td><td>{game.ast}</td>
                        <td>{game.stl}</td><td>{game.blk}</td><td>{game.tov}</td>
                        <td>{game.fgm}-{game.fga}</td><td>{game.fg3m}-{game.fg3a}</td><td>{game.ftm}-{game.fta}</td>
                        <td>{plusMinus(game.plus_minus)}</td><td>{fpts(game.fpts)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
