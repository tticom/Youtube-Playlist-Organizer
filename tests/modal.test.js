// tests/modal.test.js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadGlobal } from './helpers/load-global.js';

const load = () => loadGlobal('content/modal.js', 'WLModal', { document: undefined });

describe('WLModal.showError', () => {
  it('reloads a stale tab when an extension action loses its context', () => {
    let reloads = 0;
    const modal = loadGlobal('content/modal.js', 'WLModal', {
      document: undefined,
      location: { reload() { reloads++; } },
    });
    modal.showError('Extension context invalidated.');
    assert.equal(reloads, 1);
  });
});

function video(overrides = {}) {
  return {
    id: 'v', title: 'T', duration: 600, percentWatched: 0,
    cluster: 'Music', unavailable: false, ...overrides,
  };
}

/**
 * Minimal element/document fake, just enough for showModes(). open() builds the
 * modal shell with innerHTML, which is not worth faking, so these tests stub
 * _body()/_footer() directly and call showModes() on its own.
 */
function fakeUi() {
  const make = (tag) => ({
    tagName: tag, className: '', type: '', innerHTML: '', textContent: '',
    children: [], _attrs: {},
    _listeners: {},
    setAttribute(k, v) { this._attrs[k] = v; },
    getAttribute(k) { return k in this._attrs ? this._attrs[k] : null; },
    addEventListener(ev, fn) { this._listeners[ev] = fn; },
    append(...nodes) { this.children.push(...nodes); },
    appendChild(node) { this.children.push(node); },
    focus() { this._focusCalls = (this._focusCalls || 0) + 1; },
  });
  return { make, document: { createElement: make } };
}

function showModesWith({ canUndo = false, hasHeadings = false, handlers = {} }) {
  const { make, document } = fakeUi();
  const modal = loadGlobal('content/modal.js', 'WLModal', { document });
  const body = make('div');
  const footer = make('div');
  modal._body = () => body;
  modal._footer = () => footer;
  modal._handlers = handlers;
  modal._canUndo = canUndo;
  modal._hasHeadings = hasHeadings;
  modal.showModes();
  return { body, footer, labels: footer.children.map(el => el.textContent) };
}

describe('WLModal.showModes', () => {
  it('offers only Close when there is nothing to undo', () => {
    const { labels } = showModesWith({ canUndo: false });
    assert.deepEqual([...labels], ['Close']);
  });

  it('does not offer Undo last sort', () => {
    const { labels } = showModesWith({ canUndo: true });
    assert.deepEqual([...labels], ['Close']);
  });

  it('never offers Hide group headings: the chip beside Organize owns visibility', () => {
    const { labels } = showModesWith({ canUndo: true });
    assert.ok(!labels.includes('Hide group headings'));
  });

  it('offers Clear headings when the playlist has stored headings', () => {
    const { labels } = showModesWith({ canUndo: true, hasHeadings: true });
    assert.deepEqual([...labels], ['Clear headings', 'Close']);
    assert.deepEqual([...showModesWith({ hasHeadings: true }).labels], ['Clear headings', 'Close']);
  });

  it('wires Clear headings to onClearHeadings', () => {
    let called = false;
    const { footer } = showModesWith({ hasHeadings: true, handlers: { onClearHeadings: () => { called = true; } } });
    footer.children.find(el => el.textContent === 'Clear headings')._listeners.click();
    assert.equal(called, true);
  });

  it('offers the AI and simple sorts as rows with their captions', () => {
    const { body } = showModesWith({});
    const rows = body.children[0].children;
    assert.equal(body.children[0].className, 'wl-mode-choice');
    assert.deepEqual(rows.map(r => r.className), Array(9).fill('wl-mode-btn'));
    assert.deepEqual(
      rows.map(r => [r.children[0], r.children[1].tagName, r.children[1].textContent]),
      [
        ['Analyze and sort (AI)', 'small', 'Groups and orders videos using your Sort prompt, then applies the result.'],
        ['Sort by learning order (AI)', 'small', 'Combines courses on a subject, taking first lessons first. Up to 150 videos; uses your AI model.'],
        ['Sort by duration', 'small', 'Shortest first. Applies at once, no API key needed.'],
        ['Sort by title', 'small', 'A to Z. Applies at once, no API key needed.'],
        ['Sort by channel', 'small', 'Channel name A to Z, then title. Applies at once, no API key needed.'],
        ['Sort by upload age: newest first', 'small', 'Uses each video’s upload date and applies at once. No API key needed.'],
        ['Sort by upload age: oldest first', 'small', 'Uses each video’s upload date and applies at once. No API key needed.'],
        ['Remove duplicates', 'small', 'Keep the first occurrence of each video and remove later copies.'],
        ['Copy to my private playlist', 'small', 'Copy this playlist into a private playlist you own, then organize your copy.'],
      ],
    );
    assert.equal(rows[0]._focusCalls, 1, 'the AI row takes focus');
  });

  it('each mode row hands its mode to onSort', () => {
    const modes = [];
    const { body } = showModesWith({ handlers: { onSort: (mode) => modes.push(mode) } });
    for (const row of body.children[0].children.slice(0, 7)) row._listeners.click();
    assert.deepEqual(modes, ['ai', 'learning', 'duration', 'title', 'channel', 'upload-newest', 'upload-oldest']);
  });

  it('opens duplicate preview from its own row', () => {
    let called = false;
    const { body } = showModesWith({ handlers: { onFindDuplicates: () => { called = true; } } });
    body.children[0].children[7]._listeners.click();
    assert.equal(called, true);
  });

  it('opens the copy flow from its own row', () => {
    let called = false;
    const { body } = showModesWith({ handlers: { onCopyPlaylist: () => { called = true; } } });
    body.children[0].children[8]._listeners.click();
    assert.equal(called, true);
  });

  it('does not throw when showModes runs with no handlers registered', () => {
    // Every handler call site uses ?., and the buttons are reachable before
    // open() has wired anything in the tests above.
    const { body } = showModesWith({ canUndo: true });
    assert.doesNotThrow(() => {
      body.children[0].children[0]._listeners.click();
    });
  });
});

