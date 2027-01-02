import ContentSkeleton from '../components/ContentSkeleton';
import LockIcon from '../components/LockIcon';
import FavouriteStar from '../components/FavouriteStar';
import React, { useCallback, useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { loadFavorites, toggleFavorite } from '../utils/favoritesStore';
import { getScoring, isAuthenticated } from '../utils/auth';
import { fptsTitle } from '../utils/fantasy';
import { buildApiUrl } from '../config/api';
import { scrollToIfAbove } from '../utils/scroll';
import { playerPath } from '../utils/playerPage';
import FilterBar from '../components/FilterBar';
import { ModuleNote } from '../components/HomeModule';
import PageHero from '../components/PageHero';
import Pagination from '../components/Pagination';
import PlayerCard from '../components/PlayerCard';
import PlayerHeadshot from '../components/PlayerHeadshot';
import useFavorites from '../hooks/useFavorites';
import useFlip from '../hooks/useFlip';
import useListQuery from '../hooks/useListQuery';
import ScrollReveal from '../components/ScrollReveal';
import { formatSeason, getStatsHeroStats } from '../utils/pageHero';
import { getSeasonCardStats } from '../utils/playerCard';
import './Stats.css';

// Everything the URL may carry for this list, with its default (only non-defaults show up).
const LIST_DEFAULTS = { q: '', team: '', position: '', season: '', status: '', sort: 'name', order: 'asc', page: 1, view: 'table' };
const LIST_ALLOWED = {
  sort: ['name', 'team', 'position', 'ppg', 'apg', 'rpg', 'spg', 'bpg', 'fg_pct', 'fg3_pct', 'ft_pct', 'fantasy', 'games'],
  order: ['asc', 'desc'],
  season: ['2020', '2021', '2022', '2023', '2024', '2025', '2026', '2027'],
  status: ['former'],
  view: ['table', 'cards'],
};
const STATS_PAGE_SIZE = 100;
// Newest first; the label shows the NBA season each year ends.
const SEASON_OPTIONS = ['2027', '2026', '2025', '2024', '2023', '2022', '2021', '2020']
  .map(year => ({ value: year, label: `${year - 1}-${year.slice(2)} (${year})` }));
// Former players are those missing from this season, each shown at their final season (issue #146).
const STATUS_OPTIONS = [{ value: 'former', label: 'Former Players' }];

const Stats = () => {
  const [query, updateQuery, { pending, loading, setLoading, searchDraft, setSearchDraft }] = useListQuery(LIST_DEFAULTS, LIST_ALLOWED);
  const { q: searchTerm, team: selectedTeam, position: selectedPosition, season: selectedYear,
    status: selectedStatus, sort: sortBy, order: sortOrder, page: currentPage, view: viewMode } = query;

  const [players, setPlayers] = useState([]);
  const [error, setError] = useState(null);
  const [teams, setTeams] = useState([]);
  const [positions, setPositions] = useState([]);
  const [totalPages, setTotalPages] = useState(1);
  const [totalPlayers, setTotalPlayers] = useState(0);
  const { ids: favorites, status: favoritesStatus } = useFavorites();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const navigate = useNavigate();
  const gridRef = useRef(null);
  const resultsRef = useRef(null);
  useFlip(gridRef);

  const goToPage = (page) => {
    updateQuery({ page });
    scrollToIfAbove(resultsRef.current);
  };


  const handleFavoriteToggle = (player) => {
    if (!isAuthenticated()) {
      setShowAuthModal(true);
      return;
    }
    toggleFavorite(player);
  };

  // A row opens the player page (its name and the cards are links); the row is its placeholder while
  // the full profile loads.
  const handlePlayerClick = (player) => {
    if (!player) return;
    navigate(playerPath(player), { state: { player } });
  };

  useEffect(() => {
    fetchTeams();
    fetchPositions();
  }, []);

  const fetchPlayers = useCallback(async (signal) => {
    try {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams({
        page: currentPage.toString(),
        limit: String(STATS_PAGE_SIZE),
        sort_by: sortBy,
        sort_order: sortOrder,
      });
      
      if (searchTerm) params.append('search', searchTerm);
      if (selectedTeam) params.append('team', selectedTeam);
      if (selectedPosition) params.append('position', selectedPosition);
      if (selectedStatus) params.append('status', selectedStatus);
      else if (selectedYear) params.append('year', selectedYear);

      const response = await fetch(buildApiUrl(`players?${params}`), { signal });
      if (!response.ok) throw new Error('Failed to fetch players');
      
      const data = await response.json();
      if (signal.aborted) return;
      // Keep the source season with navigation hints. A historical line is not current.
      const rows = data.players || [];
      setPlayers(selectedYear ? rows.map(player => ({ ...player, sourceYear: selectedYear })) : rows);
      setTotalPages(data.pagination?.total_pages || 1);
      setTotalPlayers(data.pagination?.total || 0);
    } catch (err) {
      if (signal.aborted) return;
      setPlayers([]);
      setError(err.message);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [setLoading, currentPage, searchTerm, selectedTeam, selectedPosition, selectedYear, selectedStatus, sortBy, sortOrder]);

  // Each change aborts the previous request, so a slow older response can never overwrite a
  // newer one (last request wins).
  useEffect(() => {
    const controller = new AbortController();
    fetchPlayers(controller.signal);
    return () => controller.abort();
  }, [fetchPlayers]);

  const fetchTeams = async () => {
    try {
      const response = await fetch(buildApiUrl('teams'));
      if (response.ok) {
        const data = await response.json();
        setTeams(data.teams || []);
      }
    } catch (err) {
      console.error('Failed to fetch teams:', err);
    }
  };

  const fetchPositions = async () => {
    try {
      const response = await fetch(buildApiUrl('positions'));
      if (response.ok) {
        const data = await response.json();
        setPositions(data.positions || []);
      }
    } catch (err) {
      console.error('Failed to fetch positions:', err);
    }
  };

  const handleSearch = (e) => {
    setSearchDraft(e.target.value);
    updateQuery({ q: e.target.value, page: 1 });
  };

  const handleTeamFilter = (e) => {
    updateQuery({ team: e.target.value, page: 1 });
  };

  const handlePositionFilter = (e) => {
    updateQuery({ position: e.target.value, page: 1 });
  };

  const handleYearFilter = (e) => {
    updateQuery({ season: e.target.value, status: '', page: 1 });
  };

  // Former players span every past season, so picking a status clears the season and vice versa.
  const handleStatusFilter = (e) => {
    updateQuery({ status: e.target.value, season: '', page: 1 });
  };

  const clearFilters = () => {
    setSearchDraft('');
    updateQuery({ q: '', team: '', position: '', season: '', status: '', page: 1 });
  };

  // Players arrive pre-sorted from the backend
  const sortedPlayers = players;

  const handleSort = (newSortBy) => {
    if (sortBy === newSortBy) {
      updateQuery({ order: sortOrder === 'asc' ? 'desc' : 'asc', page: 1 });
    } else {
      // Default descending for stats (highest first), ascending for text fields
      const isText = newSortBy === 'name' || newSortBy === 'team' || newSortBy === 'position';
      updateQuery({ sort: newSortBy, order: isText ? 'asc' : 'desc', page: 1 });
    }
    scrollToIfAbove(resultsRef.current);
  };

  // Built before the early returns, so the first load and errors keep the same heading.
  const hero = (
    <PageHero
      eyebrow="PLAYER DATABASE"
      title="Player"
      accent="Stats"
      lead="Browse and analyze comprehensive player performance metrics, season averages, and AI projections"
      stats={getStatsHeroStats({
        ready: !pending && !error && (!loading || players.length > 0),
        total: totalPlayers, year: selectedYear, former: selectedStatus === 'former', sort: sortBy, order: sortOrder, page: currentPage, totalPages,
      })}
    />
  );

  return (
    <div className="stats-container">
      {/* Rescans when the card view opens or a new page of players arrives. */}
      <ScrollReveal scanKey={viewMode === 'cards' ? players : null} />
      {hero}

      <FilterBar
        search={{ value: searchDraft, onChange: handleSearch }}
        filters={[
          { key: 'team', label: 'Team', allLabel: 'All Teams', value: selectedTeam, onChange: handleTeamFilter, options: teams },
          { key: 'position', label: 'Position', allLabel: 'All Positions', value: selectedPosition, onChange: handlePositionFilter, options: positions },
          { key: 'status', label: 'Status', allLabel: 'Active Players', value: selectedStatus, onChange: handleStatusFilter, options: STATUS_OPTIONS },
          { key: 'season', label: 'Season', allLabel: 'All Seasons', value: selectedYear, onChange: handleYearFilter, options: SEASON_OPTIONS },
        ]}
        onClear={clearFilters}
      />

      {favoritesStatus === 'error' && (
        <ModuleNote onRetry={loadFavorites}>Couldn't load your favourites, so saved players aren't marked.</ModuleNote>
      )}

      {/* View Mode and Sorting */}
      <div className="controls-section" ref={resultsRef}>
        <div className="view-mode-toggle">
          <button 
            className={`view-btn ${viewMode === 'table' ? 'active' : ''}`}
            onClick={() => updateQuery({ view: 'table' })}
          >
            Table View
          </button>
          <button 
            className={`view-btn ${viewMode === 'cards' ? 'active' : ''}`}
            onClick={() => updateQuery({ view: 'cards' })}
          >
            Card View
          </button>
        </div>
        
        <div className="sorting-section">
          <span className="sort-label">Sort by:</span>
          <button 
            className={`sort-btn ${sortBy === 'name' ? 'active' : ''}`}
            onClick={() => handleSort('name')}
          >
            Name {sortBy === 'name' && (sortOrder === 'asc' ? '↑' : '↓')}
          </button>
          <button 
            className={`sort-btn ${sortBy === 'team' ? 'active' : ''}`}
            onClick={() => handleSort('team')}
          >
            Team {sortBy === 'team' && (sortOrder === 'asc' ? '↑' : '↓')}
          </button>
          <button 
            className={`sort-btn ${sortBy === 'position' ? 'active' : ''}`}
            onClick={() => handleSort('position')}
          >
            Position {sortBy === 'position' && (sortOrder === 'asc' ? '↑' : '↓')}
          </button>
          <button 
            className={`sort-btn ${sortBy === 'ppg' ? 'active' : ''}`}
            onClick={() => handleSort('ppg')}
          >
            PPG {sortBy === 'ppg' && (sortOrder === 'asc' ? '↑' : '↓')}
          </button>
          <button 
            className={`sort-btn ${sortBy === 'apg' ? 'active' : ''}`}
            onClick={() => handleSort('apg')}
          >
            APG {sortBy === 'apg' && (sortOrder === 'asc' ? '↑' : '↓')}
          </button>
          <button 
            className={`sort-btn ${sortBy === 'rpg' ? 'active' : ''}`}
            onClick={() => handleSort('rpg')}
          >
            RPG {sortBy === 'rpg' && (sortOrder === 'asc' ? '↑' : '↓')}
          </button>
          <button 
            className={`sort-btn ${sortBy === 'fg_pct' ? 'active' : ''}`}
            onClick={() => handleSort('fg_pct')}
          >
            FG% {sortBy === 'fg_pct' && (sortOrder === 'asc' ? '↑' : '↓')}
          </button>
          {/* League-wide ranking by actual fantasy points, scored with the user's Profile preset. */}
          <button
            className={`sort-btn ${sortBy === 'fantasy' ? 'active' : ''}`}
            onClick={() => handleSort('fantasy')}
            title={fptsTitle(getScoring())}
          >
            FPTS {sortBy === 'fantasy' && (sortOrder === 'asc' ? '↑' : '↓')}
          </button>
          <button 
            className={`sort-btn ${sortBy === 'games' ? 'active' : ''}`}
            onClick={() => handleSort('games')}
          >
            Games {sortBy === 'games' && (sortOrder === 'asc' ? '↑' : '↓')}
          </button>
        </div>
        {/* Announces reloads to screen readers too; the dimmed results alone are visual only. */}
        <span data-slot="results-status" role="status" data-numeric>
          {loading ? 'Updating…' : error ? '' : `${totalPlayers} players`}
        </span>
      </div>

      {/* Players Display */}
      {error && !loading ? (
        // Same hint as Predictions/Standings: a failed fetch here usually means the API is down.
        <div className="error" role="alert">
          Error: {error}
          <br />
          Make sure the Flask API server is running on {import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:5001' : 'https://court-vision-zxuj.onrender.com')}
        </div>
      ) : pending || (loading && players.length === 0) ? (
        <ContentSkeleton variant={viewMode === 'table' ? 'table' : 'cards'} count={viewMode === 'table' ? 12 : 6} label="Loading NBA players…" />
      ) : viewMode === 'table' ? (
        <div className="table-container" data-results aria-busy={loading}>
          <div className="table-wrapper">
            <table className="players-table">
              <thead>
                <tr>
                  <th onClick={() => handleSort('name')} className="sortable">
                    Player {sortBy === 'name' && (sortOrder === 'asc' ? '↑' : '↓')}
                  </th>
                  <th onClick={() => handleSort('team')} className="sortable">
                    Team {sortBy === 'team' && (sortOrder === 'asc' ? '↑' : '↓')}
                  </th>
                  <th onClick={() => handleSort('position')} className="sortable">
                    Position {sortBy === 'position' && (sortOrder === 'asc' ? '↑' : '↓')}
                  </th>
                  <th>Age</th>
                  {selectedStatus === 'former' && <th>Last Season</th>}
                  <th onClick={() => handleSort('ppg')} className="sortable">
                    PPG {sortBy === 'ppg' && (sortOrder === 'asc' ? '↑' : '↓')}
                  </th>
                  <th onClick={() => handleSort('apg')} className="sortable">
                    APG {sortBy === 'apg' && (sortOrder === 'asc' ? '↑' : '↓')}
                  </th>
                  <th onClick={() => handleSort('rpg')} className="sortable">
                    RPG {sortBy === 'rpg' && (sortOrder === 'asc' ? '↑' : '↓')}
                  </th>
                  <th onClick={() => handleSort('spg')} className="sortable">
                    SPG {sortBy === 'spg' && (sortOrder === 'asc' ? '↑' : '↓')}
                  </th>
                  <th onClick={() => handleSort('bpg')} className="sortable">
                    BPG {sortBy === 'bpg' && (sortOrder === 'asc' ? '↑' : '↓')}
                  </th>
                  <th onClick={() => handleSort('fg_pct')} className="sortable">
                    FG% {sortBy === 'fg_pct' && (sortOrder === 'asc' ? '↑' : '↓')}
                  </th>
                  <th onClick={() => handleSort('fg3_pct')} className="sortable">
                    3P% {sortBy === 'fg3_pct' && (sortOrder === 'asc' ? '↑' : '↓')}
                  </th>
                  <th onClick={() => handleSort('ft_pct')} className="sortable">
                    FT% {sortBy === 'ft_pct' && (sortOrder === 'asc' ? '↑' : '↓')}
                  </th>
                  <th onClick={() => handleSort('fantasy')} className="sortable" title={fptsTitle(getScoring())}>
                    FPTS {sortBy === 'fantasy' && (sortOrder === 'asc' ? '↑' : '↓')}
                  </th>
                  <th onClick={() => handleSort('games')} className="sortable">
                    Games {sortBy === 'games' && (sortOrder === 'asc' ? '↑' : '↓')}
                  </th>
                  <th className="favorite-header">Favorite</th>
                </tr>
              </thead>
              <tbody>
                {!loading && sortedPlayers.map((player, index) => (
                  <tr key={player.id || index} className="stats-row-clickable" onClick={() => handlePlayerClick(player)}>
                    {/* A real link for crawlers, keyboards and new tabs; it stops the click so the row doesn't navigate too. */}
                    <td className="player-name-cell">
                      <span className="player-name-with-photo">
                        <PlayerHeadshot playerId={player.id} name={player.name} className="player-row-photo" />
                        <strong><Link to={playerPath(player)} state={{ player }} className="player-name-link"
                          onClick={event => event.stopPropagation()}>{player.name}</Link></strong>
                      </span>
                    </td>
                    <td>
                      <span className="team-badge-table">{player.team}</span>
                    </td>
                    <td>
                      <span className="position-badge-table">{player.position}</span>
                    </td>
                    <td>{player.age}</td>
                    {selectedStatus === 'former' && <td>{player.last_season ? formatSeason(player.last_season) : '–'}</td>}
                    <td className="stat-cell">{player.stats?.ppg_last?.toFixed(1) || '0.0'}</td>
                    <td className="stat-cell">{player.stats?.apg_last?.toFixed(1) || '0.0'}</td>
                    <td className="stat-cell">{player.stats?.rpg_last?.toFixed(1) || '0.0'}</td>
                    <td className="stat-cell">{player.stats?.spg_last?.toFixed(1) || '0.0'}</td>
                    <td className="stat-cell">{player.stats?.bpg_last?.toFixed(1) || '0.0'}</td>
                    <td className="stat-cell">{player.stats?.fg_pct_last?.toFixed(1) || '0.0'}%</td>
                    <td className="stat-cell">{player.stats?.fg3_pct_last?.toFixed(1) || '0.0'}%</td>
                    <td className="stat-cell">{player.stats?.ft_pct_last?.toFixed(1) || '0.0'}%</td>
                    <td className="stat-cell">{player.stats?.fantasy_last?.toFixed(1) ?? '–'}</td>
                    <td className="stat-cell">{player.stats?.games_played || 0}</td>
                    <td className="favorite-cell">
                      <button
                        className={`favorite-btn ${favorites.has(player.id) ? 'favorited' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleFavoriteToggle(player);
                        }}
                        title={favorites.has(player.id) ? 'Remove from favorites' : 'Add to favorites'}
                        aria-label={favorites.has(player.id) ? `Remove ${player.name} from favorites` : `Add ${player.name} to favorites`}
                        aria-pressed={favorites.has(player.id)}
                      >
                        <FavouriteStar selected={favorites.has(player.id)} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="pc-grid" ref={gridRef} data-results aria-busy={loading}>
          {sortedPlayers.map((player, index) => {
            const { main, extra } = getSeasonCardStats(player);
            return (
              <PlayerCard
                key={player.id}
                index={index}
                player={player}
                stats={main}
                statsLabel={player.last_season ? `Final Season Stats (${formatSeason(player.last_season)})` : 'Current Season Stats'}
                extraStats={extra}
                isFavorite={favorites.has(player.id)}
                onToggleFavorite={() => handleFavoriteToggle(player)}
                to={playerPath(player)}
                linkState={{ player }}
                ctaLabel="Full profile"
              >
                <div className="player-trends">
                  <h4>Performance Trends</h4>
                  <div className="trends-grid">
                    <div className="trend-item">
                      <span className="trend-label">Consistency</span>
                      <span className="trend-value consistency">{player.trends?.consistency_score?.toFixed(2) || '0.00'}</span>
                    </div>
                    <div className="trend-item">
                      <span className="trend-label">PPG Trend</span>
                      <span className={`trend-value ${(player.trends?.ppg_trend || 0) > 0 ? 'positive' : (player.trends?.ppg_trend || 0) < 0 ? 'negative' : 'neutral'}`}>
                        {(player.trends?.ppg_trend || 0) > 0 ? '+' : ''}{player.trends?.ppg_trend?.toFixed(1) || '0.0'}
                      </span>
                    </div>
                    <div className="trend-item">
                      <span className="trend-label">APG Trend</span>
                      <span className={`trend-value ${(player.trends?.apg_trend || 0) > 0 ? 'positive' : (player.trends?.apg_trend || 0) < 0 ? 'negative' : 'neutral'}`}>
                        {(player.trends?.apg_trend || 0) > 0 ? '+' : ''}{player.trends?.apg_trend?.toFixed(1) || '0.0'}
                      </span>
                    </div>
                    <div className="trend-item">
                      <span className="trend-label">RPG Trend</span>
                      <span className={`trend-value ${(player.trends?.rpg_trend || 0) > 0 ? 'positive' : (player.trends?.rpg_trend || 0) < 0 ? 'negative' : 'neutral'}`}>
                        {(player.trends?.rpg_trend || 0) > 0 ? '+' : ''}{player.trends?.rpg_trend?.toFixed(1) || '0.0'}
                      </span>
                    </div>
                  </div>
                </div>
              </PlayerCard>
            );
          })}
        </div>
      )}

      {!pending && !error && <Pagination
        page={currentPage}
        totalPages={totalPages}
        totalItems={totalPlayers}
        pageSize={STATS_PAGE_SIZE}
        onPageChange={goToPage}
      />}

      {/* Custom GUI Authentication Warning Modal */}
      {showAuthModal && (
        <div className="stats-modal-backdrop" onClick={() => setShowAuthModal(false)}>
          <div className="stats-modal-container" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '450px', textAlign: 'center', padding: '3rem 2rem' }}>
            <button className="stats-modal-close-btn" onClick={() => setShowAuthModal(false)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
            <div style={{ marginBottom: '1.5rem' }} aria-hidden="true"><LockIcon /></div>
            <h2 className="empty-title" style={{ fontSize: '1.8rem', marginBottom: '1rem', color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '1px', fontFamily: "'Outfit', sans-serif", fontWeight: 900 }}>Authentication Required</h2>
            <p className="empty-description" style={{ color: 'var(--text-secondary)', fontSize: '1.05rem', lineHeight: '1.6', marginBottom: '2rem' }}>
              You must create an account or log in to save your favorite NBA players and customize your analytics tracking!
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <Link to="/login" state={{ from: '/stats' }} className="empty-cta" style={{ textDecoration: 'none', padding: '0.8rem 2rem', fontSize: '1rem', textAlign: 'center' }}>Log In</Link>
              <Link to="/create-account" state={{ from: '/stats' }} className="empty-cta" style={{ textDecoration: 'none', padding: '0.8rem 2rem', fontSize: '1rem', background: 'rgba(255,255,255,0.06)', borderColor: 'rgba(255,255,255,0.15)', color: 'var(--text-primary)', boxShadow: 'none', textAlign: 'center' }}>Create Account</Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Stats;
