# CourtVision design system

A structural system (tokens, layout anatomy, motion, interaction), adapted from the way marmy.dev is built.
It is **not** a new look: colors, fonts and the dark ember/obsidian visual language stay exactly as they are
(`--color-ember-orange`, `--bg-main`, `--font-heading`, `--font-mono` in `src/pages/Home.css`).

The system is built once, in shared files, and adopted page by page. Phase 1 adopts it on the Live Games page only.

## 1. Tokens (`src/styles/tokens.css`, imported once in `src/main.jsx`)

Structural tokens only. No new colors.

| Group | Tokens |
|---|---|
| Spacing | `--space: 0.25rem` base unit; use `calc(var(--space) * n)` (4px grid). |
| Type scale | `--text-xs .75rem`, `--text-sm .875rem`, `--text-base 1rem`, `--text-lg 1.25rem`, `--text-xl 1.5rem`, `--text-2xl 1.875rem`, `--text-display-sm 3rem`, `--text-display-md 4rem` |
| Display type | `--tracking-display: -0.025em`, `--leading-display: 1.1`, `--leading-snug: 1.25` |
| Radius | `--radius-sm .375rem`, `--radius-md .75rem`, `--radius-lg 1rem`, `--radius-xl 1.5rem` (keep existing `--radius-full`) |
| Motion | `--duration-fast .15s`, `--duration-base .25s`, `--duration-slow .4s`, `--duration-reveal .7s`, `--ease-brand cubic-bezier(.22, 1, .36, 1)` |
| Layout | `--container-page 90rem`, `--container-content 64rem`, `--gutter` 16px on phones, 24px from 768px up |

Global rules in the same file:
- `[data-numeric], table { font-variant-numeric: tabular-nums; }`: scores, clocks and counts must not shift width when they change.
- `h1, h2, h3 { text-wrap: balance; }` and `p { text-wrap: pretty; }`.
- One `@media (prefers-reduced-motion: reduce)` block for the system: reveals become opacity-only (no translate/scale), and infinite decorative animations stop.

Do not rename or remove existing variables in `Home.css`; other pages still use them.

## 2. Section anatomy

Every page section follows the same order, and each part is marked with a `data-slot` attribute (the CSS targets roles, not one-off class names):

1. `data-slot="eyebrow"`: short muted label above the heading.
2. `data-slot="display-heading"`: the heading, display scale, words may rise in with a stagger on first load only.
3. `data-slot="lead"`: one sentence, muted, `max-width: 65ch`.
4. `data-slot="stat-strip"`: a `<dl>` with a top border (`border-top` using the existing subtle border color) and `padding-top: calc(var(--space) * 6)`. Each stat is `<div><dt>label</dt><dd data-numeric>value</dd></div>`, with the value visually above the label (`dt { order: 2 }`), the value at `--text-xl`, the label at `--text-xs` muted.

Existing class names may stay for styling hooks; `data-slot` is added alongside them.

## 3. Scroll reveal (`src/components/ScrollReveal.jsx` + CSS in `tokens.css`)

Progressive enhancement: content is visible by default and is only hidden once JavaScript has confirmed it can reveal it.

- CSS: `html[data-motion] [data-reveal]:not([data-revealed]) { opacity: 0; translate: 0 1.5rem; }`. Transitions on `opacity`/`translate` apply only under `html[data-motion-ready]`, using `--duration-reveal`, `--ease-brand` and a per-element `--reveal-delay` (default `0s`). Variant `data-reveal="fade"` has no translate.
- The component (renders `null`), in `useLayoutEffect`:
  1. Marks every `[data-reveal]` element that is already inside the viewport (top < 92% of viewport height) as `data-revealed` **before** setting `html[data-motion]`, so nothing visible on first paint flashes.
  2. Sets `data-motion`, forces a reflow, then sets `data-motion-ready`.
  3. One shared `IntersectionObserver` (`threshold: 0.12`, `rootMargin: '0px 0px -8% 0px'`) sets `data-revealed` and unobserves each element. No scroll listeners.
  4. A second observer (`rootMargin: '25% 0px'`) toggles `data-offscreen` on `section` and `[data-defer]` elements; CSS pauses all animations inside `[data-offscreen]` (`animation-play-state: paused`).
  5. Takes a `scanKey` prop. When it changes (for example the active tab or page), it observes any new `[data-reveal]` elements. Elements that were already revealed are never hidden again.
  6. Cleans up both observers and removes the `html` attributes on unmount.
