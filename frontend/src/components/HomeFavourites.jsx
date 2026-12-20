import { Link } from 'react-router-dom';
import HomeModule from './HomeModule';
import PlayerCard from './PlayerCard';
import { HOME_CARD_LIMIT, getHomeFavourite } from '../utils/homeGames';
import { uniqueFavorites } from '../utils/favorites';
import { playerPath } from '../utils/playerPage';

// The first few saved players and whether they play today. `today` is null until the slate loads.
export default function HomeFavourites({ favourites, today }) {
  return (
    <HomeModule name="favourites" title="Your favourites" lead="The players you saved, and their games today."
      link={{ to: '/favourites', label: 'All favourites' }}>
      <div className="pc-grid" data-defer>
        {uniqueFavorites(favourites).slice(0, HOME_CARD_LIMIT).map((player, index) => {
          const { team, position, stats, statsLabel, game } = getHomeFavourite(player, today);
          return (
            <PlayerCard key={String(player.id ?? player.name)} index={index} player={{ id: player.id, name: player.name, team, position }}
              stats={stats} statsLabel={statsLabel} to={playerPath(player)} linkState={{ player }} ctaLabel="Full profile">
              <p className="pc-matchup" data-numeric>
                {game ? <Link to={game.path} className="hm-fav-game">{game.label}</Link>
                  : <span>{game === null ? 'No game today' : '\u00a0'}</span>}
              </p>
            </PlayerCard>
          );
        })}
      </div>
    </HomeModule>
  );
}
