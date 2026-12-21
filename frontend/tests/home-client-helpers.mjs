// Let the installed React DOM run real hooks, refs, keyed updates and router
// navigation in Node. Only model the DOM operations these tests exercise.
// No layout, resource loading, animations or intersection notifications.
import { createRequire } from 'node:module';
import { act, createElement as h } from 'react';

const require = createRequire(import.meta.url);
export const router = require('react-router-dom');

class NodeStub {
  children = [];
  attrs = {};
  listeners = {};
  style = { setProperty() {} };
  constructor(doc, tag, namespace = 'http://www.w3.org/1999/xhtml') {
    this.ownerDocument = doc;
    this.tagName = this.nodeName = tag.toUpperCase();
    this.nodeType = tag === '#text' ? 3 : 1;
    this.namespaceURI = namespace;
  }
  get firstChild() { return this.children[0] ?? null; }
  get textContent() { return this.nodeValue ?? this.children.map(child => child.textContent).join(''); }
  set textContent(text) {
    this.children = [];
    if (text) this.appendChild(this.ownerDocument.createTextNode(text));
  }
  appendChild(child) { this.insertBefore(child, null); }
  insertBefore(child, before) {
    child.remove();
    child.parentNode = this;
    this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child);
  }
  removeChild(child) {
    this.children.splice(this.children.indexOf(child), 1);
    child.parentNode = null;
    // Like a browser, a focused node that leaves the document (even to be re-inserted) loses focus.
    const doc = this.ownerDocument;
    if (doc.activeElement && (doc.activeElement === child || child.all(el => el === doc.activeElement).length)) {
      doc.activeElement = doc.body;
    }
  }
  remove() { this.parentNode?.removeChild(this); }
  setAttribute(key, value) { this.attrs[key] = String(value); }
  getAttribute(key) { return this.attrs[key] ?? null; }
  removeAttribute(key) { delete this.attrs[key]; }
  getBoundingClientRect() { return { top: 240 }; }
  addEventListener(type, handler) { (this.listeners[type] ??= []).push(handler); }
  focus() { this.ownerDocument.activeElement = this; }
  all(predicate) {
    return this.children.flatMap(child => [...(predicate(child) ? [child] : []), ...child.all(predicate)]);
  }
}

export function storageFor(t, initial = {}) {
  const data = new Map(Object.entries(initial));
  const store = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key),
  };
  replaceGlobal(t, 'localStorage', store);
  return store;
}

function replaceGlobal(t, key, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else delete globalThis[key];
  });
}

// Each response is released explicitly. Even an aborted request can complete,
// to exercise stale-response guards independently of the transport.
export function client(t) {
  let root;
  // node:test runs after hooks in registration order. Unmount before restoring document.
  t.after(async () => { await act(async () => { root?.unmount(); }); });
  const requests = [];
  t.mock.method(globalThis, 'fetch', (url, options = {}) => new Promise((resolve, reject) => {
    requests.push({
      url, ...options,
      reply: (data, status = 200) => act(async () => {
        resolve({ ok: status >= 200 && status < 300, status, json: async () => data });
      }),
      fail: error => act(async () => { reject(error); }),
    });
  }));
  const doc = Object.assign(new EventTarget(), {
    nodeType: 9, oninput: null,
    createElement: tag => new NodeStub(doc, tag),
    createElementNS: (ns, tag) => new NodeStub(doc, tag, ns),
    createTextNode: nodeValue => Object.assign(new NodeStub(doc, '#text'), { nodeValue }),
    querySelectorAll: () => [],
  });
  doc.documentElement = doc.createElement('html');
  doc.head = doc.createElement('head');
  doc.head.querySelector = () => null;
  doc.body = doc.createElement('body');
  const scrolls = [];
  const view = doc.defaultView = Object.assign(new EventTarget(), {
    document: doc, HTMLIFrameElement: class {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    matchMedia: () => Object.assign(new EventTarget(), { matches: true }),
    scrollTo: options => scrolls.push(options),
  });
  Object.defineProperty(view, 'localStorage', { get: () => globalThis.localStorage });
  replaceGlobal(t, 'document', doc);
  replaceGlobal(t, 'window', view);
  replaceGlobal(t, 'IS_REACT_ACT_ENVIRONMENT', true);
  replaceGlobal(t, 'requestAnimationFrame', () => 1);
  replaceGlobal(t, 'cancelAnimationFrame', () => {});
  replaceGlobal(t, 'IntersectionObserver', class { observe() {} disconnect() {} });

  // React checks for input-event support at import time.
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  root = require('react-dom/client').createRoot(container);
  const render = (element, path = '/') => act(async () => {
    root.render(h(router.MemoryRouter, { initialEntries: [path] }, element));
  });
  const dispatch = (target, type, details = {}) => act(async () => {
    if (!target) throw new Error('Missing target for ' + type);
    const event = { target, type, button: 0, preventDefault() { this.defaultPrevented = true; }, ...details };
    for (const listener of container.listeners[type]) listener(event);
  });
  return {
    requests, container, render, scrolls, dispatch,
    click: target => dispatch(target, 'click'),
    type: (target, value) => { target.value = value; return dispatch(target, 'input'); },
    role: role => container.all(el => el.attrs.role === role),
    button: text => container.all(el => el.tagName === 'BUTTON' && el.textContent === text)[0],
    byId: id => container.all(el => el.attrs.id === id)[0],
  };
}

// Answers every waiting request for the account's saved players.
export async function replySaved(ui, players, status = 200) {
  const waiting = ui.requests.filter(request => request.url === '/api/players/saved' && !request.method && !request.answered);
  for (const request of waiting) {
    request.answered = true;
    await request.reply({ saved_players: players }, status);
  }
  return waiting.length;
}