describe('WLModal.showDuplicates', () => {
  it('shows the removal count and asks for an explicit second click', () => {
    const { make, document } = fakeUi();
    const modal = loadGlobal('content/modal.js', 'WLModal', { document });
    const body = make('div');
    const footer = make('div');
    modal._body = () => body;
    modal._footer = () => footer;
    let removals = 0;
    modal._handlers = { onRemoveDuplicates: () => { removals++; } };

    modal.showDuplicates([
      { id: 'a', title: 'First title' },
      { id: 'a', title: 'First title' },
    ]);

    assert.match(body.children[0].textContent, /2 later copies/);
    assert.deepEqual(footer.children.map(button => button.textContent), ['Remove 2 duplicates', 'Back']);
    assert.equal(removals, 0);
    footer.children[0]._listeners.click();
    assert.equal(removals, 1);
  });
});

describe('WLModal copy flow', () => {
  it('copies to the entered destination from one button', () => {
    const { make, document } = fakeUi();
    const modal = loadGlobal('content/modal.js', 'WLModal', { document });
    const body = make('div');
    const footer = make('div');
    modal._body = () => body;
    modal._footer = () => footer;
    let input;
    modal._handlers = { onCopy: (value) => { input = value; } };
    modal.showCopyTargetForm();
    body.children[0].children[0].value = 'PL1234567890';
    footer.children[0]._listeners.click();
    assert.equal(input, 'PL1234567890');
  });

});

/** Depth-first walk of a fake subtree. */
const walk = (node, out = []) => {
  for (const child of node.children ?? []) { out.push(child); walk(child, out); }
  return out;
};

/**
 * Minimal document stub covering only what mountTrigger/removeTrigger/close
 * touch. The rest of WLModal's DOM-rendering methods need far more of the
 * DOM API (innerHTML parsing, event delegation) than is worth faking without
 * a real jsdom dependency, so those remain manually verified.
 *
 * `isConnected` mirrors the real DOM property: an element is connected iff
 * it is present in this document's `elements` list (i.e. was appended and
 * not since removed). This is enough fidelity to test close()'s fallback
 * logic honestly without pulling in a DOM library.
 */
