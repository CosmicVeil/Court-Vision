import { useEffect, useRef, useState } from 'react';
import PlayerHeadshot from './PlayerHeadshot';
import { describePlay } from '../utils/broadcast';

/**
 * Compact ESPN-style play list. Each row leads with the team logo, then the
 * event (+2 Points, Rebound, Substitution). Scoring, assist, rebound, steal
 * and block rows also pop a face with the stat. "Full play-by-play" opens the
 * whole feed; the court stays above it.
 */
const PREVIEW_COUNT = 6;

export default function PlayByPlayTicker({ plays = [], isLive = false }) {
  const [full, setFull] = useState(false);
  const [popId, setPopId] = useState(null);
  const lastId = useRef(null);
  const ready = useRef(false);

  const ordered = [...plays].reverse();

  useEffect(() => {
    if (!plays.length) return undefined;
    const newest = plays[plays.length - 1].id;
    if (!ready.current) {
      ready.current = true;
      lastId.current = newest;
      return undefined;
    }
    if (newest === lastId.current) return undefined;
    lastId.current = newest;
    if (!isLive) return undefined;
    setPopId(newest);
    const timer = setTimeout(() => setPopId(null), 1600);
    return () => clearTimeout(timer);
  }, [plays, isLive]);

  if (!plays.length) {
    return <div className="pbp-empty">No play-by-play available for this game yet.</div>;
  }

  const visible = full ? ordered : ordered.slice(0, PREVIEW_COUNT);

  return (
    <div className="pbp">
      <ol className="pbp-espn-list">
        {visible.map(play => (
          <PlayRow key={play.id} play={play} pop={play.id === popId} />
        ))}
      </ol>
      {ordered.length > PREVIEW_COUNT && (
        <button type="button" className="pbp-full" onClick={() => setFull(open => !open)}>
          {full ? 'Hide full play-by-play' : 'Full play-by-play'}
        </button>
      )}
    </div>
  );
}

function PlayRow({ play, pop }) {
  const title = eventTitle(play);
  const chips = statChips(play);
  return (
    <li className={`pbp-espn ${pop ? 'is-pop' : ''} cat-${play.category || 'event'}`}>
      <TeamLogo tricode={play.team} />
      <div className="pbp-espn-body">
        <div className="pbp-espn-top">
          <span className="pbp-espn-title">{title}</span>
          <span className="pbp-espn-clock" data-numeric>
            {play.clock || '–'}
            {play.period ? ` · ${shortPeriod(play.periodLabel, play.period)}` : ''}
          </span>
        </div>
        <p className="pbp-espn-text">{play.text}</p>
        {chips.length > 0 && (
          <div className="pbp-faces">
            {chips.map(chip => (
              <span key={chip.label} className={`pbp-face ${pop ? 'is-pop' : ''}`}>
                <PlayerHeadshot playerId={chip.playerId} name={chip.name} />
                <span>
                  <span className="pbp-face-name">{chip.name}</span>
                  <span className="pbp-face-stat">{chip.label}</span>
                </span>
              </span>
            ))}
          </div>
        )}
      </div>
      {(play.scoring || play.shooting) && (
        <span className="pbp-espn-score" data-numeric>{play.awayScore} {play.homeScore}</span>
      )}
    </li>
  );
}

function TeamLogo({ tricode }) {
  if (!tricode) return <span className="pbp-logo pbp-logo-empty" aria-hidden="true" />;
  const src = `https://a.espncdn.com/i/teamlogos/nba/500/${tricode.toLowerCase()}.png`;
  return <img className="pbp-logo" src={src} alt="" />;
}

function eventTitle(play) {
  const text = String(play.text || '');
  const lower = text.toLowerCase();
  if (/enters the game/.test(lower)) return 'Substitution';
  if (/timeout/.test(lower)) return 'Timeout';
  if (/end of/.test(lower)) return 'End of period';
  if (/rebound/.test(lower)) return 'Rebound';
  if (play.category === 'steal' || /\bsteal/.test(lower)) return 'Steal';
  if (play.category === 'block' || /\bblock/.test(lower)) return 'Block';
  if (play.category === 'miss' || /\bmisses\b/.test(lower)) {
    return play.scoreValue === 3 || /three/.test(lower) ? 'Missed 3PT' : 'Missed FG';
  }
  if (/free throw/.test(lower) && play.scoring) return '+1 Point';
  if (play.category === 'three' || (play.scoring && play.scoreValue === 3)) return '+3 Points';
  if (play.scoring && (play.scoreValue === 2 || play.category === 'dunk' || play.category === 'score')) return '+2 Points';
  if (play.scoring && play.scoreValue === 1) return '+1 Point';
  return 'Play';
}

function statChips(play) {
  const text = String(play.text || '');
  const described = describePlay(play);
  const chips = [];
  const title = eventTitle(play);
  if (title.startsWith('+')) {
    chips.push({
      name: described.name || play.player || 'Scorer',
      playerId: play.playerId,
      label: title.replace('Points', 'PTS').replace('Point', 'PTS'),
    });
    if (described.assist) {
      chips.push({ name: described.assist, playerId: null, label: '+1 AST' });
    }
  } else if (title === 'Steal') {
    chips.push({ name: actorName(text, play) || 'Steal', playerId: play.playerId, label: '+1 STL' });
  } else if (title === 'Block') {
    chips.push({ name: actorName(text, play) || 'Block', playerId: play.playerId, label: '+1 BLK' });
  } else if (title === 'Rebound' && !/team rebound/i.test(text)) {
    chips.push({ name: actorName(text, play) || 'Rebound', playerId: play.playerId, label: '+1 REB' });
  }
  return chips.filter(chip => chip.name);
}

function actorName(text, play) {
  if (play.player) return play.player;
  const match = String(text).match(/^(.+?)\s+(?:makes|misses|blocks|steals|offensive|defensive)\b/i);
  return match ? match[1].trim() : '';
}

function shortPeriod(label, number) {
  if (number >= 5) return `OT${number - 4 > 1 ? number - 4 : ''}`;
  if (number >= 1 && number <= 4) return `Q${number}`;
  return String(label || '').slice(0, 3).toUpperCase();
}
