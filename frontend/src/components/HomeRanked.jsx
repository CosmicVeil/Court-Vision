import { Fragment, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import AIPredictions from './AIPredictions';
import HomeFavourites from './HomeFavourites';
import HomeModule from './HomeModule';
import NextGamePreview from './NextGamePreview';
import {
  MODULE_TITLES as TITLES, RANKED_MODULES, areHomePrefsSaved, getHomeOrder, getMovedModule, getUnsavedChoice, rankModules,
  readHomePrefs, resetHomeHistory, setHomePersonalized,
} from '../utils/homeModules';

const reasonFor = moved => {
  if (!moved) return '';
  return moved.isFirst ? `${TITLES[moved.id]}: shown first because you open it often` : `${TITLES[moved.id]}: moved up because you open it often`;
};

// The one part of Home whose order can change. The order is read from this device before the first
// render and then only moves when the reader uses the control. `gamesSection` is passed for signed-in
// users only: it leads, unless they chose their own order (on the Profile page), which wins over habits.
export default function HomeRanked({ gamesSection, favourites, today, isLoggedIn, onPlayerClick, onContentChange }) {
  const [chosenOrder] = useState(() => (isLoggedIn ? getHomeOrder() : null));
  const [prefs, setPrefs] = useState(() => readHomePrefs());
  const [customizing, setCustomizing] = useState(false);
  const [message, setMessage] = useState({ text: '', failed: false });
  const panelId = useId();

  const available = RANKED_MODULES.filter(id => id !== 'favourites' || (isLoggedIn && favourites.length > 0));
  const order = rankModules(available, prefs.opens);
  const reason = reasonFor(getMovedModule(available, order));

  // Never claims more than happened: an unsaved choice holds until the page is closed or reloaded.
  const report = (done, saved, unsaved = '') => {
    const ok = areHomePrefsSaved();
    setMessage({ failed: !ok, text: ok ? done + saved : `${done}${unsaved} Your browser wouldn't save this, so it lasts until you close or reload the site.` });
  };
  const toggle = () => {
    const next = setHomePersonalized(!prefs.personalized);
    setPrefs(next);
    report(next.personalized ? 'Personal order is on.' : 'Personal order is off.',
      next.personalized ? '' : ' Default order restored and history cleared.');
  };
  const reset = () => {
    setPrefs(resetHomeHistory({ personalized: getUnsavedChoice() }));
    report('Order reset', ' and history cleared.', ' for now.');
  };

  const modules = {
    games: () => <Fragment key="games">{gamesSection}</Fragment>,
    favourites: () => <HomeFavourites key="favourites" favourites={favourites} today={today} />,
    nextGame: () => (
      <HomeModule key="nextGame" name="next-game" title={TITLES.nextGame} link={{ to: '/predictions/games', label: 'All next-game projections' }}
        lead="Projected from recent form, rest, opponent and injuries.">
        <NextGamePreview onPlayerClick={onPlayerClick} onLoaded={onContentChange} isLoggedIn={isLoggedIn} />
      </HomeModule>
    ),
    leaders: () => (
      <HomeModule key="leaders" name="leaders" title={TITLES.leaders} link={{ to: '/predictions', label: 'All season predictions' }}
        lead="Who our model projects to lead this season, based on past seasons' stats.">
        <AIPredictions onPlayerClick={onPlayerClick} onContentChange={onContentChange} />
      </HomeModule>
    ),
  };

  if (chosenOrder) {
    return (
      <>
        {chosenOrder.filter(id => id === 'games' || available.includes(id)).map(id => modules[id]())}
        <div className="home-section hm-control">
          <div className="hm-inner">
            <div className="hm-control-line">
              <p className="hm-control-reason">Shown in the order you chose</p>
              <Link to="/profile" className="hm-control-btn">Change order</Link>
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {gamesSection}
      <div className="home-section hm-control">
        <div className="hm-inner">
          <div className="hm-control-line">
            {reason && <p className="hm-control-reason">{reason}</p>}
            <button type="button" className="hm-control-btn" aria-expanded={customizing} aria-controls={panelId}
              onClick={() => setCustomizing(value => !value)}>
              Customize
            </button>
          </div>
          <div id={panelId} className="hm-control-panel" hidden={!customizing}>
            <button type="button" role="switch" aria-checked={prefs.personalized} className="hm-switch" onClick={toggle}>
              <span className="hm-switch-track" aria-hidden="true" />
              Put what I open most first
            </button>
            <button type="button" className="hm-control-btn" onClick={reset}>Reset</button>
            {isLoggedIn && <Link to="/profile" className="hm-control-btn">Set your own order</Link>}
            <p>Uses the days you opened each area in the last two weeks. Kept on this device only.</p>
          </div>
          <p className={message.failed ? undefined : 'visually-hidden'} role="status">{message.text}</p>
        </div>
      </div>
      {order.map(id => modules[id]())}
    </>
  );
}