function fakeDocument() {
  const elements = [];
  const makeElement = (tag) => {
    const el = {
      tagName: tag,
      id: '',
      className: '',
      children: [],
      _listeners: {},
      _focused: false,
      classList: {
        add(name) { if (!this.contains(name)) el.className = (el.className + ' ' + name).trim(); },
        contains(name) { return el.className.split(/\s+/).includes(name); },
      },
      setAttribute() {},
      addEventListener(type, fn) { this._listeners[type] = fn; },
      focus() { this._focused = true; },
      remove() {
        const i = elements.indexOf(el);
        if (i !== -1) elements.splice(i, 1);
      },
    };
    Object.defineProperty(el, 'isConnected', { get: () => elements.includes(el) });
    return el;
  };

  return {
    _elements: elements, // exposed for test introspection only; not part of the real DOM API
    body: { appendChild(el) { elements.push(el); } },
    createElement(tag) { return makeElement(tag); },
    _host: null, // set by a test to simulate YouTube's chip row being present
    querySelector(selector) {
      if (selector === '#wl-trigger') return elements.find(el => el.id === 'wl-trigger') ?? null;
      if (this._host && selector === this._host._selector) return this._host;
      return null;
    },
  };
}

function fakeHost(selector) {
  const host = {
    _selector: selector,
    children: [{ id: 'yt-sort-chip' }],
    appendChild(el) { this.children.push(el); },
    insertBefore(el, ref) {
      const i = ref ? this.children.indexOf(ref) : -1;
      this.children.splice(i === -1 ? this.children.length : i, 0, el);
    },
    get firstChild() { return this.children[0] ?? null; },
  };
  return host;
}

describe('WLModal.mountTrigger', () => {
  it('is idempotent: two calls append exactly one #wl-trigger button', () => {
    const document = fakeDocument();
    const modal = loadGlobal('content/modal.js', 'WLModal', { document });

    modal.mountTrigger({ onOpen: () => {} });
    modal.mountTrigger({ onOpen: () => {} });

    const triggers = document._elements.filter(el => el.id === 'wl-trigger');
    assert.equal(triggers.length, 1);
  });

  it('wires the click handler to call onOpen', () => {
    const document = fakeDocument();
    const modal = loadGlobal('content/modal.js', 'WLModal', { document });

    let opened = false;
    modal.mountTrigger({ onOpen: () => { opened = true; } });
    document._elements[0]._listeners.click();

    assert.equal(opened, true);
  });
});

