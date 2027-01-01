import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { readFrontend, readSource } from "./helpers.mjs";

function readPrivacy(filename = "Privacy.jsx") {
  assert.ok(existsSync(new URL(`../src/pages/${filename}`, import.meta.url)), `${filename} must exist`);
  return readSource(filename);
}

test("Privacy page is registered before the catch-all without replacing NotFound", () => {
  const app = readFrontend("src/App.jsx");
  assert.match(app, /import Privacy from "\.\/pages\/Privacy\.jsx"/);
  assert.match(app, /<Route path="\/privacy" element={<Privacy\s*\/>}\s*\/>/);
  assert.ok(app.indexOf('path="/privacy"') < app.indexOf('path="*"'));
  assert.match(app, /<Route path="\*" element={<NotFound\s*\/>}\s*\/>/);
});

test("Privacy page prominently disclaims legal review before its sections", () => {
  const page = readPrivacy();
  const disclaimer = page.match(/<aside className="privacy-disclaimer" role="note"[^>]*>([\s\S]*?)<\/aside>/)?.[1];
  assert.ok(disclaimer, "A visible disclaimer callout is required");
  assert.match(disclaimer, /We wrote this page ourselves/);
  assert.match(disclaimer, /not been reviewed by a lawyer/i);
  assert.match(disclaimer, /honest description of how the site works/);
  assert.match(disclaimer, /not legal advice/i);
  assert.ok(page.indexOf('className="privacy-disclaimer"') < page.indexOf('className="privacy-sections"'));
});

