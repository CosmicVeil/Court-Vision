import { useEffect, useId, useRef, useState } from 'react';
import { buildApiUrl } from '../config/api';

const MIN_QUERY = 2;

// What shows with the search bar: the results, a no-match note, a failure note, or nothing. Dismissing
// the list (Escape or a click outside) closes it rather than claiming the query matched no one.
const searchDropdown = ({ query, isSearching, failed = false, resultCount, open }) => {
  if (!open || query.trim().length < MIN_QUERY) return null;
  if (failed && !isSearching) return 'error';
  if (resultCount > 0) return 'results';
  return isSearching ? null : 'no-results';
};

const statusText = (dropdown, count) => ({
  results: `${count} ${count === 1 ? 'player' : 'players'} found. Use the arrow keys to choose.`,
  'no-results': 'No players found',
  error: 'Search unavailable',
}[dropdown] || '');

// The row the arrow keys move to; -1 is the text field itself, so the list wraps through it.
const nextOption = (key, active, count) => {
  if (key === 'ArrowDown') return active + 1 >= count ? -1 : active + 1;
  if (key === 'ArrowUp') return active < 0 ? count - 1 : active - 1;
  return active;
};

// Room for the upward results between the fixed header and the search bar, less the 8px gap above
// the bar and 8px of air under the header. Rounded down so the list never slides under the header.
const heroResultsMaxHeight = (searchTop, headerHeight) => Math.max(0, Math.floor(searchTop - headerHeight - 16));

// The stage starts under the fixed header, and the bar's height on screen depends on the viewport
// and on whether the CTA row below it wraps, so the cap is measured (one read, one write) and
// handed to Home.css as --hero-results-max.
const fitHeroResults = (wrapper, view = window) => {
  if (!wrapper) return;
  const headerHeight = parseFloat(view.getComputedStyle(wrapper).getPropertyValue('--header-height')) || 0;
  const max = heroResultsMaxHeight(wrapper.getBoundingClientRect().top, headerHeight);
  wrapper.style.setProperty('--hero-results-max', `${max}px`);
};

// The player search both versions of Home share: a combobox, so focus stays in the field while the
// arrow keys move through the list. opensUp is for the intro, whose stage clips what hangs below it.
export default function PlayerSearch({ opensUp = false, onSelect, ...props }) {
  const [query, setQuery] = useState('');
  // `query` is the one these players answer: until it matches the field, they belong to the last search.
  const [result, setResult] = useState({ query: '', players: [], failed: false });
  // Typing or focusing the bar opens the list; Escape, leaving it or a click outside closes it.
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const wrapperRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const listId = useId();

  useEffect(() => {
    const term = query.trim();
    setActive(-1);
    if (term.length < MIN_QUERY) {
      setResult({ query: '', players: [], failed: false });
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      let next = { query: term, players: [], failed: true };
      try {
        const response = await fetch(buildApiUrl(`players/search-all?query=${encodeURIComponent(term)}`), { signal: controller.signal });
        if (!response.ok) throw new Error(`Player search failed with ${response.status}`);
        next = { query: term, players: (await response.json()).players || [], failed: false };
      } catch (error) {
        if (!controller.signal.aborted) console.error('Error searching players:', error);
      }
      if (controller.signal.aborted) return;
      setResult(next);
      setActive(-1);
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);

  useEffect(() => {
    const onPointerDown = event => { if (!wrapperRef.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  // Searching from the first keystroke, so the wait neither reads as "no players found" nor leaves the
  // last search's rows there to be picked.
  const isSearching = query.trim().length >= MIN_QUERY && result.query !== query.trim();
  const players = isSearching ? [] : result.players;
  const dropdown = searchDropdown({ query, isSearching, failed: result.failed, resultCount: players.length, open });
  const showList = dropdown === 'results';

  // Fit the upward results to the space above the bar whenever they open, and on resize/rotation.
  useEffect(() => {
    if (!opensUp || dropdown === null) return undefined;
    const fit = () => fitHeroResults(wrapperRef.current);
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [opensUp, dropdown]);

  // Keep the highlighted row visible by scrolling the list only, never the page.
  useEffect(() => {
    const list = listRef.current;
    const option = list?.children[active];
    if (!option) return;
    const bottom = option.offsetTop + option.offsetHeight;
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [active]);

  const choose = player => {
    setQuery('');
    setOpen(false);
    onSelect(player);
  };

  const onKeyDown = event => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      setOpen(false);
      setActive(-1);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!players.length) return;
      event.preventDefault();
      setOpen(true);
      setActive(nextOption(event.key, active, players.length));
    } else if (event.key === 'Enter' && showList) {
      // With no row highlighted, Enter opens the best match for what is typed.
      const player = players[active] ?? players[0];
      if (player) choose(player);
    }
  };

  return (
    <div {...props} className="hero-search-wrapper" ref={wrapperRef}
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <div className="search-bar-container">
        <svg className="search-icon-svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
        <input
          ref={inputRef}
          type="text"
          className="search-input-field"
          placeholder="Search for a player"
          aria-label="Search NBA players by name"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={showList ? listId : undefined}
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          value={query}
          onChange={event => { setQuery(event.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        {isSearching && <div className="search-spinner"></div>}
        {query && (
          <button type="button" className="clear-search-btn" aria-label="Clear search" onClick={() => { setQuery(''); inputRef.current?.focus(); }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          </button>
        )}
      </div>

      {showList && (
        <ul className="search-results-dropdown" role="listbox" id={listId} aria-label="Players" ref={listRef}>
          {players.map((player, index) => (
            // Focus stays in the field (the combobox pattern); mousedown would otherwise take it.
            <li key={`${player.id ?? player.name}-${index}`} id={`${listId}-${index}`} role="option" aria-selected={index === active}
              className="search-result-item" onMouseDown={event => event.preventDefault()} onClick={() => choose(player)}>
              <span className="search-result-player-info">
                <span className="search-result-player-name">{player.name}</span>
                <span className="search-result-player-meta">{player.position}{player.age != null && ` · Age ${player.age}`}</span>
              </span>
              <span className="search-result-player-team">{player.team}</span>
            </li>
          ))}
        </ul>
      )}
      {(dropdown === 'no-results' || dropdown === 'error') && (
        <div className="search-results-dropdown">
          <div className="search-dropdown-no-results">
            {dropdown === 'error' ? 'Search unavailable. Try again in a moment.' : `No players found matching "${query}"`}
          </div>
        </div>
      )}
      <p className="visually-hidden" role="status">{statusText(dropdown, players.length)}</p>
    </div>
  );
}
