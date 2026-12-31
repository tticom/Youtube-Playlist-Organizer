// content/modal.js
// The extension's dialog and page buttons. Owns no sorting logic — renders state
// and emits callbacks. Deliberately not anchored to any YouTube element.

const WLModal = {
  TRIGGER_ICON: 'M3 18h6v-2H3v2zM3 6v2h18V6H3zm0 7h12v-2H3v2z',
  // A slab-serif H, the conventional glyph for a heading.
  HEADINGS_ICON: 'M4 4h6v2H8.5v4.5h7V6H14V4h6v2h-1.5v12H20v2h-6v-2h1.5v-5.5h-7V18H10v2H4v-2h1.5V6H4z',
  HEADINGS_TOGGLE_ID: 'wl-headings-toggle',
  // The chip this copy of the script created. A second enabled copy of the
  // extension shares the DOM, and each must leave the other's chip alone.
  _headingsButton: null,

  // The rows of the mode-choice view, in display order.
  MODES: [
    { mode: 'ai', label: 'Analyze and sort (AI)', detail: 'Groups and orders videos using your Sort prompt, then applies the result.' },
    { mode: 'learning', label: 'Sort by learning order (AI)', detail: 'Combines courses on a subject, taking first lessons first. Up to 150 videos; uses your AI model.' },
    { mode: 'duration', label: 'Sort by duration', detail: 'Shortest first. Applies at once, no API key needed.' },
    { mode: 'title', label: 'Sort by title', detail: 'A to Z. Applies at once, no API key needed.' },
    { mode: 'channel', label: 'Sort by channel', detail: 'Channel name A to Z, then title. Applies at once, no API key needed.' },
    { mode: 'upload-newest', label: 'Sort by upload age: newest first', detail: 'Uses each video’s upload date and applies at once. No API key needed.' },
    { mode: 'upload-oldest', label: 'Sort by upload age: oldest first', detail: 'Uses each video’s upload date and applies at once. No API key needed.' },
  ],
  _hasHeadings: false,

  _root: null,
  _lastFocused: null,
  _handlers: {},
  _keyHandler: null,

  // ── Trigger ────────────────────────────────────────────────────────────

  _svgIcon(pathD) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = typeof document.createElementNS === 'function'
      ? document.createElementNS(ns, 'svg')
      : document.createElement('svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    const path = typeof document.createElementNS === 'function'
      ? document.createElementNS(ns, 'path')
      : document.createElement('path');
    path.setAttribute('d', pathD);
    svg.appendChild?.(path);
    return svg;
  },

  _appendContent(el, ...items) {
    if (typeof el.replaceChildren === 'function') {
      el.replaceChildren(...items);
      return;
    }
    if (typeof el.append === 'function') {
      el.textContent = '';
      el.append(...items);
      return;
    }
    if (typeof el.appendChild === 'function') {
      el.textContent = '';
      for (const item of items) {
        el.appendChild(typeof item === 'string' && typeof document.createTextNode === 'function'
          ? document.createTextNode(item)
          : item);
      }
      return;
    }
    // Minimal test stubs without child methods still inspect textContent.
    el.textContent = items.filter(i => typeof i === 'string').join('');
  },

  // YouTube keeps previously visited ytd-browse pages in the DOM with [hidden];
  // ignore elements inside hidden/unlaid-out containers.
  _isVisible(el) {
    if (!el) return false;
    if (typeof el.closest === 'function' && el.closest('[hidden]')) return false;
    if (typeof el.getClientRects === 'function') return el.getClientRects().length > 0;
    return true;
  },

  /**
   * Idempotent: safe to call on every navigation.
   * @returns {boolean} true when it created the element, false when one already existed.
   */
  mountTrigger({ onOpen }) {
    const existing = document.querySelector('#wl-trigger');
    const host = this.findTriggerHost();
    if (existing) {
      // YouTube renders the chip row after the page is otherwise ready, so a
      // trigger that mounted floating moves into the row once it exists — and
      // an inline trigger trapped inside a hidden cached page recovers too.
      if (host && (!existing.classList?.contains('wl-trigger-inline') || !this._isVisible(existing))) {
        existing.classList?.add('wl-trigger-inline');
        host.appendChild(existing);
      } else if (!host && existing.classList?.contains('wl-trigger-inline') && !this._isVisible(existing)) {
        existing.classList?.remove?.('wl-trigger-inline');
        document.body.appendChild(existing);
      }
      return false;
    }

    const button = document.createElement('button');
    button.id = 'wl-trigger';
    button.className = 'wl-trigger';
    button.type = 'button';
    button.setAttribute('aria-label', 'Organize this playlist');
    this._appendContent(button, this._svgIcon(this.TRIGGER_ICON), 'Organize');
    button.addEventListener('click', () => onOpen());

    // Appended AFTER YouTube's chips, never before them: the chip bar resolves
    // a click by the chip's child index, so a foreign first child made every
    // sort choice apply one click late (measured 2026-09-11). The headings
    // chip follows this one.
    if (host) {
      button.classList.add('wl-trigger-inline');
      host.appendChild(button);
    } else {
      document.body.appendChild(button);
    }
    return true;
  },

  /** The visible chip row above the playlist items, or null when YouTube's markup has none. */
  findTriggerHost() {
    const hosts = (typeof SELECTORS !== 'undefined' && SELECTORS.TRIGGER_HOSTS) || [];
    const queryAll = (sel) => {
      if (typeof document.querySelectorAll === 'function') {
        const list = [...document.querySelectorAll(sel)];
        if (list.length > 0) return list;
      }
      const single = document.querySelector(sel);
      return single ? [single] : [];
    };
    for (const entry of hosts) {
      if (typeof entry === 'string') {
        const visible = queryAll(entry).find(el => this._isVisible(el));
        if (visible) return visible;
      } else if (entry && entry.parentOf) {
        const match = queryAll(entry.parentOf).find(el => el.parentElement && this._isVisible(el.parentElement));
        if (match) return match.parentElement;
      }
    }
    return null;
  },

  removeTrigger() {
    document.querySelector('#wl-trigger')?.remove();
    document.querySelector(`#${this.HEADINGS_TOGGLE_ID}`)?.remove();
  },

  /**
   * A second chip, last in the row, that hides or shows the injected headings.
   * With a floating trigger it floats above that.
   * `state` is 'shown', 'hidden', or null when this playlist has no stored
   * headings, in which case there is no button. Idempotent like mountTrigger:
   * syncTrigger calls it on every mutation batch, so a no-op must stay cheap.
   */
  syncHeadingsToggle(state, { onToggle } = {}) {
    let button = document.querySelector(`#${this.HEADINGS_TOGGLE_ID}`);
    if (button && button !== this._headingsButton) return;
    if (!state) { button?.remove(); return; }
    const trigger = document.querySelector('#wl-trigger');
    if (!trigger) return;

    const shown = state === 'shown';
    const label = shown ? 'Hide headings' : 'Show headings';
    const inline = trigger.classList.contains('wl-trigger-inline');
    const parent = trigger.parentNode;
    const placed = inline
      ? parent && parent.lastElementChild === button
      : trigger.nextElementSibling === button;
    if (button && placed
        && button.getAttribute('aria-pressed') === String(shown)
        && button.className.includes('wl-trigger-inline') === inline) {
      return;
    }
    if (!button) {
      button = document.createElement('button');
      this._headingsButton = button;
      button.id = this.HEADINGS_TOGGLE_ID;
      button.type = 'button';
      button.addEventListener('click', () => onToggle?.());
    }
    button.className = inline ? 'wl-trigger wl-trigger-inline wl-headings-toggle' : 'wl-trigger wl-headings-toggle';
    button.setAttribute('aria-pressed', String(shown));
    button.setAttribute('aria-label', `${label} in this playlist`);
    this._appendContent(button, this._svgIcon(this.HEADINGS_ICON), label);
    if (inline && parent) parent.appendChild(button);
    else if (parent) parent.insertBefore(button, trigger.nextSibling);
    else document.body.appendChild(button);
  },

  /** Diagnostic: is the trigger present, and did our stylesheet actually apply? */
  verifyTrigger() {
    const el = document.querySelector('#wl-trigger');
    if (!el) return { present: false };

    const style = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
    return {
      present: true,
      connected: el.isConnected,
      position: style ? style.position : 'unknown',
      zIndex: style ? style.zIndex : 'unknown',
      visible: style ? style.display !== 'none' && style.visibility !== 'hidden' : 'unknown',
    };
  },

  // ── Modal shell ────────────────────────────────────────────────────────

  open(handlers = {}, { hasHeadings = false } = {}) {
    this.close();
    this._handlers = handlers;
    this._hasHeadings = hasHeadings;
    this._lastFocused = document.activeElement;

    const backdrop = document.createElement('div');
    backdrop.className = 'wl-modal-backdrop';

    const dialog = document.createElement('div');
    dialog.className = 'wl-modal';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'wl-modal-title');

    const header = document.createElement('div');
    header.className = 'wl-modal-header';
    const title = document.createElement('h2');
    title.className = 'wl-modal-title';
    title.id = 'wl-modal-title';
    title.textContent = 'Organize playlist';
    const status = document.createElement('span');
    status.className = 'wl-modal-status';
    status.id = 'wl-modal-status';
    header.append(title, status);

    const body = document.createElement('div');
    body.className = 'wl-modal-body';
    body.id = 'wl-modal-body';

    const footer = document.createElement('div');
    footer.className = 'wl-modal-footer';
    footer.id = 'wl-modal-footer';

    dialog.append(header, body, footer);
    backdrop.appendChild(dialog);

    document.body.appendChild(backdrop);
    this._root = backdrop;

    backdrop.addEventListener('mousedown', (event) => {
      if (event.target === backdrop) this._cancel();
    });

    this._keyHandler = (event) => {
      if (event.key === 'Escape') { this._cancel(); return; }
      if (event.key === 'Tab') this._trapFocus(event);
    };
    document.addEventListener('keydown', this._keyHandler, true);

    this.showModes();
  },

  /**
   * True unless a state has declared itself uninterruptible. Backdrop clicks and
   * Escape route through here too, so the flag has to live on _cancel() rather
   * than on the button — otherwise pressing Escape would still "cancel" an
   * operation that cannot actually be stopped.
   */
  _cancellable: true,

  _cancel() {
    if (!this._cancellable) return;
    this.close();
    this._handlers.onCancel?.();
  },

  /** Keep Tab inside the dialog — required for WCAG 2.1 AA. */
  _trapFocus(event) {
    const focusable = this._root.querySelectorAll(
      'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    if (focusable.length === 0) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  },

  _body() { return this._root?.querySelector('#wl-modal-body'); },
  _footer() { return this._root?.querySelector('#wl-modal-footer'); },

  setStatus(text) {
    const status = this._root?.querySelector('#wl-modal-status');
    if (status) status.textContent = text;
  },

  // ── States ─────────────────────────────────────────────────────────────

  /** Where Try Again goes, when not back to the mode choice. */
  _retry: null,

  setRetry(retry) { this._retry = retry; },

  showModes() {
    const body = this._body();
    const footer = this._footer();
    if (!body) return;

    this._retry = null;

    this._cancellable = true;

    this.setStatus('');
    body.textContent = '';
    footer.textContent = '';

    const wrap = document.createElement('div');
    wrap.className = 'wl-mode-choice';

    const buttons = this.MODES.map(({ mode, label, detail }) => {
      const button = document.createElement('button');
      button.className = 'wl-mode-btn';
      button.type = 'button';
      const caption = document.createElement('small');
      caption.textContent = detail;
      button.append(label, caption);
      button.addEventListener('click', () => this._handlers.onSort?.(mode));
      return button;
    });
    wrap.append(...buttons);
    body.appendChild(wrap);

    const dedupe = document.createElement('button');
    dedupe.className = 'wl-mode-btn';
    dedupe.type = 'button';
    const dedupeDetail = document.createElement('small');
    dedupeDetail.textContent = 'Keep the first occurrence of each video and remove later copies.';
    dedupe.append('Remove duplicates', dedupeDetail);
    dedupe.addEventListener('click', () => this._handlers.onFindDuplicates?.());
    wrap.appendChild(dedupe);

    const copy = document.createElement('button');
    copy.className = 'wl-mode-btn';
    copy.type = 'button';
    const copyDetail = document.createElement('small');
    copyDetail.textContent = 'Copy this playlist into a private playlist you own, then organize your copy.';
    copy.append('Copy to my private playlist', copyDetail);
    copy.addEventListener('click', () => this._handlers.onCopyPlaylist?.());
    wrap.appendChild(copy);

    if (this._hasHeadings) {
      const clear = document.createElement('button');
      clear.className = 'wl-modal-btn';
      clear.type = 'button';
      clear.textContent = 'Clear headings';
      clear.addEventListener('click', () => this._handlers.onClearHeadings?.());
      footer.appendChild(clear);
    }

    const cancel = document.createElement('button');
    cancel.className = 'wl-modal-btn';
    cancel.type = 'button';
    cancel.textContent = 'Close';
    cancel.addEventListener('click', () => this._cancel());
    footer.appendChild(cancel);

    buttons[0].focus();
  },

  /**
   * `cancellable: false` is for work already sent to YouTube. Cancelling then
   * closed the modal and skipped the reload, but the reorder had already been
   * written — so the playlist silently changed while the UI implied nothing
   * happened. The button stays visible but disabled so the layout does not jump
   * and the state is legible.
   */
  showBusy(text, { cancellable = true } = {}) {
    const body = this._body();
    const footer = this._footer();
    if (!body) return;

    this._cancellable = cancellable;
    body.textContent = '';
    footer.textContent = '';

    const busy = document.createElement('div');
    busy.className = 'wl-busy';

    const label = document.createElement('p');
    label.textContent = text;

    const bar = document.createElement('div');
    bar.className = 'wl-progress-bar';
    const fill = document.createElement('div');
    fill.className = 'wl-progress-fill';
    bar.appendChild(fill);

    busy.append(label, bar);
    body.appendChild(busy);

    const cancel = document.createElement('button');
    cancel.className = 'wl-modal-btn';
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    if (cancellable) {
      cancel.addEventListener('click', () => this._cancel());
    } else {
      cancel.disabled = true;
      cancel.title = 'The reorder has already been sent and cannot be stopped';
    }
    footer.appendChild(cancel);
    if (cancellable) cancel.focus();
  },

  showDuplicates(duplicates) {
    const body = this._body();
    const footer = this._footer();
    if (!body) return;
    this._cancellable = true;
    this.setStatus('');
    body.textContent = '';
    footer.textContent = '';

    const summary = document.createElement('p');
    summary.className = 'wl-hint';
    summary.textContent = duplicates.length
      ? `${duplicates.length} later cop${duplicates.length === 1 ? 'y' : 'ies'} will be removed. The first occurrence of each video stays in place.`
      : 'No duplicate videos found.';
    body.appendChild(summary);

    if (duplicates.length) {
      const counts = new Map();
      for (const video of duplicates) {
        const current = counts.get(video.id);
        if (current) current.count++;
        else counts.set(video.id, { title: video.title, count: 1 });
      }
      for (const { title, count } of counts.values()) {
        const row = document.createElement('p');
        row.className = 'wl-modal-item';
        row.textContent = `${title} — ${count} extra cop${count === 1 ? 'y' : 'ies'}`;
        body.appendChild(row);
      }

      const remove = document.createElement('button');
      remove.className = 'wl-modal-btn wl-primary';
      remove.type = 'button';
      remove.textContent = `Remove ${duplicates.length} duplicate${duplicates.length === 1 ? '' : 's'}`;
      remove.addEventListener('click', () => this._handlers.onRemoveDuplicates?.());
      footer.appendChild(remove);
    }

    const back = document.createElement('button');
    back.className = 'wl-modal-btn';
    back.type = 'button';
    back.textContent = 'Back';
    back.addEventListener('click', () => this.showModes());
    footer.appendChild(back);
    footer.children[0]?.focus();
  },

  /** The step before an AI sort: edit the prompt for this run, then start it. */
  showPromptReview({ mode, prompt = '', removeDuplicates = false, onRun }) {
    const body = this._body();
    const footer = this._footer();
    if (!body) return;
    this._cancellable = true;
    this._retry = null;
    this.setStatus('');
    body.textContent = '';
    footer.textContent = '';

    const label = document.createElement('label');
    label.className = 'wl-copy-label';
    label.textContent = mode === 'learning' ? 'Learning order prompt' : 'Sort prompt';
    const input = document.createElement('textarea');
    input.className = 'wl-copy-input wl-prompt-input';
    input.rows = 10;
    input.maxLength = 3500;
    input.value = prompt;
    label.appendChild(input);
    body.appendChild(label);

    const hint = document.createElement('p');
    hint.className = 'wl-hint';
    hint.textContent = 'Changes here apply to this run only. Save a new default in the extension’s settings.';
    body.appendChild(hint);

    const dedupe = document.createElement('label');
    dedupe.className = 'wl-check';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = removeDuplicates;
    dedupe.append(check, 'Remove duplicates: delete later copies of the same video from this playlist, keeping the first');
    body.appendChild(dedupe);

    const run = document.createElement('button');
    run.className = 'wl-modal-btn wl-primary';
    run.type = 'button';
    run.textContent = 'Sort';
    run.addEventListener('click', () => onRun(input.value, check.checked));
    footer.appendChild(run);
    const back = document.createElement('button');
    back.className = 'wl-modal-btn';
    back.type = 'button';
    back.textContent = 'Back';
    back.addEventListener('click', () => this.showModes());
    footer.appendChild(back);
    input.focus();
  },

  showCopyTargetForm() {
    const body = this._body();
    const footer = this._footer();
    if (!body) return;
    this._cancellable = true;
    this.setStatus('');
    body.textContent = '';
    footer.textContent = '';

    const label = document.createElement('label');
    label.className = 'wl-copy-label';
    label.textContent = 'Private destination playlist URL or ID';
    const input = document.createElement('input');
    input.className = 'wl-copy-input';
    input.type = 'text';
    input.placeholder = 'https://www.youtube.com/playlist?list=...';
    input.setAttribute('aria-label', 'Private destination playlist URL or ID');
    label.appendChild(input);
    body.appendChild(label);
    const hint = document.createElement('p');
    hint.className = 'wl-hint';
    hint.textContent = 'Create a private playlist in YouTube first, or choose one you already own. Videos already there will be skipped.';
    body.appendChild(hint);

    const copy = document.createElement('button');
    copy.className = 'wl-modal-btn wl-primary';
    copy.type = 'button';
    copy.textContent = 'Copy videos';
    copy.addEventListener('click', () => this._handlers.onCopy?.(input.value));
    footer.appendChild(copy);
    const back = document.createElement('button');
    back.className = 'wl-modal-btn';
    back.type = 'button';
    back.textContent = 'Back';
    back.addEventListener('click', () => this.showModes());
    footer.appendChild(back);
    input.focus();
  },

  showCopyResult({ targetId, targetTitle, added, unavailable, alreadyPresent }) {
    const body = this._body();
    const footer = this._footer();
    if (!body) return;
    this._cancellable = true;
    this.setStatus('');
    body.textContent = '';
    footer.textContent = '';
    const summary = document.createElement('p');
    summary.className = 'wl-hint';
    summary.textContent = `YouTube confirmed ${added} video${added === 1 ? '' : 's'} added to “${targetTitle}”. ${alreadyPresent} already there or repeated; ${unavailable} unavailable.`;
    body.appendChild(summary);
    const link = document.createElement('a');
    link.className = 'wl-copy-link';
    link.href = `https://www.youtube.com/playlist?list=${encodeURIComponent(targetId)}`;
    link.textContent = 'Open my playlist';
    body.appendChild(link);
    const close = document.createElement('button');
    close.className = 'wl-modal-btn';
    close.type = 'button';
    close.textContent = 'Close';
    close.addEventListener('click', () => this._cancel());
    footer.appendChild(close);
    close.focus();
  },

  showError(message) {
    // A content script left on a tab after an extension reload cannot recover
    // by retrying: its storage and messaging APIs belong to the old context.
    if (String(message).includes('Extension context invalidated')) {
      location.reload();
      return;
    }
    const body = this._body();
    const footer = this._footer();
    if (!body) return;

    this._cancellable = true;

    body.textContent = '';
    footer.textContent = '';

    const error = document.createElement('p');
    error.className = 'wl-modal-error';
    error.setAttribute('role', 'alert');
    error.textContent = message;
    body.appendChild(error);

    const back = document.createElement('button');
    back.className = 'wl-modal-btn';
    back.type = 'button';
    back.textContent = 'Try Again';
    back.addEventListener('click', () => (this._retry ? this._retry() : this.showModes()));

    const close = document.createElement('button');
    close.className = 'wl-modal-btn';
    close.type = 'button';
    close.textContent = 'Close';
    close.addEventListener('click', () => this._cancel());

    footer.append(back, close);
    back.focus();
  },

  close() {
    if (this._keyHandler) {
      document.removeEventListener('keydown', this._keyHandler, true);
      this._keyHandler = null;
    }
    this._root?.remove();
    this._root = null;

    // The element that had focus when the modal opened may have since been
    // removed from the DOM — routine on an SPA like YouTube that re-renders
    // its header constantly. Focusing a detached node is a silent no-op, so
    // fall back to the trigger (where the user came from) rather than
    // stranding focus on <body>.
    const restoreTarget = this._lastFocused?.isConnected
      ? this._lastFocused
      : document.querySelector('#wl-trigger');
    restoreTarget?.focus?.();
    this._lastFocused = null;
  },
};
