import PlayerHeadshot from './PlayerHeadshot';
import { describePlay } from '../utils/broadcast';

const TITLES = {
  three: '3-Pointer',
  dunk: 'Dunk',
  andone: 'And-one',
  score: 'Basket',
  steal: 'Steal',
  block: 'Block',
};

/** The card that pops over the court when a key play happens. */
export default function CourtCallout({ play }) {
  if (!play) return null;
  const described = describePlay(play);
  if (!described.line) return null;
  return (
    <div className={`broadcast broadcast-${described.kind}`} role="status">
      <PlayerHeadshot playerId={play.playerId} name={described.name} className="broadcast-photo" />
      <div className="broadcast-copy">
        <span className="broadcast-tag">{TITLES[described.kind] || 'Play'}</span>
        <strong className="broadcast-name">{described.name}</strong>
        <span className="broadcast-line">{described.line}</span>
      </div>
    </div>
  );
}