describe('WLModal.mountTrigger placement', () => {
  it('mounts inline in the first matching chip-row host', () => {
    const document = fakeDocument();
    const selector = 'ytd-playlist-video-list-renderer ytd-feed-filter-chip-bar-renderer #chips-wrapper';
    document._host = fakeHost(selector);
    const modal = loadGlobal('content/modal.js', 'WLModal', {
      document, SELECTORS: { TRIGGER_HOSTS: ['nope', selector] },
    });
    modal.mountTrigger({ onOpen: () => {} });
    assert.equal(document._host.children.length, 2);
    assert.equal(document._host.children[0].id, 'yt-sort-chip', 'YouTube\'s chips keep their child indices');
    assert.match(document._host.children[1].className, /wl-trigger-inline/);
    assert.equal(document._elements.length, 0, 'not appended to body');
  });

  it('moves a floating trigger into the chip row once the row appears', () => {
    const document = fakeDocument();
    const selector = 'chip-bar-view-model .ytChipBarViewModelChipBarScrollContainer';
    const modal = loadGlobal('content/modal.js', 'WLModal', {
      document, SELECTORS: { TRIGGER_HOSTS: [selector] },
    });
    assert.equal(modal.mountTrigger({ onOpen: () => {} }), true);
    assert.equal(document._elements.length, 1, 'floating first');
    document._host = fakeHost(selector);
    assert.equal(modal.mountTrigger({ onOpen: () => {} }), false, 'no second button');
    assert.equal(document._host.children.length, 2, 'moved into the row');
    assert.match(document._host.children[1].className, /wl-trigger-inline/);
  });

  it('mounts in the parent of a { parentOf } match', () => {
    const document = fakeDocument();
    const host = fakeHost(null);
    document._host = { _selector: 'chip-bar-view-model chip-view-model', parentElement: host };
    const modal = loadGlobal('content/modal.js', 'WLModal', {
      document, SELECTORS: { TRIGGER_HOSTS: [{ parentOf: 'chip-bar-view-model chip-view-model' }] },
    });
    modal.mountTrigger({ onOpen: () => {} });
    assert.equal(host.children.length, 2);
    assert.equal(host.children[1].id, 'wl-trigger');
    assert.equal(document._elements.length, 0);
  });

  it('falls back to a floating button on body when no host matches', () => {
    const document = fakeDocument();
    const modal = loadGlobal('content/modal.js', 'WLModal', {
      document, SELECTORS: { TRIGGER_HOSTS: ['nope'] },
    });
    modal.mountTrigger({ onOpen: () => {} });
    assert.equal(document._elements.length, 1);
    assert.doesNotMatch(document._elements[0].className, /wl-trigger-inline/);
  });

  it('skips hosts inside hidden cached SPA pages and picks the visible one', () => {
    const document = fakeDocument();
    const selector = 'chip-bar-view-model .ytChipBarViewModelChipBarScrollContainer';
    const hiddenHost = { ...fakeHost(selector), closest: () => ({}), getClientRects: () => [] };
    const visibleHost = { ...fakeHost(selector), closest: () => null, getClientRects: () => [{}] };
    document.querySelectorAll = (sel) => (sel === selector ? [hiddenHost, visibleHost] : []);
    const modal = loadGlobal('content/modal.js', 'WLModal', {
      document, SELECTORS: { TRIGGER_HOSTS: [selector] },
    });

    modal.mountTrigger({ onOpen: () => {} });

    assert.equal(hiddenHost.children.length, 1, 'hidden cached chip bar must stay untouched');
    assert.equal(visibleHost.children.length, 2, 'visible chip bar receives Organize');
    assert.equal(visibleHost.children[1].id, 'wl-trigger');
  });

  it('recovers an inline trigger trapped inside a hidden container', () => {
    const document = fakeDocument();
    const selector = 'chip-bar-view-model .ytChipBarViewModelChipBarScrollContainer';
    const hiddenHost = { ...fakeHost(selector), closest: () => ({}), getClientRects: () => [] };
    const visibleHost = { ...fakeHost(selector), closest: () => null, getClientRects: () => [{}] };
    let trappedVisible = false;
    const trapped = {
      id: 'wl-trigger',
      className: 'wl-trigger wl-trigger-inline',
      classList: {
        add(name) { if (!this.contains(name)) trapped.className += ` ${name}`; },
        contains(name) { return trapped.className.split(/\s+/).includes(name); },
      },
      getClientRects: () => (trappedVisible ? [{}] : []),
    };
    const origQuery = document.querySelector.bind(document);
    document.querySelector = (sel) => (sel === '#wl-trigger' ? trapped : origQuery(sel));
    document.querySelectorAll = (sel) => (sel === selector ? [hiddenHost, visibleHost] : []);
    const modal = loadGlobal('content/modal.js', 'WLModal', {
      document, SELECTORS: { TRIGGER_HOSTS: [selector] },
    });

    modal.mountTrigger({ onOpen: () => {} });

    assert.equal(visibleHost.children[1], trapped);
  });
});

describe('WLModal.removeTrigger', () => {
  it('removes a mounted trigger', () => {
    const document = fakeDocument();
    const modal = loadGlobal('content/modal.js', 'WLModal', { document });

    modal.mountTrigger({ onOpen: () => {} });
    assert.ok(document.querySelector('#wl-trigger'));

    modal.removeTrigger();
    assert.equal(document.querySelector('#wl-trigger'), null);
  });

  it('is a no-op when no trigger is mounted', () => {
    const document = fakeDocument();
    const modal = loadGlobal('content/modal.js', 'WLModal', { document });

    assert.doesNotThrow(() => modal.removeTrigger());
  });
});

describe('WLModal.close', () => {
  // These tests poke _lastFocused/_root directly rather than going through
  // open(), which needs far more DOM fidelity (innerHTML parsing) than this
  // stub provides. That's an honest trade: it means these tests exercise
  // close()'s focus-restoration branch in isolation, not the full open→close
  // lifecycle, but the branch itself — connected vs. detached — is exactly
  // what changed and what the stub can model faithfully via `isConnected`.

  it('restores focus to the last-focused element when it is still connected', () => {
    const document = fakeDocument();
    const modal = loadGlobal('content/modal.js', 'WLModal', { document });

    const field = document.createElement('input');
    document.body.appendChild(field); // connected

    modal._lastFocused = field;
    modal._root = null;
    modal.close();

    assert.equal(field._focused, true);
  });

  it('falls back to the trigger when the last-focused element has been detached', () => {
    const document = fakeDocument();
    const modal = loadGlobal('content/modal.js', 'WLModal', { document });

    const detached = document.createElement('input'); // never appended — not connected
    modal.mountTrigger({ onOpen: () => {} });

    modal._lastFocused = detached;
    modal._root = null;
    modal.close();

    assert.equal(detached._focused, false, 'must not focus a detached node');
    assert.equal(document.querySelector('#wl-trigger')._focused, true);
  });

  it('does nothing when both the last-focused element and the trigger are gone', () => {
    const document = fakeDocument();
    const modal = loadGlobal('content/modal.js', 'WLModal', { document });

    const detached = document.createElement('input'); // never appended, no trigger mounted

    modal._lastFocused = detached;
    modal._root = null;

    assert.doesNotThrow(() => modal.close());
    assert.equal(detached._focused, false);
  });
});

