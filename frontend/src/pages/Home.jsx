import { useLayoutEffect, useReducer, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import "./Home.css";
import HomeExplore from "../components/HomeExplore";
import HomeGames from "../components/HomeGames";
import HomeIntro from "../components/HomeIntro";
import { SectionHead } from "../components/HomeModule";
import HomeRanked from "../components/HomeRanked";
import HomeReportCard from "../components/HomeReportCard";
import HomeTop from "../components/HomeTop";
import ScrollReveal from "../components/ScrollReveal";
import useHomeGames from "../hooks/useHomeGames";
import useSession from "../hooks/useSession";
import { getFavorites, normalizeFavoritePlayer } from "../utils/favorites";
import { getTodaySummary } from "../utils/homeGames";
import { playerPath } from "../utils/playerPage";

// Back to the top, before paint, when the account changes under a mounted Home. Rendered ahead of
// ScrollReveal, so it has already jumped when ScrollReveal measures what is on screen.
function JumpToTopOnChange({ value }) {
  const previousRef = useRef(value);
  useLayoutEffect(() => {
    if (previousRef.current !== value) window.scrollTo({ top: 0, behavior: 'instant' });
    previousRef.current = value;
  }, [value]);
  return null;
}

// Keyed by account in Home: logging in or out, or switching accounts, starts fresh, so favourites and
// account-only data from before can't linger.
function HomeContent({ isLoggedIn, games }) {
  const navigate = useNavigate();
  const [favourites] = useState(() => (isLoggedIn ? getFavorites().map(normalizeFavoritePlayer) : []));
  // Each module calls this when its content arrives, so ScrollReveal rescans and it animates in.
  const [contentKey, contentChanged] = useReducer(count => count + 1, 0);

  // Opens the player page. Cards hand over a name or a row (AI leader rows use upper-case keys);
  // the row goes along in router state so the page can show it while the full profile loads.
  const handlePlayerClick = (playerInput) => {
    if (!playerInput) return;
    const player = typeof playerInput === 'string' ? { name: playerInput } : {
      ...playerInput,
      name: playerInput.name || playerInput.PLAYER_NAME,
      team: playerInput.team || playerInput.TEAM || playerInput.TEAM_ABBREVIATION,
      position: playerInput.position || playerInput.POSITION,
    };
    if (!player.name) return;
    navigate(playerPath(player), { state: { player } });
  };

  const gamesSection = (
    <HomeGames games={games} favourites={favourites} onPlayerClick={handlePlayerClick} onContentChange={contentChanged} />
  );

  // Signed in, Games can be moved, so it belongs to the ordered group and Explore follows that group.
  return (
    <>
      {isLoggedIn
        ? <HomeTop summary={getTodaySummary(games.today)} onPlayerClick={handlePlayerClick} />
        : <HomeIntro onPlayerClick={handlePlayerClick} />}
      {!isLoggedIn && gamesSection}
      {!isLoggedIn && <HomeExplore isLoggedIn={false} />}
      <HomeRanked gamesSection={isLoggedIn ? gamesSection : null} favourites={favourites} today={games.today} isLoggedIn={isLoggedIn}
        onPlayerClick={handlePlayerClick} onContentChange={contentChanged} />
      {isLoggedIn && <HomeExplore isLoggedIn />}
      <HomeReportCard onContentChange={contentChanged} />

      {/* One closing CTA for everyone; only the account link depends on login state. */}
      <section className="home-section home-cta" aria-labelledby="home-cta-title">
        <div className="hm-inner">
          <SectionHead
            id="home-cta-title"
            title="Ready to go deeper?"
            lead="Live box scores, multi-season player stats, season projections and next-game predictions, all in one place."
          />
          {/* No data-reveal: the last row of the page can't scroll up into the reveal zone, so it would stay hidden. */}
          <div className="home-cta-actions">
            <Link to="/stats" className="cta-button primary large">START ANALYZING</Link>
            {!isLoggedIn && (
              <Link to="/create-account" className="cta-button secondary large">CREATE FREE ACCOUNT</Link>
            )}
          </div>
        </div>
      </section>

      <ScrollReveal scanKey={`${games.status}:${contentKey}`} />
    </>
  );
}

const Home = () => {
  // Subscribed, not read once: Home stays mounted through a logout on "/", an expired session or a
  // change in another tab, and has to switch versions with the header.
  const { isLoggedIn, accountKey } = useSession();
  const games = useHomeGames();

  return (
    <div className="main-wrapper">
      <JumpToTopOnChange value={accountKey} />
      <HomeContent key={accountKey} isLoggedIn={isLoggedIn} games={games} />
    </div>
  );
};

export default Home;
