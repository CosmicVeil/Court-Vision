import { useEffect, useState } from 'react';
import HomeModule from './HomeModule';
import { buildApiUrl } from '../config/api';
import { getAccuracyHighlights } from '../utils/predictionAccuracy';
import { formatPraGameDate } from '../utils/weeklyPra';

// How this season's projections are holding up against the games played so far. Renders nothing
// until the API reports a snapshot the backend rated as good.
export default function HomeReportCard({ onContentChange }) {
  const [highlights, setHighlights] = useState(null);

  useEffect(() => {
    fetch(buildApiUrl('predictions/accuracy'))
      .then(res => (res.ok ? res.json() : null))
      .then(data => { setHighlights(getAccuracyHighlights(data)); onContentChange(); })
      .catch(e => console.error("Prediction accuracy fetch failed", e));
  }, [onContentChange]);

  if (!highlights) return null;
  return (
    <HomeModule name="report-card" title={`${highlights.season} report card`} quiet
      lead="How this season's projections compare with the games played so far.">
      <div className="model-accuracy-block" data-reveal>
        <div className="model-accuracy">
          <div className="model-accuracy-copy">
            <p className="model-accuracy-claim">
              <strong>{highlights.edgePct}% closer</strong> on scoring than assuming every player repeats last season
            </p>
            <p className="model-accuracy-meta">
              {highlights.players} players with {highlights.minGames}+ games · updated {formatPraGameDate(highlights.asOf)}
            </p>
          </div>
          <dl className="model-accuracy-stats">
            {highlights.stats.map(stat => (
              <div key={stat.key} className="model-accuracy-stat">
                <dt>{stat.label} avg miss</dt>
                <dd data-numeric>±{stat.miss}</dd>
              </div>
            ))}
          </dl>
        </div>
        {highlights.bestCalls.length > 0 && (
          <ul className="called-it-grid" aria-label="Closest projections so far">
            {highlights.bestCalls.map(call => (
              <li key={call.id} className="called-it-card">
                <span className="model-accuracy-eyebrow">Called it</span>
                <h3 className="called-it-name">{call.name}</h3>
                <p className="model-accuracy-meta">{call.meta}</p>
                <table className="called-it-table">
                  <thead>
                    <tr><td /><th scope="col">Projected</th><th scope="col">Actual</th></tr>
                  </thead>
                  <tbody>
                    {call.stats.map(stat => (
                      <tr key={stat.key}>
                        <th scope="row">{stat.label}</th>
                        <td>{stat.predicted}</td>
                        <td>{stat.actual}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </li>
            ))}
          </ul>
        )}
      </div>
    </HomeModule>
  );
}
