const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
assert.equal(scripts.length, 1);
const inline = scripts[0];
new vm.Script(inline);
new vm.Script(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'));

function createContext() {
  const listeners = new Map();
  const elements = new Map();
  const navButtons = [];
  const storage = new Map();
  const document = {
    title: '',
    activeElement: null,
    documentElement: { dataset: {} },
    body: { style: {} },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new FakeElement(id === 'audio' ? 'audio' : 'div', id));
      return elements.get(id);
    },
    createElement(tag) {
      return new FakeElement(tag);
    },
    querySelectorAll(selector) {
      return selector === '[data-route]' ? navButtons : [];
    }
  };

  class FakeElement {
    constructor(tag, id = '') {
      this.tagName = tag.toUpperCase();
      this.id = id;
      this.children = [];
      this.dataset = {};
      this.style = {};
      this.attributes = {};
      this.listeners = new Map();
      this.value = '';
      this.textContent = '';
      this.hidden = false;
      this.disabled = false;
      this.open = false;
      this.paused = true;
    }
    append(...nodes) {
      this.children.push(...nodes);
    }
    replaceChildren(...nodes) {
      this.children = [...nodes];
      this.textContent = '';
    }
    addEventListener(type, callback) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(callback);
    }
    dispatch(type, event = {}) {
      for (const callback of this.listeners.get(type) || []) callback({ preventDefault() {}, target: this, ...event });
    }
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    }
    removeAttribute(name) {
      delete this.attributes[name];
      if (name === 'src') delete this.src;
    }
    focus() {
      document.activeElement = this;
    }
    querySelector() {
      return this.tagName === 'DIALOG' ? new FakeElement('input') : null;
    }
    querySelectorAll(selector) {
      return selector === '[data-close-dialog]' ? [] : [];
    }
    showModal() {
      if (this.open) throw new Error('Dialog already open');
      this.open = true;
    }
    close() {
      this.open = false;
      this.dispatch('close');
    }
    reset() {
      this.value = '';
    }
    setCustomValidity(message) {
      this.validationMessage = message;
    }
    reportValidity() {}
    load() {
      this.loaded = true;
    }
    play() {
      this.paused = false;
      this.playCalled = true;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
  }

  for (const route of ['radio', 'calendar', 'reading', 'feed']) {
    const button = new FakeElement('button', `nav-${route}`);
    button.dataset.route = route;
    navButtons.push(button);
  }
  for (const route of ['calendar', 'reading', 'feed']) document.getElementById(`screen-${route}`).hidden = true;
  for (const id of ['mini-player', 'offline-banner', 'install-button', 'toast']) document.getElementById(id).hidden = true;

  const location = { hash: '', origin: 'https://example.test', pathname: '/', protocol: 'https:' };
  const history = {
    pushState(data, title, url) { location.hash = url; },
    replaceState(data, title, url) { location.hash = url; }
  };
  const window = {
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(callback);
    },
    scrollTo() {}
  };
  const navigator = {
    onLine: true,
    clipboard: { writeText: () => Promise.resolve() }
  };
  const localStorage = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); }
  };
  const context = vm.createContext({
    document,
    window,
    location,
    history,
    navigator,
    localStorage,
    URL,
    URLSearchParams,
    Intl,
    Date,
    Promise,
    Response,
    fetch: async () => { throw new Error('Network unavailable in VM'); },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    console
  });
  return { context, document, elements, navButtons, listeners, location, storage };
}

function fire(element, type, event = {}) {
  element.dispatch(type, event);
}

