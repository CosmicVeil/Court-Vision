import { Link } from 'react-router-dom';
import './HomeModule.css';

// Heading, lead and optional "All ..." link, shared by every section of Home.
export function SectionHead({ id, title, lead, link }) {
  return (
    <div className="home-section-head" data-reveal>
      <div>
        <h2 id={id} className="home-section-title" data-slot="display-heading">{title}</h2>
        {lead && <p className="home-section-lead" data-slot="lead">{lead}</p>}
      </div>
      {link && <Link to={link.to} className="hm-link">{link.label} <span aria-hidden="true">→</span></Link>}
    </div>
  );
}

// The shell every Home module sits in. Where a module is placed is decided by Home; a module never
// knows its own rank. `name` gives the section its anchor (#home-games) and heading id.
export default function HomeModule({ name, title, lead, link, quiet = false, children }) {
  const titleId = `home-${name}-title`;
  return (
    <section id={`home-${name}`} className={`home-section hm-module ${quiet ? 'hm-module--quiet' : ''}`.trim()} aria-labelledby={titleId}>
      <div className="hm-inner">
        <SectionHead id={titleId} title={title} lead={lead} link={link} />
        {children}
      </div>
    </section>
  );
}

// An empty, stale or failed module: one sentence and one action.
export function ModuleNote({ children, onRetry }) {
  return (
    <div className="hm-note" role="status">
      <p>{children}</p>
      {onRetry && <button type="button" className="cta-button secondary" onClick={onRetry}>Retry</button>}
    </div>
  );
}
