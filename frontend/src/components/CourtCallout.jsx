import PlayerHeadshot from './PlayerHeadshot';
import { kitColor } from '../utils/teamColors';
import { describePlay } from '../utils/broadcast';

const TAGS = {
  three: '3-Pointer',
  dunk: 'Dunk',
  andone: 'And-one',
  score: 'Basket',
  steal: 'Steal',
  block: 'Block',
};

// The big number on the right of the card.
function badge(described, play) {
  switch (described.kind) {
    case 'three': return '+3';
    case 'steal': return 'STL';
    case 'block': return 'BLK';
    default: return `+${play.scoreValue || 2}`;
  }
}

/**
 * The one card that slides up over the court when a key play happens: face, name, what
 * they did, and the points in the team's colour. Render it with key={play.id} so each
 * new play starts its own entrance. `callout.leaving` plays the exit.
 */
export default function CourtCallout({ callout }) {
  if (!callout?.play) return null;
  const { play, side, leaving } = callout;
  const described = describePlay(play);
  if (!described.line) return null;
  return (
    <div
      className={`score-card kind-${described.kind} ${leaving ? 'is-leaving' : ''}`}
      style={{ '--team': kitColor(play.team, side) }}
      role="status"
    >
      <PlayerHeadshot playerId={play.playerId} name={described.name} className="score-card-photo" />
      <div className="score-card-copy">
        <span className="score-card-tag">{TAGS[described.kind] || 'Play'}</span>
        <strong className="score-card-name">{described.name}</strong>
        <span className="score-card-line">{described.line}</span>
      </div>
      <span className="score-card-points" data-numeric>{badge(described, play)}</span>
    </div>
  );
}
