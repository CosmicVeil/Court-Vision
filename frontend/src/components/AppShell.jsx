import { useEffect, useLayoutEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router-dom';
import useSession from '../hooks/useSession';
import BackToTop from './BackToTop';
import FavouritesNotice from './FavouritesNotice';
import PageMeta from './PageMeta';
import SiteHeader from './SiteHeader';
import { recordModuleOpen } from '../utils/homeModules';
import { shouldResetScroll } from '../utils/scroll';

export default function AppShell() {
  const { pathname } = useLocation();
  const { accountKey } = useSession();
  const gated = /^\/(recommendations(?:\/|$)|players\/|games\/)/i.test(pathname);
  const navigationType = useNavigationType();
  const previousPathRef = useRef(pathname);

  // BrowserRouter keeps the old scroll position across routes, so a new page would open
  // wherever the last one was scrolled to. Jump (not glide) to the top before paint.
  useLayoutEffect(() => {
    if (shouldResetScroll(navigationType, previousPathRef.current, pathname)) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    previousPathRef.current = pathname;
  }, [pathname, navigationType]);

  // Home orders its modules by what this device opens often (kept in localStorage only).
  useEffect(() => { recordModuleOpen(pathname); }, [pathname]);

  // A plain #main-content jump would add a history entry without React Router's state, losing things
  // like the page to return to after login.
  const contentRef = useRef(null);
  const skipToContent = event => {
    event.preventDefault();
    contentRef.current.focus({ preventScroll: true });
    contentRef.current.scrollIntoView();
  };

  return (
    <>
      <PageMeta />
      <a href="#main-content" className="skip-link" onClick={skipToContent}>Skip to main content</a>
      <SiteHeader />
      {/* Where the skip link lands. Not the landmark: each page has its own <main> (App.jsx). */}
      <div id="main-content" ref={contentRef} tabIndex={-1}>
        {/* Reset page state before paint when the resource changes. Query-only tabs keep their state. */}
        <Outlet key={gated ? JSON.stringify([pathname, accountKey]) : pathname} />
      </div>
      <BackToTop />
      <FavouritesNotice />
    </>
  );
}