- The 30-second data refresh must **not** replay reveals: cards keep stable keys (`gameId`), so React keeps the same DOM nodes and their `data-revealed`.
- Stagger lists by setting `--reveal-delay` per item, capped (for example `Math.min(index, 8) * 60ms`) so long lists don't wait seconds.
- Pure logic (which elements count as already in view, the stagger delay) lives in a small helper module so it can be tested with `node --test` without a DOM.

## 4. Pill nav with a sliding indicator (`src/components/PillNav.jsx`)

For segmented tabs (Today / Upcoming on Live Games).

- A container (`role="tablist"`) holds tab buttons (`role="tab"`, `aria-selected`) and one `aria-hidden` indicator `span` positioned absolutely.
- The indicator sits under the **active** tab and moves to the hovered or focused tab while the pointer or focus is inside the nav. When the pointer leaves, it returns to the active tab.
- Position comes from the target tab's `offsetLeft`/`offsetWidth`. Move it with `transform: translateX()` and set its width (or scale it from a fixed width); the motion itself must only animate `transform`/`opacity`.
- On first render, the indicator appears without gliding (no slide in from 0). It glides only between positions after that.
- Re-measures on resize, and when a tab's badge content changes width (for example "3 LIVE" appearing), using a `ResizeObserver` on the nav.
- Duration `--duration-slow`, `--ease-brand`. Press feedback on tabs: `scale: 0.96` on `:active`, `--duration-fast`.
- Keyboard: Left/Right arrows move between tabs, Enter/Space selects, and `:focus-visible` shows a clear ring.
- Hover-only effects are wrapped in `@media (hover: hover) and (pointer: fine)`.
- Indicator geometry is computed by a pure function (input: tab offsets/widths and the target index; output: x and width) with unit tests.

## 5. Motion rules

- UI motion (hover, press, tab indicator) stays at 250ms or less, except `--duration-slow` for the indicator glide and `--duration-reveal` for scroll reveals.
- Only `transform` and `opacity` are animated. No `transition: all`, and no animating `width`, `height`, `top`, `left`, `box-shadow` or `filter` on frequently seen elements.
- Enter uses `--ease-brand` (ease-out family). Never `ease-in` for UI.
- Continuous animations (live pulse rings and dots) are paused when their section is off screen, and are removed under reduced motion.
- No new dependencies: plain CSS and React only. No Framer Motion, GSAP, Tailwind utilities or icon libraries.

## 6. Chrome stability

Persistent chrome keeps a constant height regardless of its text: the hero meta row (last sync time, refresh button), the tab bar, and the pagination bar. Status text is a single line (`white-space: nowrap; overflow: hidden; text-overflow: ellipsis`) with a reserved `min-height`. Changing "3 LIVE" to "4 LIVE" or a new sync time must not move anything around it.

## 7. Interaction layer

Scroll reveals alone are not enough: pages should also respond to the pointer and to live data. Shared keyframes live in `tokens.css` (`rise`, `tick-in`, `appear`, `float`, `marquee`, `countdown`, `score-pop`, `ripple`, `spin-once`); pages choose where to use them.

