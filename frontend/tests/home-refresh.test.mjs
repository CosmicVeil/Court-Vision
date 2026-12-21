import assert from "node:assert/strict";
import test from "node:test";
import { readSource } from "./helpers.mjs";

const home = readSource("Home.jsx");
const intro = readSource("HomeIntro.jsx");
const css = readSource("Home.css");
const moduleCss = readSource("HomeModule.css");
const reducedCss = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));

test("Home uses the shared reveal instead of its own observer and classes", () => {
  assert.doesNotMatch(home, /useScrollReveal|scroll-reveal|classList\.add\('revealed'\)/);
  assert.doesNotMatch(css, /\.scroll-reveal|\.revealed\b/);
  assert.match(home, /import ScrollReveal from "\.\.\/components\/ScrollReveal"/);
  // Modules fill in after their own fetches, so the scan reruns as each one reports new content.
  assert.match(home, /<ScrollReveal scanKey=\{`\$\{games\.status\}:\$\{favouritesStatus\}:\$\{contentKey\}`\} \/>/);
  for (const file of ["HomeGames.jsx", "HomeReportCard.jsx"]) assert.match(readSource(file), /onContentChange\(\);/, file);
  assert.match(readSource("HomeRanked.jsx"), /onLoaded=\{onContentChange\}/);
  assert.match(readSource("HomeRanked.jsx"), /onContentChange=\{onContentChange\}/);
});

test("the hero's on-screen blocks enter on mount; the undefined heroReveal keyframe is gone", () => {
  assert.match(intro, /className="hero-subtitle" data-enter>/);
  assert.match(intro, /className="hero-cta" data-enter style=\{enterDelay\(1\)\}/);
  assert.doesNotMatch(css, /heroReveal/);
  assert.doesNotMatch(css, /\.hero-cta\s*\{[^}]*opacity:\s*0/);
});

test("sections below the intro share one heading anatomy and reveal in a stagger", () => {
  const shell = readSource("HomeModule.jsx");
  assert.match(shell, /<div className="home-section-head" data-reveal>/);
  assert.match(shell, /className="home-section-title" data-slot="display-heading"/);
  assert.match(shell, /data-slot="lead"/);
  // Every module renders through the shell; the closing section uses its heading directly.
  for (const file of ["HomeGames.jsx", "HomeExplore.jsx", "HomeFavourites.jsx", "HomeReportCard.jsx"]) {
    assert.equal(readSource(file).match(/<HomeModule\b/g)?.length, 1, file);
  }
  assert.equal(readSource("HomeRanked.jsx").match(/<HomeModule\b/g)?.length, 2);
  assert.equal(home.match(/<SectionHead\b/g)?.length, 1);
  const games = readSource("HomeGames.jsx");
  assert.match(games, /className="hm-card hm-game" data-reveal style=\{\{ '--reveal-delay': getRevealDelay\(index\) \}\}/);
  assert.match(games, /className="hm-grid" data-defer/);
});

test("the last row of the page is not left waiting for a reveal it can't scroll to", () => {
  assert.match(home, /<div className="home-cta-actions">/);
});

test("no Home card transitions everything on hover", () => {
  assert.doesNotMatch(css + moduleCss, /\.hm-[a-z-]+ \{[^}]*transition: all/);
  assert.doesNotMatch(css, /\.(featured-card|step-item)\b/);
});

test("the intro respects reduced motion", () => {
  assert.match(intro, /matchMedia\('\(prefers-reduced-motion: reduce\)'\)/);
  assert.match(intro, /if \(reducedMotion\.matches\) \{[\s\S]*?return;\s*\}\s*window\.addEventListener\('scroll', onScroll/);
  assert.match(intro, /reducedMotion\.addEventListener\('change', syncMotion\)/);
  assert.match(reducedCss, /\.cv-hero-wrapper \{ height: 100vh; \}/);
  assert.match(reducedCss, /\.cv-svg-line \{ animation: none; opacity: 1; \}/);
  assert.match(reducedCss, /\.cv-court-spotlight \{ animation: none; \}/);
});

test("Home's interactive elements are keyboard reachable with the ember focus ring", () => {
  assert.match(readSource("HomeGames.jsx"), /<button\s+type="button"\s+className="hm-open"/);
  assert.match(readSource("HomeGames.jsx"), /<Link to=\{card\.path\} className="hm-open hm-card-link"/);
  for (const [styles, selector] of [[css, ".cta-button:focus-visible"], [moduleCss, ".hm-card:has(.hm-open:focus-visible)"],
    [css, '.search-result-item[aria-selected="true"] { outline'], [css, ".search-bar-container:has(.search-input-field:focus-visible)"]]) {
    const at = styles.indexOf(selector);
    assert.ok(at >= 0, `${selector} has a focus style`);
    assert.match(styles.slice(at, styles.indexOf("}", at)), /outline: 2px solid var\(--color-ember-orange\)/, selector);
  }
});
