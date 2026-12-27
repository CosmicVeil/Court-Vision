import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h } from 'react';
import { client, router, storageFor } from './home-client-helpers.mjs';
import { getAuthToken, setAuth } from '../src/utils/auth.js';
import { readFrontend } from './helpers.mjs';
import { loadFrontendModule } from './render-helpers.mjs';

const ForgotPassword = loadFrontendModule('src/pages/ForgotPassword.jsx').default;
const Login = loadFrontendModule('src/pages/Login.jsx').default;

const OpenLink = () => {
  const navigate = router.useNavigate();
  return h('button', { id: 'open-link', onClick: () => navigate(globalThis.window.location.hash) });
};

async function open(t, Page, url) {
  storageFor(t);
  const ui = client(t);
  const { pathname, hash } = new URL(url, 'https://courtvision.works');
  const replaced = [];
  Object.assign(globalThis.window, {
    location: { pathname, search: '', hash },
    history: { state: null, replaceState: (_state, _title, to) => { replaced.push(to); globalThis.window.location.hash = ''; } },
  });
  globalThis.document.getElementById = id => ui.byId(id);
  await ui.render(h(router.Routes, null,
    h(router.Route, { path: '/login', element: h(Login) }),
    h(router.Route, { path: '*', element: h('div', null, h(Page), h(OpenLink)) })), pathname);
  const submit = () => ui.dispatch(ui.container.all(el => el.tagName === 'FORM')[0], 'submit');
  // Opening another link in the same tab: only the hash changes, and the router hears about it.
  const openLink = async next => {
    globalThis.window.location.hash = `#token=${next}`;
    await ui.click(ui.container.all(el => el.attrs.id === 'open-link')[0]);
  };
  return { ...ui, replaced, submit, openLink };
}
// A fresh module each time: the token is kept in module memory.
const openReset = (t, url) => open(t, loadFrontendModule('src/pages/ResetPassword.jsx').default, url);

test('Login links to the forgot password page', async t => {
  const ui = await open(t, Login, '/login');
  assert.ok(ui.container.all(el => el.attrs.href === '/forgot-password').length);
});

test('asking for a link sends the email and never says whether the account exists', async t => {
  const ui = await open(t, ForgotPassword, '/forgot-password');
  await ui.type(ui.byId('email'), 'a@example.test');
  await ui.submit();
  assert.equal(ui.requests[0].url, '/api/auth/forgot-password');
  assert.deepEqual(JSON.parse(ui.requests[0].body), { email: 'a@example.test' });
  await ui.requests[0].reply({ success: true });
  assert.match(ui.role('status')[0].textContent, /^If a@example\.test has an account/);
});

test('a failed request shows the reason and no confirmation', async t => {
  const ui = await open(t, ForgotPassword, '/forgot-password');
  await ui.type(ui.byId('email'), 'a@example.test');
  await ui.submit();
  await ui.requests[0].reply({ success: false, message: 'Not available' }, 503);
  assert.equal(ui.role('alert')[0].textContent, 'Not available');
  assert.equal(ui.role('status').length, 0);
});

test('the link token leaves the address bar, sets the password and hands over to Login', async t => {
  const ui = await openReset(t, '/reset-password#token=abc-123');
  assert.deepEqual(ui.replaced, ['/reset-password']);
  await ui.type(ui.byId('password'), 'new-password');
  await ui.type(ui.byId('confirmPassword'), 'new-password');
  await ui.submit();
  assert.deepEqual(JSON.parse(ui.requests[0].body), { token: 'abc-123', password: 'new-password' });
  await ui.requests[0].reply({ success: true });
  assert.match(ui.role('status')[0].textContent, /Password changed/);
});

for (const [status, kept] of [[401, null], [200, 'mine'], [503, 'mine']]) {
  test(`after a reset, a session the server answers with ${status} is ${kept ? 'kept' : 'dropped'}`, async t => {
    const ui = await openReset(t, '/reset-password#token=abc');
    setAuth('mine', { id: 1 });
    for (const id of ['password', 'confirmPassword']) await ui.type(ui.byId(id), 'new-password');
    await ui.submit();
    await ui.requests[0].reply({ success: true });
    assert.equal(ui.requests[1].url, '/api/auth/verify');
    await ui.requests[1].reply({ authenticated: status === 200, user: { id: 1 } }, status);
    assert.equal(getAuthToken(), kept);
  });
}

test('another link in the same tab starts an empty form that a late answer to the first leaves alone', async t => {
  const ui = await openReset(t, '/reset-password#token=first');
  for (const id of ['password', 'confirmPassword']) await ui.type(ui.byId(id), 'first-password');
  await ui.submit();
  const oldInput = ui.byId('password');
  await ui.openLink('second');
  assert.ok(ui.byId('password') !== oldInput, 'a new form, not the old one with its fields filled in');
  await ui.requests[0].reply({ success: true });
  assert.ok(ui.byId('password'), 'still on the reset page');
  for (const id of ['password', 'confirmPassword']) await ui.type(ui.byId(id), 'second-password');
  await ui.submit();
  assert.deepEqual(JSON.parse(ui.requests.at(-1).body), { token: 'second', password: 'second-password' });
});

test('short and mismatched passwords are caught before sending', async t => {
  const ui = await openReset(t, '/reset-password#token=abc');
  await ui.type(ui.byId('password'), '  123  ');
  await ui.submit();
  assert.match(ui.byId('password-error').textContent, /at least 6/);
  assert.match(ui.byId('confirmPassword-error').textContent, /do not match/);
  assert.ok(globalThis.document.activeElement === ui.byId('password'));
  assert.equal(ui.requests.length, 0);
});

test('an expired link says so', async t => {
  const ui = await openReset(t, '/reset-password#token=old');
  for (const id of ['password', 'confirmPassword']) await ui.type(ui.byId(id), 'new-password');
  await ui.submit();
  await ui.requests[0].reply({ success: false, message: 'This reset link has expired or was already used' }, 400);
  assert.match(ui.role('alert')[0].textContent, /expired/);
});

test('without a token there is no form, only a way to get a link', async t => {
  const ui = await openReset(t, '/reset-password');
  assert.equal(ui.byId('password'), undefined);
  assert.ok(ui.container.all(el => el.attrs.href === '/forgot-password').length);
});

test('the token is taken before Google Analytics starts', () => {
  // Imports run before main.jsx's own code, so importing App (and through it this module) is enough.
  assert.match(readFrontend('src/App.jsx'), /^import ResetPassword from/m);
  assert.match(readFrontend('src/pages/ResetPassword.jsx'), /from "\.\.\/utils\/resetToken"/);
  assert.match(readFrontend('src/utils/resetToken.js'), /^takeResetToken\(\);$/m);
  assert.match(readFrontend('src/main.jsx'), /^ReactGA\.initialize/m);
});