test("Privacy page explains cookies, data use, choices and future updates", () => {
  const page = readPrivacy();
  assert.match(page, /doesn't set any cookies of its own/);
  assert.match(page, /there are no ads/);
  assert.match(page, /We don't sell your data or use it for advertising/);
  assert.match(page, /log out at any time, or clear this site's data/);
  // Contact page is temporarily hidden, so Privacy must not link to it.
  assert.doesNotMatch(page, /to="\/contact"/);
  assert.match(page, /update this page and the date at the top/);
  assert.equal((page.match(/<section className="privacy-card" aria-labelledby=/g) || []).length, 8);
});

test("Privacy page discloses Google Analytics to match the tracking code in main.jsx", () => {
  const page = readPrivacy();
  const main = readFrontend("src/main.jsx");
  // If GA is ever removed from main.jsx, this disclosure should be removed too (and vice versa).
  assert.match(main, /ReactGA\.initialize\(/);
  assert.doesNotMatch(page, /no analytics|no trackers|No cookies, no tracking/);
  assert.match(page, /<strong>Google Analytics<\/strong>/);
  assert.match(page, /sets its own cookies/);
  assert.match(page, /doesn't get your name, email or anything\s+from your account/);
  assert.match(page, /href="https:\/\/policies\.google\.com\/privacy"/);
  assert.match(page, /href="https:\/\/tools\.google\.com\/dlpage\/gaoptout"/);
});

test("Privacy page describes self-serve account deletion that matches the Profile page and API", () => {
  const page = readPrivacy();
  const choices = page.match(/aria-labelledby="privacy-choices-title"[\s\S]*?<\/section>/)?.[0];
  assert.ok(choices);
  // There is no contact channel, so the page must not tell users to ask us.
  assert.doesNotMatch(page, /ask us to delete/);
  assert.match(choices, /delete your account yourself from your <Link to="\/profile">Profile page<\/Link>/);
  assert.match(choices, /confirm with your password/);
  assert.match(choices, /name, email, password, sign-up date, saved players, fantasy scoring setting and logins/);
  assert.match(choices, /can't be undone/);
  assert.match(readSource("Profile.jsx"), /API_ENDPOINTS\.deleteAccount/);
  assert.match(readFrontend("src/config/api.js"), /deleteAccount: buildApiUrl\('auth\/account'\)/);
});

test("Privacy page describes everything saved in the browser and what logging out removes", () => {
  const page = readPrivacy().replace(/\s+/g, " ");
  // Each key the code saves, and the words that tell a visitor about it.
  for (const [file, key, words] of [
    ["auth.js", "authToken", "<strong>Your login</strong>"],
    ["auth.js", "user", "<strong>Your account details:</strong> your account number, name, email and fantasy scoring setting"],
    ["auth.js", "courtvision-last-answers", "<strong>Your last recommendations and game picks</strong>"],
    ["theme.js", "courtvision-theme", "<strong>Light or dark mode</strong>"],
    ["homeModules.js", "courtvision-home", "<strong>The days you opened certain home page sections</strong>"],
    ["favorites.js", "nba_favorites", "<strong>An old favourites list</strong>"],
    ["favorites.js", "nba_favorites_declined", "we remember which account said so"],
  ]) {
    assert.match(readFrontend(`src/utils/${file}`), new RegExp(`['"]${key}['"]`), key);
    assert.ok(page.includes(words), key);
  }
  assert.match(page, /stops working after 24 hours/);
  assert.match(page, /Logging out removes your login, your account details, and your last recommendations and game picks/);
  assert.match(page, /clear this site's data in your browser settings/);
});

test("Privacy page is written for regular visitors, without technical names", () => {
  assert.doesNotMatch(readPrivacy(), /<code>|localStorage|\btokens?\b|\bhash|\bAPI\b|database|server/i);
});

test("Privacy page says where the home page order and visit dates are kept, and when they go", () => {
  const page = readPrivacy().replace(/\s+/g, " ");
  const database = page.match(/aria-labelledby="privacy-account-title".*?<\/section>/)[0];
  assert.match(database, /order of your home page sections, only if you drag them into place under Customize on the home page while signed in/);
  assert.match(database, /Switching personal order back on, or Reset, removes it/);
  assert.match(page, /your account number.*?plus the order of your home page if you've set one/);
  assert.match(page, /If you arrange the sections while logged out, that order is saved here too/);
  assert.match(page, /Each account used in this browser has its own list, and so do visits while logged out/);
  assert.match(page, /These dates are never sent to us or to Google/);
  assert.match(page, /The home page dates stay.*?removed after two weeks/);
  assert.match(page, /logins, plus your home page order if you set one/);
});

test("Privacy page describes account storage and third-party data handling", () => {
  const page = readPrivacy();
  assert.match(page, /what we keep on our side, and nothing more/);
  assert.match(page, /first name, last name and email/);
  assert.match(page, /scrambled so that we can't read it\. We never store the password itself/);
  assert.match(page, /When you created your account/);
  assert.match(page, /players you save \(their name, player number, team, position and when you saved them\) and your fantasy scoring setting/);
  assert.match(page, /scrambled copy of your login/);
  assert.match(page, /deleted\s+when you log out, and stops working after 24 hours/);
  assert.doesNotMatch(page, /only in the server's memory/);
  for (const provider of ["Vercel", "Render", "Resend", "GitHub"]) {
    assert.ok(page.includes(provider), `${provider} must be disclosed`);
  }
  assert.match(page, /they may keep a record of each visit, such as your\s+internet address \(IP address\) and the time/);
  // The browser loads these images itself, so the hosts see the visitor (IMAGE_HOSTS in csp.js).
  assert.match(readFrontend("src/config/csp.js"), /IMAGE_HOSTS = \['https:\/\/\*\.espncdn\.com', 'https:\/\/cdn\.nba\.com'\]/);
  assert.match(page, /photos and team logos load\s+straight from NBA\.com and ESPN/);
  assert.match(page, /their own privacy policies apply/);
});

test("Privacy page uses the Contact theme with readable prose and narrow-screen wrapping", () => {
  const page = readPrivacy();
  const css = readPrivacy("Privacy.css");
  assert.match(page, /import "\.\/Privacy\.css"/);
  // PageHero renders the cv-section-badge eyebrow, the h1 with its ember accent, and the lead.
  assert.match(page, /<PageHero\s+eyebrow="PRIVACY & COOKIES"\s+title="Privacy &"\s+accent="Cookies"/);
  assert.match(page, /lead="The short version: no ads, one tool that shows us/);
  assert.match(page, /Last updated: December 28, 2026/);
  assert.match(page, /privacy-ambient-one/);
  assert.match(page, /privacy-ambient-two/);
  assert.match(page, /<footer className="privacy-footer"[^>]*>/);
  assert.match(css, /--color-ember-orange/);
  assert.match(css, /line-height: 1\.7/);
  assert.match(css, /max-width: 760px/);
  assert.match(css, /width: min\(calc\(100% - 2rem\), 1160px\);/);
  assert.match(css, /overflow: hidden/);
  assert.match(css, /overflow-wrap: anywhere/);
  assert.match(css, /backdrop-filter: blur\(20px\)/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /@media \(max-width: 480px\)/);
  assert.doesNotMatch(css, /\.contact-/);
});

test("Privacy is in the site nav (Contact temporarily hidden) and linked from the Contact footer", () => {
  const siteNav = readFrontend("src/utils/siteNav.js");
  assert.match(siteNav, /^\s*\{ to: '\/privacy', label: 'Privacy' \}/m);
  assert.doesNotMatch(siteNav, /^\s*\{ to: '\/contact'/m);
  const footer = readSource("Contact.jsx").match(/<footer className="contact-footer"[^>]*>([\s\S]*?)<\/footer>/)?.[1];
  assert.ok(footer);
  assert.match(footer, /<Link to="\/privacy">Privacy &amp; Cookies<\/Link>/);
});