- **Entrance choreography, once per load.** Display headings split into words that `rise` in with a 90ms stagger.
- **Data-driven motion.** Motion happens when the data changes, not on a timer. A stat value is keyed by its value, so it `tick-in`s only when it changes. A score that changed since the last fetch gets a fresh key and `score-pop`s. Compute what changed in a pure helper.
- **Floating chips (creative placement).** Small live-data chips are anchored to a side edge of a heading (`left/right: calc(100% + gap)`), never placed by percentage, so they can't cover the text at any width. Use three nested layers so each motion owns one property: the slot places and tilts, the drift layer moves on hover, the chip floats. Desktop only (1100px and up).
- **Floating dock.** Controls the user needs while scrolling move into a fixed pill that slides up once the hero leaves the viewport (an IntersectionObserver on the hero). When hidden, it is `inert` and `aria-hidden`.
- **Pointer play on cards.** Tilt (at most 4°) and a spotlight follow the pointer through CSS variables written in `requestAnimationFrame`, with no React state per move. Primary actions sit in a corner as an arrow button whose label slides out on hover; touch devices always show the label.
- **Ticker.** A marquee of live data, with two copies on the track so translating by -50% loops seamlessly. It pauses on hover and scrolls by hand under reduced motion.
- **Decorative duplicates of real controls** (chips, ticker) are `aria-hidden` with `tabIndex={-1}`. The original control (the card) stays the accessible path.
- **Gating.** Hover effects sit inside `@media (hover: hover) and (pointer: fine)`. Every entrance and loop has a `prefers-reduced-motion: reduce` rule that removes the movement but keeps the state visible.

## 8. Site shell (`src/components/AppShell.jsx`, `SiteHeader.jsx`)

Every route renders inside one **layout route** in `App.jsx`: `<Route element={<AppShell />}>` wraps all pages, and `AppShell` draws a skip link, the shared header and `<Outlet />`, where React Router places the matched page. Every page has exactly one `<main>`: `App.jsx` wraps the pages that don't draw their own, so a new page goes in that group unless it renders `<main>` itself. Pages do not draw their own header or a "← HOME" link. Links that go up one level, such as "← ALL GAMES" on a game page, stay.

- **Links** come from `NAV_LINKS` in `src/utils/siteNav.js`, rendered with `NavLink`, so the current page gets `aria-current="page"`. The CSS styles that attribute, not a class. A nested route such as `/games/:id` keeps its parent link marked.
- **The header stays mounted across routes**, so anything it reads once goes stale. The login state comes from `useSession` (`src/hooks/useSession.js`), a subscription to `localStorage` changes in this tab and others, so the header and Home switch together on login, logout, expiry and changes in another tab. When a server response ends a session, call `expireSession(token)` with the token the request used, never `clearAuth()`. Before applying a successful answer to the signed-in user, ask `isCurrentSession(token)`: someone else may have signed in while it was loading. A route change also closes the menu and the account dropdown.
- **Solid on scroll** without a scroll listener: a hidden 80px sentinel at the top of the document is watched by an `IntersectionObserver`, and the header gets `.scrolled` once it leaves the viewport.
- **Below 1100px** the link row (which needs about 1080px) is replaced by a menu button: a disclosure (`aria-expanded`, `aria-controls="site-menu"`) that opens the same links as a panel. Escape or a click outside closes it. Below 768px the header padding shrinks.
- **Login and SignUp** show the header too, so people can leave the form.
- **Account dropdown** stays mounted and toggles `.open` with the phone menu's fade/slide motion and brand timing tokens; it is inert when closed. Logout clears local auth immediately while the server request finishes in the background, preserving the closing panel's content and fading in the default avatar. While open, the panel follows the session, so another tab's account switch or logout shows at once. Reduced motion disables both transitions.
- Header styles live in `src/components/SiteHeader.css` (moved out of `Home.css`).

## 9. Home modules (`src/pages/Home.jsx`, `src/components/Home*.jsx`)

- **Two tops, one page.** Signed-out visitors get the cinematic intro (`HomeIntro`); signed-in users get a compact top (`HomeTop`) and the intro is never mounted. `Home` subscribes with `useSession` and keys its content by account (`accountKey`), so logging out or switching accounts on `/` swaps the whole page and starts at the top, while a scoring change or a new token does not.
- **One shell.** Every section renders through `HomeModule` (title, lead, "All ..." link, body). Classes are `hm-` prefixed and live in `HomeModule.css`. Use `quiet` for a section set off by a top border.
- **Columns follow the module's width** (container queries): 1, 2 from 520px, 4 from 1000px. At most four items, three when there is one column.
- **Empty, stale and failed states** use `ModuleNote`: one sentence and one action, left aligned. A failed request is never shown as an empty one.
- **Order.** Signed out: games, explore, then the ranked three (favourites, next-game projections, season leaders), then the report card. Signed in: games and the ranked three, then explore, then the report card. A module doesn't know its rank, and the order is settled before the first paint: it is read once when Home mounts and never changes under the reader.
  - **Automatic** is the rule in `src/utils/homeModules.js`: distinct days opened in the last 14, with a lead of at least 3. It moves only the ranked three; games always leads. The days stay in this browser, separately for each account and for signed-out visits.
  - **Chosen** order (Profile, `HomeOrderSettings`) covers games too and always wins until it is reset. It is saved on the account (`users.home_order`) and copied onto the stored user.
