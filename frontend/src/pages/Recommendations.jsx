import ContentSkeleton from '../components/ContentSkeleton';
import LockIcon from '../components/LockIcon';
import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { OutageError, StaleNotice } from '../components/Outage';
import PlayerHeadshot from '../components/PlayerHeadshot';
import PredictionModeToggle from '../components/PredictionModeToggle';
import TiltCard from '../components/TiltCard';
import { buildApiUrl } from '../config/api';
import { expireSession, getAuthToken, isCurrentSession } from '../utils/auth';
import { FPTS_TITLE, getFantasyComparison } from '../utils/fantasy';
import { formatSavedAt, getSavedAnswer, saveAnswer } from '../utils/lastAnswer';
import { playerPath } from '../utils/playerPage';
import { enterDelay } from '../utils/scrollReveal';
import { formatSoFarLine } from '../utils/seasonSoFar';
import './Recommendations.css';

// Spotlight categories: the API stat key, its display name and the card's role tag.
const SPOTLIGHTS = [
  { stat: 'PPG', name: 'PPG', role: 'Scoring Outbreak' },
  { stat: 'APG', name: 'APG', role: 'Playmaking Visionary' },
  { stat: 'RPG', name: 'RPG', role: 'Glass Dominator' },
  { stat: 'FANTASY', name: 'FPTS', role: 'Fantasy Riser' },
];