describe('WLModal.showBusy cancellability', () => {
  function busyWith(opts, handlers = {}) {
    const { make, document } = fakeUi();
    const modal = loadGlobal('content/modal.js', 'WLModal', {
      document,
      WLHeadings: { present: () => false },
    });
    const body = make('div');
    const footer = make('div');
    modal._body = () => body;
    modal._footer = () => footer;
    modal._handlers = handlers;
    modal.close = () => { closed = true; };
    let closed = false;
    modal.showBusy('Applying 3 moves...', opts);
    return { modal, footer, button: footer.children[0], wasClosed: () => closed };
  }

  it('is cancellable by default', () => {
    const { modal, button } = busyWith(undefined);
    assert.equal(modal._cancellable, true);
    assert.equal(button.disabled, undefined, 'the default Cancel button stays enabled');
  });

  it('wraps the label and bar in one inset block', () => {
    const { modal } = busyWith(undefined);
    const [busy] = modal._body().children;
    assert.equal(busy.className, 'wl-busy');
    assert.deepEqual(busy.children.map(el => el.className), ['', 'wl-progress-bar']);
    assert.equal(busy.children[0].textContent, 'Applying 3 moves...');
  });

  it('disables the button when the work has already been sent', () => {
    const { modal, button } = busyWith({ cancellable: false });
    assert.equal(modal._cancellable, false);
    assert.equal(button.disabled, true);
    assert.equal(button._listeners.click, undefined, 'no click handler is wired at all');
  });

  it('ignores _cancel() while uninterruptible, so Escape and backdrop clicks cannot fire onCancel', () => {
    // Regression: the reorder is already written by this point. Cancelling only
    // hid the modal and skipped the reload, leaving the playlist silently
    // reordered while the UI implied nothing had happened. Escape and backdrop
    // clicks route through _cancel() too, which is why the guard lives there
    // rather than on the button.
    let cancelled = false;
    const { modal, wasClosed } = busyWith({ cancellable: false }, { onCancel: () => { cancelled = true; } });

    modal._cancel();

    assert.equal(cancelled, false, 'onCancel must not fire');
    assert.equal(wasClosed(), false, 'the modal must not close');
  });

  it('still cancels normally when the state is interruptible', () => {
    let cancelled = false;
    const { modal, wasClosed } = busyWith({ cancellable: true }, { onCancel: () => { cancelled = true; } });

    modal._cancel();

    assert.equal(cancelled, true);
    assert.equal(wasClosed(), true);
  });

  it('restores cancellability when a later state renders', () => {
    // Without this, one uninterruptible apply would wedge Escape shut for the
    // rest of the modal's life.
    const { modal, footer } = busyWith({ cancellable: false });
    assert.equal(modal._cancellable, false, 'setup');

    footer.children.length = 0;
    modal.showError('something broke');

    assert.equal(modal._cancellable, true);
  });
});