- **Reordering control.** Move up and Move down buttons of 44px, never drag only. The pressed button keeps focus, each move is announced, and a button that can't go further is `aria-disabled`, not `disabled`.

## Phase 1 scope: Live Games (`/games`)

Files in scope: `src/pages/LiveGames.jsx`, `src/pages/LiveGames.css`, new `src/styles/tokens.css`, new `src/components/ScrollReveal.jsx`, new `src/components/PillNav.jsx`, their pure helpers in `src/utils/`, `src/main.jsx` (import tokens only), and new tests in `frontend/tests/`.

1. **Hero** uses the section anatomy:
   - eyebrow: the current "REAL-TIME ARENA" badge;
   - display heading: "NBA LIVE SLATE", keeping its ember span;
   - lead: the current subtitle;
   - stat strip with **Live now**, **Today** (game count), **Upcoming** (total) and **Last sync** (time).
   The refresh button stays and lives in the chrome-stable meta row. Stats are derived from data the page already fetches, by a pure helper with tests.
2. **Tabs** become `PillNav`, keeping the live and count badges.
3. **Game cards**: the grid and each card get `data-reveal` with a capped stagger. The live pulse ring pauses off screen. The hover lift uses `transform` only (replace `transition: all` and the `box-shadow` transition on cards with transform/opacity, keeping a static glow on hover if needed). Scores use `data-numeric`.
4. **Loading, empty and pagination** states keep their behavior. Pagination counts use `data-numeric`.
5. **The game detail page** (`LiveGameDetail.jsx`, `GameBoxScore.jsx`) also imports `LiveGames.css`. It must look and behave exactly as before; scope any changed selectors so they don't leak into it.
6. **Behavior is unchanged**: same endpoints, the same 30-second refresh, the same sort order, the same links to `/games/:id`, and existing tests still pass.

Out of scope for Phase 1: every other page, colors and fonts, the navbar, backend changes.

## Light and dark appearance

`src/styles/theme.css` supplies the current visual palette and compact layouts from
`docs/frontend-redesign`. Use `--bg-main`, `--surface`, `--surface-subtle`,
`--text-primary`, `--text-secondary`, `--border-glass`, `--positive`, and `--negative`
for new UI. `--accent-fill` is for filled controls with white text;
`--color-ember-orange` is the contrast-adjusted accent for text and outlines.
Legacy color aliases resolve to these same semantic colors in both modes.

The `/profile` appearance controls work for guests and signed-in users. The
`courtvision-theme` localStorage entry stores Light or Dark for this browser.
Without a valid saved setting the initial theme follows the system preference.
The document bootstrap applies it before paint; `utils/theme.js` handles runtime
switches and cross-tab updates. Appearance changes do not remount routes or reset
filters. Keep the bootstrap and module behavior in agreement (`theme.test.mjs`).

Court choreography, reveals, indicator movement and card interactions remain;
reduced-motion preferences disable movement and reveal all content immediately.

### Reference palette and type

The authoritative values are in `docs/frontend-redesign/light-imagegen-prompts.md`
and `dark-imagegen-prompts.md`. Light uses #F6F4EF / #FFFFFF surfaces, #17211D
ink, #D8D6CE rules and #B94925 accent. Dark uses #111317 / #1D2127 surfaces,
#F4F5F7 text, #A7ADB8 secondary text, #30343B rules and #F27C45 accent.
Light headings use Barlow Condensed; dark headings and interface text use Inter.
Font files and OFL licenses are bundled in `public/fonts` and declared in
`src/styles/fonts.css`. Data surfaces have no decorative glow or shadow;
physical shading stays on the animated basketball.
