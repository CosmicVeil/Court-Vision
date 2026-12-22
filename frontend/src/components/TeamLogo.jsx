import { espnLogoUrl } from '../utils/team';

/** A team logo from ESPN's CDN (the same source the play-by-play uses). Size it with --logo-size. */
export default function TeamLogo({ tricode, className = '' }) {
  if (!tricode) return <span className={`team-logo team-logo-empty ${className}`.trim()} aria-hidden="true" />;
  return (
    <img
      className={`team-logo ${className}`.trim()}
      src={espnLogoUrl(tricode)}
      alt=""
      loading="lazy"
      decoding="async"
    />
  );
}