describe('WLModal.syncHeadingsToggle', () => {
  /** A trigger already mounted in a parent, with enough DOM for insertBefore. */
  function mounted(inline) {
    const document = fakeDocument();
    const modal = loadGlobal('content/modal.js', 'WLModal', { document });
    const parent = {
      children: [],
      insertBefore(node, ref) {
        const i = ref ? this.children.indexOf(ref) : -1;
        const j = this.children.indexOf(node);
        if (j !== -1) this.children.splice(j, 1);
        this.children.splice(i === -1 ? this.children.length : i, 0, node);
        node.parentNode = this;
      },
      appendChild(node) { this.insertBefore(node, null); },
      get lastElementChild() { return this.children[this.children.length - 1] ?? null; },
    };
    const trigger = document.createElement('button');
    trigger.id = 'wl-trigger';
    trigger.className = inline ? 'wl-trigger wl-trigger-inline' : 'wl-trigger';
    document.body.appendChild(trigger);
    parent.insertBefore(trigger, null);
    const after = () => parent.children[parent.children.indexOf(trigger) + 1] ?? null;
    Object.defineProperty(trigger, 'nextSibling', { get: after });
    Object.defineProperty(trigger, 'nextElementSibling', { get: after });
    const original = document.querySelector.bind(document);
    document.querySelector = (sel) => (sel === '#wl-headings-toggle'
      ? document._elements.find(el => el.id === 'wl-headings-toggle') ?? null
      : original(sel));
    document.body.appendChild = (el) => { document._elements.push(el); };
    const toggle = () => document._elements.find(el => el.id === 'wl-headings-toggle') ?? null;
    return { modal, document, parent, trigger, toggle };
  }

  // fakeDocument's createElement does not track elements until appended;
  // register anything the method creates so querySelector can find it later.
  function track(document) {
    const create = document.createElement.bind(document);
    document.createElement = (tag) => { const el = create(tag); el.setAttribute = (k, v) => { el[`_${k}`] = v; }; el.getAttribute = (k) => el[`_${k}`] ?? null; document._elements.push(el); return el; };
  }

  it('does nothing without a state, and removes its own button', () => {
    const { modal, document, toggle } = mounted(true);
    track(document);
    modal.syncHeadingsToggle(null);
    assert.equal(toggle(), null);
    modal.syncHeadingsToggle('shown');
    assert.ok(toggle());
    modal.syncHeadingsToggle(null);
    assert.equal(toggle(), null, 'removed once the playlist has no headings');
  });

  it('leaves a chip made by another copy of the extension alone', () => {
    const { modal, document, parent, toggle } = mounted(true);
    track(document);
    const foreign = document.createElement('button');
    foreign.id = 'wl-headings-toggle';
    parent.appendChild(foreign);
    for (const state of [null, 'shown', 'hidden']) modal.syncHeadingsToggle(state);
    assert.equal(toggle(), foreign);
    assert.equal(foreign.textContent, undefined);
    assert.equal(document._elements.filter(el => el.id === 'wl-headings-toggle').length, 1);
  });

  it('appends the chip at the end of the row, after Organize, in the trigger\'s shape', () => {
    const { modal, document, parent, trigger, toggle } = mounted(true);
    track(document);
    parent.insertBefore({ id: 'yt-sort-chip' }, trigger);
    parent.insertBefore({ id: 'yt-all-chip' }, trigger);
    modal.syncHeadingsToggle('shown', { onToggle: () => {} });
    const button = toggle();
    assert.equal(parent.children[2], trigger);
    assert.deepEqual(parent.children.map(el => el.id), ['yt-sort-chip', 'yt-all-chip', 'wl-trigger', 'wl-headings-toggle']);
    assert.match(button.className, /wl-trigger-inline/);
    assert.match(button.textContent, /Hide headings/);
    assert.equal(button.getAttribute('aria-pressed'), 'true');
  });

  it('relabels in place for the hidden state and keeps one button', () => {
    const { modal, document, parent, toggle } = mounted(true);
    track(document);
    modal.syncHeadingsToggle('shown');
    modal.syncHeadingsToggle('hidden');
    modal.syncHeadingsToggle('hidden');
    const buttons = document._elements.filter(el => el.id === 'wl-headings-toggle');
    assert.equal(buttons.length, 1);
    assert.equal(parent.children.length, 2);
    assert.match(toggle().textContent, /Show headings/);
    assert.equal(toggle().getAttribute('aria-pressed'), 'false');
  });

  it('moves back to the end of the row when YouTube appends a chip after it', () => {
    const { modal, document, parent, trigger, toggle } = mounted(true);
    track(document);
    modal.syncHeadingsToggle('shown');
    parent.insertBefore({ id: 'yt-chip' }, null);
    assert.equal(parent.children[1], toggle());
    modal.syncHeadingsToggle('shown');
    assert.deepEqual(parent.children.map(el => el.id), ['wl-trigger', 'yt-chip', 'wl-headings-toggle']);
    assert.equal(parent.children[0], trigger);
  });

  it('floating: sits right after the floating trigger', () => {
    const { modal, document, parent, trigger, toggle } = mounted(false);
    track(document);
    modal.syncHeadingsToggle('shown');
    assert.deepEqual(parent.children, [trigger, toggle()]);
  });

  it('routes a click to onToggle', () => {
    const { modal, document, toggle } = mounted(false);
    track(document);
    let toggled = 0;
    modal.syncHeadingsToggle('shown', { onToggle: () => { toggled++; } });
    toggle()._listeners.click();
    assert.equal(toggled, 1);
    assert.doesNotMatch(toggle().className, /wl-trigger-inline/, 'floating trigger, floating chip');
  });

  it('is a no-op when the trigger is not mounted', () => {
    const document = fakeDocument();
    const modal = loadGlobal('content/modal.js', 'WLModal', { document });
    modal.syncHeadingsToggle('shown');
    assert.equal(document._elements.length, 0);
  });
});

