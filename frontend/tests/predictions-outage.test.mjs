// Recommendations and game picks show the account's last real predictions in an outage, never invented ones.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h } from 'react';
import { client, storageFor } from './home-client-helpers.mjs';
import { loadFrontendModule } from './render-helpers.mjs';

const { default: Recommendations } = loadFrontendModule('src/pages/Recommendations.jsx');
const { default: GameRecommendations } = loadFrontendModule('src/pages/GameRecommendations.jsx');
const { clearAuth, getSavedAnswer, saveAnswer, setAuth } = loadFrontendModule('src/utils/lastAnswer.js', [], {},
  "export { clearAuth, setAuth } from './auth.js';\n");

const KEY = 'courtvision-last-answers';
const RETRY = '↻TRY AGAIN';
const STATS = ['PPG', 'APG', 'RPG', 'FANTASY'];
const session = { authToken: 'token', user: JSON.stringify({ id: 7 }) };
const top = name => ({ PLAYER_ID: 1, PLAYER_NAME: name, TEAM: 'LAL', POSITION: 'G', PPG_LAST: 20, PREDICTED_PPG: 22, PPG_IMPROVEMENT: 10 });
const picks = (name, date = '2026-12-28') => ({
  date, slate_date: date, slate_dates: ['2026-12-28', '2026-12-29'], stale: false,
  recommendations: { projected: { pts: [{ game_id: 'g', espn_id: 1, id: 1, name, team: 'LAL', opponent: 'BOS', predicted: { pts: 30 }, last10: { pts: 25 } }] } },
});

async function mount(t, Page, storage = session) {
  t.mock.method(console, 'error', () => {});
  const store = storageFor(t, storage);
  const ui = client(t);
  await ui.render(h(Page));
  const answerAll = async (reply) => {
    for (const request of ui.requests.filter(r => !r.answered)) { request.answered = true; await reply(request); }
  };
  return {
    ...ui, store, answerAll,
    text: () => ui.container.textContent,
    stale: () => 'data-open' in (ui.container.all(el => el.attrs.class === 'stale-notice')[0]?.attrs ?? {}),
  };
}

test('recommendations: an outage with nothing saved is an error with a retry, not made-up players', async t => {
  const ui = await mount(t, Recommendations);
  assert.equal(ui.requests.length, STATS.length);
  await ui.answerAll(request => request.reply({}, 500));
  assert.match(ui.text(), /Couldn't load recommendations/);
  assert.doesNotMatch(ui.text(), /Mbeng|Curry|Richmond|Spotlight/);

  await ui.click(ui.button(RETRY));
  assert.match(ui.text(), /Couldn't load recommendations/, 'the error stays up while it retries');
  await ui.answerAll(request => request.reply([top('Real Player')]));
  assert.match(ui.text(), /Real Player/);
  assert.doesNotMatch(ui.text(), /Couldn't load/);
  assert.ok(ui.store.getItem(KEY), 'saved for the next outage');
});

test('recommendations: an outage shows the last loaded players, marked with when they are from', async t => {
  const ui = await mount(t, Recommendations);
  await ui.answerAll(request => request.reply([top('Real Player')]));
  assert.equal(ui.stale(), false);
  await ui.render(h('div'));
  await ui.render(h(Recommendations));
  await ui.answerAll(request => request.fail(new TypeError('Failed to fetch')));
  assert.match(ui.text(), /Real Player/);
  assert.equal(ui.stale(), true);
  assert.match(ui.text(), /Couldn't load the latest predictions\. These are from \w+ \d+/);
});

test('recommendations: one failed list leaves the rest up, and an empty list just has no card', async t => {
  const ui = await mount(t, Recommendations);
  await ui.answerAll(request => (request.url.endsWith('/PPG') ? request.reply({}, 500)
    : request.reply(request.url.endsWith('/APG') ? [] : [top('Real Player')])));
  assert.equal(ui.container.all(el => el.tagName === 'ARTICLE' || /spotlight-card/.test(el.attrs.class ?? '')).length, 2);
  assert.match(ui.text(), /Some of the predictions couldn't be loaded/);
  assert.equal(ui.store.getItem(KEY), null, 'a partial answer is not saved');
});

test('game picks: an outage shows saved picks, or an error when there are none', async t => {
  const ui = await mount(t, GameRecommendations);
  // An HTML 503 from the host in front of the API, not the API's own "no picks yet".
  await ui.answerAll(request => request.fail(new SyntaxError('not JSON')));
  assert.match(ui.text(), /Couldn't load the game picks/);
  assert.doesNotMatch(ui.text(), /rebuilt every morning/);
  await ui.click(ui.button(RETRY));
  await ui.answerAll(request => request.reply(picks('Pick One')));
  assert.equal(ui.stale(), false);

  await ui.render(h('div'));
  await ui.render(h(GameRecommendations));
  await ui.answerAll(request => request.reply({ error: 'boom' }, 500));
  assert.equal(ui.stale(), true);
  assert.match(ui.text(), /Couldn't load the latest picks\. These are from/);
});

test("game picks: the API's own 503 still says there are none yet", async t => {
  const ui = await mount(t, GameRecommendations);
  await ui.answerAll(request => request.reply({ error: 'not available' }, 503));
  assert.match(ui.text(), /rebuilt every morning/);
});

test('game picks: a failed day keeps the picks on screen and names their day', async t => {
  const ui = await mount(t, GameRecommendations);
  await ui.answerAll(request => request.reply(picks('Pick One')));
  await ui.click(ui.byId('gr-day-tab-2026-12-29'));
  await ui.answerAll(request => request.reply({}, 500));
  assert.equal(ui.stale(), true);
  assert.match(ui.text(), /Couldn't load those picks\. These are for/);
});

test('saved answers belong to one account and its scoring, and go on logout', t => {
  const store = storageFor(t, session);
  saveAnswer('x', { a: 1 }, new Date('2026-12-27T10:00:00Z'));
  assert.deepEqual(getSavedAnswer('x'), { data: { a: 1 }, savedAt: '2026-12-27T10:00:00.000Z' });
  assert.equal(getSavedAnswer('y'), null);

  setAuth('token', { id: 7, fantasy_scoring: { weights: { pts: 2 } } });
  assert.equal(getSavedAnswer('x'), null, 'other scoring');
  setAuth('token2', { id: 8 });
  assert.equal(getSavedAnswer('x'), null, 'other account');

  clearAuth();
  assert.equal(store.getItem(KEY), null);
  saveAnswer('x', { a: 1 });
  assert.equal(store.getItem(KEY), null, 'nothing is saved signed out');
  store.setItem(KEY, '{broken');
  assert.equal(getSavedAnswer('x'), null);
});
