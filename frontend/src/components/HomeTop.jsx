import PageHero from './PageHero';
import PlayerSearch from './PlayerSearch';
// The signed-in top of Home: what is on today and the player search. The rest of the site is one
// scroll away in Explore, so nothing else sits up here.
export default function HomeTop({ summary, onPlayerClick }) {
  return (
    <section className="hm-top" aria-label="Today">
      <div className="hm-top-inner">
        {/* A no-break space holds the line's height until today's games are known. */}
        <PageHero title="Today in" accent="the NBA" lead={summary || '\u00a0'} />
        <div className="hm-top-tools">
          <PlayerSearch onSelect={onPlayerClick} />
        </div>
      </div>
    </section>
  );
}
