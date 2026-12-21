/** A team logo from ESPN's CDN (the same source the play-by-play uses). Size it with --logo-size. */
export default function TeamLogo({ tricode, className = '' }) {
  if (!tricode) return <span className={`team-logo team-logo-empty ${className}`.trim()} aria-hidden="true" />;
  return (
    <img
      className={`team-logo ${className}`.trim()}
      src={`https://a.espncdn.com/i/teamlogos/nba/500/${String(tricode).toLowerCase()}.png`}
      alt=""
      loading="lazy"
      decoding="async"
    />
  );
}