async function testApp() {
  const app = createContext();
  vm.runInContext(inline, app.context);
  const { document, elements, navButtons, listeners, location, storage } = app;
  const $ = id => elements.get(id) || document.getElementById(id);
  assert.equal($('station-list').children.length, 4);
  assert.equal($('screen-radio').hidden, false);

  fire(navButtons.find(button => button.dataset.route === 'calendar'), 'click');
  assert.equal($('screen-calendar').hidden, false);
  assert.ok($('calendar-list').children.length > 0);

  fire(navButtons.find(button => button.dataset.route === 'reading'), 'click');
  assert.match($('reference-title').textContent, /Бытие, глава 1/);
  fire($('bookmark-button'), 'click');
  assert.ok(JSON.parse(storage.get('svetlyi-ehir-state-v1')).bookmarks.length === 1);
  $('bible-search').value = 'Псалтирь';
  fire($('search-button'), 'click');
  assert.ok($('search-results').children.length > 0);
  fire($('chapter-next'), 'click');
  assert.match($('reference-title').textContent, /глава 2/);

  fire(navButtons.find(button => button.dataset.route === 'feed'), 'click');
  fire($('refresh-feed'), 'click');
  assert.equal($('settings-dialog').open, true);
  assert.match($('feed-status').children[0].textContent, /токен/);
  $('settings-dialog').close();
  assert.equal(document.activeElement, $('settings-button'));

  fire(navButtons.find(button => button.dataset.route === 'radio'), 'click');
  const firstStation = $('station-list').children[0];
  const actions = firstStation.children[1];
  fire(actions.children[0], 'click');
  assert.match($('audio').src, /radiovera/);
  assert.equal($('audio').playCalled, true);

  location.hash = '#/calendar';
  for (const callback of listeners.get('popstate') || []) callback();
  assert.equal($('screen-calendar').hidden, false);
}

function testPureFunctions() {
  const app = createContext();
  const exposed = inline.replace('      init();', '      globalThis.__test = { easterDate, calendarEntries, parseRoute, isValidBookmark };');
  assert.notEqual(exposed, inline);
  vm.runInContext(exposed, app.context);
  const { easterDate, calendarEntries, parseRoute, isValidBookmark } = app.context.__test;
  const dates = [2024, 2025, 2026].map(year => {
    const date = easterDate(year);
    return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  });
  assert.deepEqual(dates, ['2024-3-31', '2025-4-20', '2026-4-5']);
  const entries = calendarEntries(2024);
  assert.ok(entries.some(item => item.title === 'Светлое Христово Воскресение' && item.date.getMonth() === 2 && item.date.getDate() === 31));
  assert.ok(entries.some(item => item.title === 'День Святой Троицы' && item.date.getMonth() === 4 && item.date.getDate() === 19));
  app.location.hash = '#/reading?book=psalms&chapter=23';
  const route = parseRoute();
  assert.equal(route.name, 'reading');
  assert.equal(route.params.get('book'), 'psalms');
  assert.equal(route.params.get('chapter'), '23');
  assert.equal(isValidBookmark({ bookId: 'psalms', chapter: 23 }), true);
  assert.equal(isValidBookmark({ bookId: 'psalms', chapter: 151 }), false);
}

async function testOfflineWorker() {
  const listeners = new Map();
  const cached = new Response('<!doctype html><title>Светлый эфир</title>', { status: 200 });
  const context = vm.createContext({
    self: {
      location: { origin: 'https://example.test' },
      addEventListener(type, callback) { listeners.set(type, callback); },
      skipWaiting: () => Promise.resolve(),
      clients: { claim: () => Promise.resolve() }
    },
    caches: {
      match: async key => key === './index.html' || key === './' ? cached : undefined,
      open: async () => ({ addAll: async () => {}, put: async () => {} }),
      keys: async () => []
    },
    fetch: async () => { throw new Error('offline'); },
    URL,
    Response,
    Promise
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), context);
  let responsePromise;
  const event = {
    request: { method: 'GET', url: 'https://example.test/private/page', mode: 'navigate', destination: 'document' },
    respondWith(value) { responsePromise = value; },
    waitUntil() {}
  };
  listeners.get('fetch')(event);
  const response = await responsePromise;
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Светлый эфир/);
}

function testManifest() {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(item => item.sizes === `${size}x${size}` && item.purpose === 'any');
    assert.ok(icon);
    const data = fs.readFileSync(path.join(root, icon.src));
    assert.equal(data.readUInt32BE(16), size);
    assert.equal(data.readUInt32BE(20), size);
  }
  const worker = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  for (const file of ['index.html', 'manifest.json', 'icon-192.png', 'icon-512.png']) assert.ok(worker.includes(file));
}

async function main() {
  testManifest();
  testPureFunctions();
  await testApp();
  await testOfflineWorker();
  console.log('VM, manifest and offline smoke checks passed');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
