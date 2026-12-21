import { useId, useLayoutEffect, useRef, useState } from 'react';
import AIPredictions from './AIPredictions';
import HomeFavourites from './HomeFavourites';
import HomeGames from './HomeGames';
import HomeModule from './HomeModule';
import HomeReportCard from './HomeReportCard';
import NextGamePreview from './NextGamePreview';
import {
  RANKED_MODULES, areHomePrefsSaved, getHomeOrder, getMovedModule, getUnsavedChoice, moveModule, readHomePrefs, resetHomeHistory,
  setHomeOrder, setHomePersonalized,
} from '../utils/homeModules';

const TITLES = {
  games: 'Games', favourites: 'Your favourites', nextGame: 'Next-game projections', leaders: 'Season leaders',
  reportCard: 'Season report card',
};

const reasonFor = moved => {
  if (!moved) return '';
  return moved.isFirst ? `${TITLES[moved.id]}: shown first because you open it often` : `${TITLES[moved.id]}: moved up because you open it often`;
};

// The one part of Home whose order can change. The order is read from this device before the first
// render and then only moves when the reader uses the control.
export default function HomeRanked({ games, favourites, isLoggedIn, onPlayerClick, onContentChange }) {
  const [prefs, setPrefs] = useState(() => readHomePrefs());
  const [customizing, setCustomizing] = useState(false);
  const [message, setMessage] = useState({ text: '', failed: false });
  const panelId = useId();
  // Move buttons by `${id}:${step}`, and the one to focus once a move has re-rendered the list.
  const moveButtons = useRef({});
  const focusAfterMove = useRef(null);

  const available = RANKED_MODULES.filter(id => id !== 'favourites' || (isLoggedIn && favourites.length > 0));
  const order = getHomeOrder(available, prefs);
  // A manual order is the reader's own, so it is never explained by visits.
  const reason = prefs.order ? 'Shown in your order' : reasonFor(getMovedModule(available, order));

  // Moving a row re-renders the list; keep focus on the button that was used, or on its row's other
  // button once it is disabled at an end.
  useLayoutEffect(() => {
    const moved = focusAfterMove.current;
    if (!moved) return;
    focusAfterMove.current = null;
    const at = order.indexOf(moved.id);
    const step = (moved.step < 0 ? at > 0 : at < order.length - 1) ? moved.step : -moved.step;
    moveButtons.current[`${moved.id}:${step}`]?.focus();
  });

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
  const move = (id, step) => {
    const next = setHomeOrder(moveModule(order, id, step, prefs.order));
    setPrefs(next);
    focusAfterMove.current = { id, step };
    report(`${TITLES[id]} moved to position ${getHomeOrder(available, next).indexOf(id) + 1} of ${order.length}.`, '');
  };

  const modules = {
    games: () => <HomeGames key="games" games={games} favourites={favourites} onPlayerClick={onPlayerClick} onContentChange={onContentChange} />,
    favourites: () => <HomeFavourites key="favourites" favourites={favourites} today={games.today} />,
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
    reportCard: () => <HomeReportCard key="reportCard" onContentChange={onContentChange} />,
  };

  return (
    <>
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
            <p>Uses the days you opened each area in the last two weeks. Kept on this device only. Moving a section yourself turns this off.</p>
            <ol className="hm-order" aria-label="Section order">
              {order.map((id, at) => (
                <li key={id} className="hm-order-row">
                  <span className="hm-order-at" aria-hidden="true" data-numeric>{at + 1}</span>
                  <span className="hm-order-name">{TITLES[id]}</span>
                  {[[-1, 'Move up'], [1, 'Move down']].map(([step, label]) => (
                    <button key={step} type="button" className="hm-control-btn" ref={el => { moveButtons.current[`${id}:${step}`] = el; }}
                      disabled={step < 0 ? at === 0 : at === order.length - 1} onClick={() => move(id, step)}>
                      {label}<span className="visually-hidden"> {TITLES[id]}</span>
                    </button>
                  ))}
                </li>
              ))}
            </ol>
          </div>
          <p className={message.failed ? undefined : 'visually-hidden'} role="status">{message.text}</p>
        </div>
      </div>
      {order.map(id => modules[id]())}
    </>
  );
}
