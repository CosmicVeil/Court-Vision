import ContentSkeleton from "./ContentSkeleton";
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import GameMatchup from './GameMatchup';
import { ModuleNote } from './HomeModule';
import InjuryBadge from './InjuryBadge';
import PlayerCard from './PlayerCard';
import { buildApiUrl } from '../config/api';
import { expireSession, getAuthToken } from '../utils/auth';
import {
  formatDayLabel, formatSlateDate, formatTipoff, getGameCardStats, getGameModelEdge,
} from '../utils/gamePredictions';

const PREVIEW_COUNT = 4;

// Home teaser for the per-game model: the nearest game day's top projected scorers and the model's held-out
// edge. Uses the public preview of /api/game-predictions, so it works signed out. onLoaded lets the page rescan for the cards' reveal
// targets; pass a stable function, so the fetch runs once.
export default function NextGamePreview({ onPlayerClick, onLoaded, isLoggedIn = false }) {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [data, setData] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const token = getAuthToken();
    setLoading(true);
    // date=next: only the nearest day, so the teaser never leads with a game days away.
    const params = new URLSearchParams({ limit: String(PREVIEW_COUNT), sort_by: 'predicted_pts', sort_order: 'desc', date: 'next' });
    fetch(buildApiUrl(`game-predictions?${params}`), { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error(`Per-game preview failed with ${response.status}`);
        return response.json();
      })
      .then(body => {
        if (controller.signal.aborted) return;
        setData(body);
        setFailed(false);
        // The preview in answer to a stored token means it has expired; Home and the header switch.
        if (body.preview) expireSession(token);
      })
      .catch(err => {
        if (controller.signal.aborted) return;
        console.error('Per-game preview fetch failed', err);
        setFailed(true);
      })
      .finally(() => {
        if (controller.signal.aborted) return;
        setLoading(false);
        onLoaded?.();
      });
    return () => controller.abort();
  }, [onLoaded, attempt]);

  const players = data?.predictions || [];
  const edge = getGameModelEdge(data?.accuracy);
  const day = data?.date || data?.slate_date;
  const dayLabel = formatDayLabel(day);
  const actions = (
    <p className="hm-actions">
      <Link to="/recommendations/games" className="hm-link">
        Game picks{!isLoggedIn && <span className="hm-explore-tag">Free account</span>} <span aria-hidden="true">→</span>
      </Link>
    </p>
  );
  if (loading) return <div className="next-game-preview"><ContentSkeleton count={PREVIEW_COUNT} label="Loading game projections…" /></div>;
  if (failed) return <><ModuleNote onRetry={() => setAttempt(count => count + 1)}>Couldn't load projections.</ModuleNote>{actions}</>;
  // No cache yet, or the slate has already been played (stale): say so rather than present old
  // games as upcoming. The links still lead to the full pages.
  if (!players.length || data.stale) return <><ModuleNote>Today's projections aren't ready yet.</ModuleNote>{actions}</>;

  return (
    <div className="next-game-preview">
      <p className="next-game-meta" data-reveal data-numeric>
        {dayLabel}{dayLabel !== formatSlateDate(day) && ` · ${formatSlateDate(day)}`} · {data.games?.length || 0} games
        {edge?.pointsEdge > 0 && <> · <strong>{edge.pointsEdge}% closer</strong> on points than a player's last-10 average</>}
      </p>
      <div className="pc-grid" data-defer>
        {players.map((player, index) => (
          <PlayerCard
            key={`${player.game_id}-${player.espn_id}`}
            index={index}
            player={{ id: player.id ?? player.espn_id, name: player.name, position: player.position }}
            // The photo needs the NBA.com ID; an ESPN-only row gets the silhouette, never an ESPN ID.
            headshotId={player.id ?? null}
            stats={getGameCardStats(player).main}
            statsLabel="Predicted · change vs last 10 games"
            onOpen={() => onPlayerClick({ id: player.id, name: player.name, team: player.team, position: player.position })}
            ctaLabel="Player stats"
          >
            <p className="pc-matchup" data-numeric>
              <GameMatchup player={player} size="md" gameId={player.game_id} />
              <span>{formatTipoff(player.tipoff)}</span>
              <InjuryBadge injury={player.injury} />
            </p>
          </PlayerCard>
        ))}
      </div>
      {actions}
    </div>
  );
}
