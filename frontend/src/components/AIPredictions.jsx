import ContentSkeleton from "./ContentSkeleton";
import { ModuleNote } from "./HomeModule";
import ResultRegion from "./ResultRegion";
import React, { useEffect, useRef, useState } from "react";
import { API_ENDPOINTS } from "../config/api";
import PillNav from "./PillNav";
import PlayerCard from "./PlayerCard";
import "./PredictionModeToggle.css";
import { getLeaderCardStats } from "../utils/playerCard";
import "./AIPredictions.css";

const EMPTY_PREDICTIONS = {
  top_scorers: [],
  top_assists: [],
  top_rebounders: [],
  top_steals: [],
  top_blocks: [],
  breakout_players: []
};

// How many of each list's players Home shows; the rest are on the Predictions page.
const SHOWN = 4;

const toCardPlayer = (player) => ({
  // NBA.com ID from the API, for the headshot; left undefined (no photo slot) if a row lacks it.
  id: player.PLAYER_ID,
  name: player.PLAYER_NAME,
  team: player.TEAM,
  position: player.POSITION,
  age: Number.isFinite(player.AGE) ? Math.round(player.AGE) : null,
});

// onContentChange reports what is on screen (tab + load state), so the page can rescan for the
// cards' data-reveal targets whenever a new set mounts.
const AIPredictions = ({ onPlayerClick, onContentChange, lazy = true }) => {
  const containerRef = useRef(null);
  const [shouldLoad, setShouldLoad] = useState(!lazy);
  const [predictions, setPredictions] = useState(EMPTY_PREDICTIONS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [activeTab, setActiveTab] = useState('scorers');

  useEffect(() => {
    if (!lazy) return;

    const element = containerRef.current;
    if (!element) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: "250px" }
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, [lazy]);

  useEffect(() => {
    if (!shouldLoad) return;

    let cancelled = false;
    let controller;
    const fetchPredictions = async () => {
      setLoading(true);
      setError(null);
      const maxRetries = 3;
      const baseDelay = 5000; // 5 seconds between retries

      for (let attempt = 0; attempt < maxRetries; attempt++) {
        if (cancelled) return;
        controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 60000);
        try {
          const response = await fetch(API_ENDPOINTS.aiPredictions, { signal: controller.signal });

          if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
          }
          const data = await response.json();
          if (!cancelled) {
            setPredictions(data?.predictions ?? EMPTY_PREDICTIONS);
            setError(null);
          }
          return; // Success - exit retry loop
        } catch (err) {
          if (cancelled) return;
          console.error(`Attempt ${attempt + 1}/${maxRetries} failed:`, err);

          if (attempt < maxRetries - 1) {
            // Wait before retrying (server might be waking up from cold start)
            await new Promise(resolve => setTimeout(resolve, baseDelay * (attempt + 1)));
          } else {
            setError("Couldn't load the season leaders.");
          }
        } finally {
          clearTimeout(timeoutId);
        }
      }
      if (!cancelled) {
        setLoading(false);
      }
    };

    fetchPredictions().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
      controller?.abort();
    };
  }, [shouldLoad, attempt]);


  // `lead` is the stat each tab ranks by; its card shows that stat first.
  const tabs = [
    { id: 'scorers', label: 'Top Scorers', lead: 'ppg', data: predictions.top_scorers },
    { id: 'assists', label: 'Top Assists', lead: 'apg', data: predictions.top_assists },
    { id: 'rebounders', label: 'Top Rebounders', lead: 'rpg', data: predictions.top_rebounders },
    { id: 'steals', label: 'Top Steals', lead: 'spg', data: predictions.top_steals },
    { id: 'blocks', label: 'Top Blocks', lead: 'bpg', data: predictions.top_blocks },
    { id: 'breakout', label: 'Breakout Players', lead: 'ppg', data: predictions.breakout_players }
  ];

  const activeTabData = tabs.find(tab => tab.id === activeTab);
  const waitingToLoad = lazy && !shouldLoad;
  const shownCount = activeTabData?.data?.length ?? 0;
  const contentKey = `${activeTab}:${waitingToLoad || loading ? 'loading' : error ? 'error' : shownCount}`;

  useEffect(() => {
    onContentChange?.(contentKey);
  }, [contentKey, onContentChange]);

  return (
    <div className="ai-predictions-container" ref={containerRef}>
      {/* Same pill tabs as the Game picks stat switch (GameRecommendations.jsx). */}
      <PillNav className="pm-toggle ai-stat-tabs" tabClassName="pm-tab" label="Projection leaders" idPrefix="ai"
        panelId="ai-panel" items={tabs} value={activeTab} onChange={setActiveTab} />

      <ResultRegion changeKey={contentKey} className="predictions-content" id="ai-panel" role="tabpanel"
        aria-labelledby={`ai-tab-${activeTab}`}>
        {waitingToLoad || loading ? (
          <ContentSkeleton count={SHOWN} label="Loading player projections…" />
        ) : error ? (
          <ModuleNote onRetry={() => setAttempt(count => count + 1)}>{error}</ModuleNote>
        ) : activeTabData && activeTabData.data && activeTabData.data.length > 0 ? (
          <div className="pc-grid">
            {activeTabData.data.slice(0, SHOWN).map((player, index) => {
              const { main } = getLeaderCardStats(player, activeTabData.lead);
              return (
                <PlayerCard
                  key={player.PLAYER_NAME}
                  index={index}
                  player={toCardPlayer(player)}
                  stats={main}
                  statsLabel="Predicted · change vs this season"
                  onOpen={() => onPlayerClick && onPlayerClick(player)}
                  ctaLabel="Full projection"
                />
              );
            })}
          </div>
        ) : (
          <ModuleNote>No projections for {activeTabData?.label} yet.</ModuleNote>
        )}
      </ResultRegion>
    </div>
  );
};

export default AIPredictions;