describe('WLModal.removeTrigger with the headings chip', () => {
  it('removes both chips', () => {
    const document = fakeDocument();
    const modal = loadGlobal('content/modal.js', 'WLModal', { document });
    const original = document.querySelector.bind(document);
    document.querySelector = (sel) => (sel === '#wl-headings-toggle'
      ? document._elements.find(el => el.id === 'wl-headings-toggle') ?? null
      : original(sel));
    modal.mountTrigger({ onOpen: () => {} });
    const chip = document.createElement('button');
    chip.id = 'wl-headings-toggle';
    document.body.appendChild(chip);
    modal.removeTrigger();
    assert.equal(document._elements.length, 0);
  });
});

describe('WLModal.open without innerHTML', () => {
  it('renders the dialog shell using DOM APIs and wires modes without innerHTML', () => {
    const { document } = fakeUi();
    const rootChildren = [];
    document.body = { appendChild(el) { rootChildren.push(el); } };
    document.querySelector = () => null;
    document.addEventListener = () => {};
    document.removeEventListener = () => {};
    const origCreate = document.createElement.bind(document);
    document.createElement = (tag) => {
      const el = origCreate(tag);
      el.querySelector = (sel) => walk(el).find(node => node.id === sel.slice(1)) ?? null;
      return el;
    };
    const modal = loadGlobal('content/modal.js', 'WLModal', { document });

    modal.open({});

    assert.equal(rootChildren.length, 1);
    assert.equal(rootChildren[0].className, 'wl-modal-backdrop');
    assert.equal(rootChildren[0].innerHTML, '');
    assert.ok(modal._body() !== null);
    assert.ok(modal._footer() !== null);
    assert.equal(modal._body().children[0].className, 'wl-mode-choice');
  });
});

describe('WLModal prompt review', () => {
  function setup() {
    const { make, document } = fakeUi();
    const modal = loadGlobal('content/modal.js', 'WLModal', { document });
    const body = make('div');
    const footer = make('div');
    modal._body = () => body;
    modal._footer = () => footer;
    modal._handlers = {};
    let modes = 0;
    const showModes = modal.showModes;
    modal.showModes = function () { modes++; showModes.call(this); };
    const button = (text) => footer.children.find(el => el.textContent === text);
    return { modal, body, button, modes: () => modes };
  }

  it('starts from the saved prompt and runs with the edited one', () => {
    const { modal, body, button, modes } = setup();
    const runs = [];
    modal.showPromptReview({ mode: 'learning', prompt: 'saved', onRun: (...args) => runs.push(args) });
    const input = body.children[0].children[0];
    const check = body.children[2].children[0];
    assert.equal(input.value, 'saved');
    assert.equal(check.checked, false);
    input.value = 'edited';
    check.checked = true;
    button('Sort')._listeners.click();
    assert.deepEqual(runs, [['edited', true]]);
    button('Back')._listeners.click();
    assert.equal(modes(), 1);
  });

  it('restores a ticked box', () => {
    const { modal, body } = setup();
    modal.showPromptReview({ mode: 'ai', prompt: 'p', removeDuplicates: true, onRun() {} });
    assert.equal(body.children[2].children[0].checked, true);
  });

  it('sends Try Again to the retry when set, and forgets it at the mode choice', () => {
    const { modal, button, modes } = setup();
    let retries = 0;
    modal.setRetry(() => { retries++; });
    modal.showError('x');
    button('Try Again')._listeners.click();
    assert.deepEqual([retries, modes()], [1, 0]);

    modal.showModes();
    modal.showError('y');
    button('Try Again')._listeners.click();
    assert.deepEqual([retries, modes()], [1, 2]);
  });
});