const Recommendations = () => {
  // { stat: its top player, or null when the list is empty }
  const [topPerformers, setTopPerformers] = useState({});
  const [spotlightLoading, setSpotlightLoading] = useState(true);
  // Recommendations need a free account; set when the API answers 401 (signed out or expired).
  const [needsAuth, setNeedsAuth] = useState(false);
  // null when everything loaded, else { savedAt }: when the older players shown are from, if any are.
  const [outage, setOutage] = useState(null);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const fetchTop = async stat => {
      try {
        const res = await fetch(buildApiUrl(`recommendations/${stat}`), { signal: controller.signal });
        if (res.status === 401) return { stat, unauthorized: true };
        if (!res.ok) throw new Error(`Recommendations for ${stat} failed with ${res.status}`);
        const data = await res.json();
        if (!Array.isArray(data)) throw new Error('Unexpected recommendations response');
        return { stat, player: data[0] ?? null };
      } catch (err) {
        if (!controller.signal.aborted) console.error('Error fetching spotlights', err);
        return { stat, failed: true };
      }
    };
    const fetchSpotlights = async () => {
      const token = getAuthToken();
      const results = await Promise.all(SPOTLIGHTS.map(({ stat }) => fetchTop(stat)));
      if (controller.signal.aborted) return;
      setSpotlightLoading(false);
      setRetrying(false);
      if (results.some(r => r.unauthorized)) {
        expireSession(token);
        setNeedsAuth(true);
        return;
      }
      const loaded = Object.fromEntries(results.filter(r => !r.failed).map(r => [r.stat, r.player]));
      if (!results.some(r => r.failed)) {
        if (isCurrentSession(token)) saveAnswer('recommendations', loaded);
        setTopPerformers(loaded);
        setOutage(null);
        return;
      }
      // Only real predictions fill the gaps: the last ones this account loaded here.
      const saved = getSavedAnswer('recommendations');
      setTopPerformers({ ...saved?.data, ...loaded });
      setOutage({ savedAt: saved?.savedAt ?? null });
    };
    fetchSpotlights();
    return () => controller.abort();
  }, [attempt]);

  const retry = () => { setRetrying(true); setAttempt(count => count + 1); };
  const spotlights = SPOTLIGHTS.filter(({ stat }) => topPerformers[stat]);

  const insights = [
    {
      id: 1,
      title: 'Rising Stars',
      category: 'Trending',
      description: 'Young players showing exceptional growth this season with significant stat improvements',
      icon: 'TREND',
      details: 'Biggest predicted PRA jumps for players next season',
      link: '/recommendations/PRA'
    },

    {
      id: 2,
      title: 'Bucket Getters',
      category: 'Trending',
      description: 'Young players showing exceptional growth this season with significant PPG improvements',
      icon: 'PPG',
      details: 'Biggest predicted PPG jumps for players next season',
      link: '/recommendations/PPG'
    },

    {
      id: 3,
      title: 'Assist Leaders',
      category: 'Trending',
      description: 'Young players showing exceptional growth this season with significant APG improvements',
      icon: 'APG',
      details: 'Biggest predicted APG jumps for players next season',
      link: '/recommendations/APG'
    },

    {
      id: 4,
      title: 'Rebound Leaders',
      category: 'Trending',
      description: 'Young players showing exceptional growth this season with significant RPG improvements',
      icon: 'RPG',
      details: 'Biggest predicted RPG jumps for players next season',
      link: '/recommendations/RPG'
    },

    {
      id: 5,
      title: 'Fantasy Risers',
      category: 'Trending',
      description: 'Players projected to add the most FanDuel fantasy points per game across every stat',
      icon: 'FPTS',
      details: 'Biggest predicted fantasy points per game jumps for players next season',
      link: '/recommendations/FANTASY'
    }
  ]

  return (
    <div className="recommendations-wrapper">
      <PredictionModeToggle base="/recommendations" value="season" />
      <header className="recommendations-header" data-enter>
        <div className="stats-nav-top">
          <span className="cv-section-badge">INTELLIGENCE RADAR</span>
        </div>
        <h1 className="recommendations-title">
          Breakout <span className="text-ember">recommendations</span>
        </h1>
        <p className="recommendations-subtitle">
          Players our model expects to improve the most per game next season, compared with their current averages
        </p>
      </header>

      <div className="recommendations-content">
        <div className="recommendations-section">
          
          {/* Live AI Spotlight Section */}
          <div className="spotlight-section">
            <h2 className="spotlight-heading">LIVE AI RADAR</h2>
            <p className="spotlight-subheading">The #1 predicted breakout players across the league next season</p>
            {spotlightLoading ? (
              <ContentSkeleton variant="spotlight" count={4} label="Loading recommendations…" />
            ) : needsAuth ? (
              <div className="predictions-locked">
                <div className="predictions-locked-icon" aria-hidden="true"><LockIcon /></div>
                <h2 className="predictions-locked-title">Sign in to see full predictions</h2>
                <p className="predictions-locked-desc">
                  Breakout recommendations are a free account feature. Log in or create an
                  account to see the players our model projects to make the biggest jumps.
                </p>
                <div className="predictions-locked-actions">
                  <Link to="/login" state={{ from: '/recommendations' }} className="empty-cta">Log In</Link>
                  <Link to="/create-account" state={{ from: '/recommendations' }} className="empty-cta prediction-auth-secondary">
                    Create Account
                  </Link>
                </div>
              </div>
            ) : spotlights.length === 0 ? (
              outage ? (
                <OutageError as="h3" title="Couldn't load recommendations" busy={retrying} onRetry={retry}>
                  Our predictions aren't answering right now.
                </OutageError>
              ) : <p className="section-description">No recommendations available yet.</p>
            ) : (
              <>
              <StaleNotice open={Boolean(outage)} busy={retrying} onRetry={retry}>
                {outage?.savedAt
                  ? `Couldn't load the latest predictions. These are from ${formatSavedAt(outage.savedAt)} and may be out of date.`
                  : "Some of the predictions couldn't be loaded."}
              </StaleNotice>
              <div className="spotlight-grid">
                {spotlights.map(({ stat: s, name, role }, index) => {
                  const player = topPerformers[s];
                  const improvement = player[`${s}_IMPROVEMENT`] || 0;
                  const fantasy = getFantasyComparison(player);
                  // The spotlight hands over name, team and position only, so the player page is found by name.
                  const pagePlayer = { name: player.PLAYER_NAME || player.name, team: player.TEAM || player.team, position: player.POSITION || player.position };

                  return (
                    <TiltCard key={s} className="spotlight-card" data-enter style={enterDelay(index + 1)} cta="Full projection">
                      <div className="spotlight-badge-row">
                        <span className="spotlight-stat-tag">{name} Spotlight</span>
                        <span className="spotlight-role-tag">{role}</span>
                      </div>
                      <div className="rec-who">
                        <PlayerHeadshot playerId={player.PLAYER_ID} name={player.PLAYER_NAME} className="rec-photo" />
                        <div className="rec-who-text">
                          <h3 className="spotlight-player-name">
                            <Link to={playerPath(pagePlayer)} state={{ player: pagePlayer }} className="card-open">
                              {player.PLAYER_NAME}
                            </Link>
                          </h3>
                          <div className="spotlight-team-badge">{player.TEAM} · {player.POSITION}</div>
                        </div>
                      </div>
                      
                      <div className={`spotlight-growth-badge ${improvement >= 0 ? 'positive' : 'negative'}`}>
                        {improvement >= 0 ? '+' : ''}{improvement.toFixed(1)}% {name} Breakout
                      </div>
                      
                      <div className="spotlight-stats-list">
                        {['PPG', 'APG', 'RPG'].map((statName) => {
                          const lastVal = player[`${statName}_LAST`] || 0;
                          const predVal = player[`PREDICTED_${statName}`] || 0;
                          const impVal = player[`${statName}_IMPROVEMENT`] || 0;
                          const isMainStat = statName === s;
                          
                          return (
                            <div key={statName} className={`spotlight-stat-row ${isMainStat ? 'highlighted' : ''}`}>
                              <span className="stat-label">{statName}</span>
                              <div className="spotlight-stat-comparison">
                                <span className="spotlight-stat-val">{lastVal.toFixed(1)}</span>
                                <span className="spotlight-stat-arrow">→</span>
                                <span className="spotlight-stat-val predicted">{predVal.toFixed(1)}</span>
                              </div>
                              <span className={`spotlight-stat-growth ${impVal >= 0 ? 'positive' : 'negative'}`}>
                                {impVal >= 0 ? '+' : ''}{impVal.toFixed(1)}%
                              </span>
                            </div>
                          );
                        })}
                        {fantasy && (
                          <div className={`spotlight-stat-row ${s === 'FANTASY' ? 'highlighted' : ''}`}>
                            <span className="stat-label" title={FPTS_TITLE}>FPTS</span>
                            <div className="spotlight-stat-comparison">
                              <span className="spotlight-stat-val">{fantasy.last.toFixed(1)}</span>
                              <span className="spotlight-stat-arrow">→</span>
                              <span className="spotlight-stat-val predicted">{fantasy.predicted.toFixed(1)}</span>
                            </div>
                            <span className={`spotlight-stat-growth ${fantasy.change >= 0 ? 'positive' : 'negative'}`}>
                              {fantasy.change >= 0 ? '+' : ''}{fantasy.change.toFixed(1)}%
                            </span>
                          </div>
                        )}
                        <div className="spotlight-stat-row">
                          <span className="stat-label">2026-27 SO FAR</span>
                          <span className="spotlight-stat-val" data-numeric>{formatSoFarLine(player)}</span>
                        </div>
                      </div>
                    </TiltCard>
                  );
                })}
              </div>
              </>
            )}
          </div>

          {/* Held back until the spotlight resolves: shown under the small loader, these cards would
              be pushed off-screen when the four tall spotlight cards arrive (a layout shift). */}
          {!spotlightLoading && (
            <>
              <h2 className="section-heading" data-enter style={enterDelay(4)}>Basketball Insights & Trends</h2>
              <p className="section-description" data-enter style={enterDelay(4)}>
                Discover key insights, trends, and analysis powered by AI to help you understand the game better
              </p>
              <div className="recommendations-grid">
                {insights.map((insight) => (
                  <TiltCard key={insight.id} className="recommendation-card insight-card" data-enter style={enterDelay(insight.id + 4)}>
                    <div className="card-header">
                      <div className="insight-icon">{insight.icon}</div>
                      <div className="category-badge">{insight.category}</div>
                    </div>
                    <div className="card-body">
                      <h3 className="insight-title">{insight.title}</h3>
                      <p className="recommendation-reason">{insight.description}</p>
                      <div className="insight-details">
                        <span className="details-text">{insight.details}</span>
                      </div>
                    </div>
                    <div className="card-footer">
                      <Link to={insight.link} className="view-stats-link">
                        Explore More →
                      </Link>
                    </div>
                  </TiltCard>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default Recommendations;
