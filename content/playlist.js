// content/playlist.js
// Depends on: content/innertube.js (loaded first via manifest)

const WLPlaylist = {
  browseIdFor(playlistId) {
    return playlistId === 'WL' ? 'VLWL' : `VL${playlistId}`;
  },

  playlistIdFromInput(input) {
    const value = String(input || '').trim();
    if (!value) throw new Error('Enter a destination playlist URL or ID.');
    let id = value;
    if (/^https?:\/\//i.test(value)) {
      const url = new URL(value);
      if (!['youtube.com', 'www.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
        throw new Error('Use a YouTube playlist URL.');
      }
      id = url.searchParams.get('list') || '';
    }
    if (!/^[A-Za-z0-9_-]{10,}$/.test(id) || id === 'WL') {
      throw new Error('Enter a valid destination playlist URL or ID.');
    }
    return id;
  },

  /** A private playlist is visible only to its owner in the signed-in session. */
  async privateTarget(playlistId) {
    const page = await WLInnerTube.call('browse', { browseId: this.browseIdFor(playlistId) });
    const header = page?.header?.playlistHeaderRenderer || {};
    const sidebar = page?.sidebar?.playlistSidebarRenderer?.items || [];
    const primary = sidebar.find(item => item.playlistSidebarPrimaryInfoRenderer)?.playlistSidebarPrimaryInfoRenderer || {};
    const privacy = header.privacy;
    const selected = WLInnerTube.findAll(header.privacyForm || primary.privacyForm || {}, 'privacyDropdownItemRenderer')
      .find(item => item.isSelected)?.icon?.iconType;
    const badges = WLInnerTube.findAll(primary.badges || [], 'metadataBadgeRenderer');
    const privateBadge = badges.some(badge => String(badge.label || '').toLowerCase() === 'private');
    if (privacy !== 'PRIVATE' && selected !== 'PRIVACY_PRIVATE' && !privateBadge) {
      throw new Error('The destination could not be verified as a private playlist on this account. Open your private playlist and copy its URL.');
    }
    const title = this._text(header.title || primary.title) || page?.metadata?.playlistMetadataRenderer?.title;
    return { id: playlistId, title: title || playlistId };
  },

  /** First text run or simpleText anywhere under `field`, or null. */
  _text(field) {
    if (!field) return null;
    if (typeof field === 'string') return field;
    const runs = WLInnerTube.findAll(field, 'text');
    if (runs.length) return String(runs[0]);
    const simple = WLInnerTube.findAll(field, 'simpleText');
    return simple.length ? String(simple[0]) : null;
  },

  /**
   * Turn a playlistVideoRenderer into a Video.
   * Returns null when there is no setVideoId — reorder is impossible without it.
   */
  normalize(renderer) {
    if (!renderer || !renderer.setVideoId) return null;

    const title = this._text(renderer.title);
    const resume = WLInnerTube.findAll(renderer, 'percentDurationWatched');

    // Two signals, both kept: `isPlayable: false` is YouTube's explicit marker for
    // deleted/private entries, but the field is omitted on many normal entries, so
    // the check must be strict `=== false` and cannot stand alone. A falsy title
    // stays as the fallback for ghosts that arrive with the field missing.
    const unavailable = renderer.isPlayable === false || !title;

    return {
      id: renderer.videoId || '',
      setVideoId: renderer.setVideoId,
      title: title || '[Unavailable]',
      channel: this._text(renderer.shortBylineText) || 'Unknown',
      duration: Number(renderer.lengthSeconds) || 0,
      percentWatched: resume.length ? Number(resume[0]) : 0,
      category: null,
      description: null,
      unavailable,
    };
  },

  /**
   * A video in the newer list format, used for some playlists the user does not
   * own (courses, for one). It has no setVideoId, so it can only be copied.
   */
  normalizeLockup(lockup) {
    if (lockup?.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO' || !lockup.contentId) return null;
    const title = lockup.metadata?.lockupMetadataViewModel?.title?.content;
    return { id: lockup.contentId, setVideoId: null, title: title || '[Unavailable]', unavailable: !title };
  },

  /**
   * Every video in either format, for copying. Only the list itself and its
   * continuations are searched: lockups elsewhere on a page are suggestions.
   */
  async readForCopy(playlistId) {
    const pages = await WLInnerTube.pageAll({ browseId: this.browseIdFor(playlistId) });
    const videos = [];
    const seen = new Set();
    const visit = (node) => {
      if (!node || typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node)) {
        const video = key === 'playlistVideoRenderer' ? this.normalize(value)
          : key === 'lockupViewModel' ? this.normalizeLockup(value)
          : undefined;
        if (video === undefined) { visit(value); continue; }
        if (!video || seen.has(video.setVideoId || video.id)) continue;
        seen.add(video.setVideoId || video.id);
        videos.push(video);
      }
    };
    for (const page of pages) {
      visit(page?.contents);
      visit(page?.onResponseReceivedActions);
    }
    return videos;
  },

  _videosFromPages(pages) {
    const videos = [];
    const seen = new Set();

    for (const page of pages) {
      for (const renderer of WLInnerTube.findAll(page, 'playlistVideoRenderer')) {
        const video = this.normalize(renderer);
        if (!video || seen.has(video.setVideoId)) continue;
        seen.add(video.setVideoId);
        videos.push(video);
      }
    }
    return videos;
  },

  async read(playlistId, options = {}) {
    const { maxPages, shouldContinue } = options;
    const body = { browseId: this.browseIdFor(playlistId) };
    const pages = maxPages !== undefined || shouldContinue
      ? await WLInnerTube.pageAll(body, maxPages, shouldContinue)
      : await WLInnerTube.pageAll(body);

    return this._videosFromPages(pages);
  },

  /** Keep the first occurrence of each video ID in the playlist's current order. */
  duplicateEntries(videos) {
    const firstById = new Map();
    const duplicates = [];
    for (const video of videos) {
      if (!video.id || !video.setVideoId) continue;
      if (firstById.has(video.id)) {
        duplicates.push({ ...video, keptSetVideoId: firstById.get(video.id) });
      } else {
        firstById.set(video.id, video.setVideoId);
      }
    }
    return duplicates;
  },

  copyCandidates(source, target) {
    const known = new Set(target.map(video => video.id).filter(Boolean));
    const copy = [];
    let unavailable = 0;
    let alreadyPresent = 0;
    for (const video of source) {
      if (video.unavailable || !video.id) { unavailable++; continue; }
      if (known.has(video.id)) { alreadyPresent++; continue; }
      known.add(video.id);
      copy.push(video);
    }
    return { copy, unavailable, alreadyPresent };
  },

  /** Add in bounded batches, preserving source order. A failed batch stops writes. */
  async addEntries(playlistId, videos, { batchSize = 25, onProgress = () => {} } = {}) {
    let added = 0;
    for (let index = 0; index < videos.length; index += batchSize) {
      const batch = videos.slice(index, index + batchSize);
      const actions = batch.map(video => ({ action: 'ACTION_ADD_VIDEO', addedVideoId: video.id }));
      const result = await WLInnerTube.call('browse/edit_playlist', { playlistId, actions });
      const statuses = WLInnerTube.findAll(result?.playlistEditResults || [], 'status');
      const confirmed = result?.status === 'STATUS_SUCCEEDED' ||
        (statuses.length === batch.length && statuses.every(status => status === 'STATUS_SUCCEEDED'));
      if (!confirmed || (result?.status && result.status !== 'STATUS_SUCCEEDED') ||
          statuses.some(status => status !== 'STATUS_SUCCEEDED')) {
        throw new Error(`YouTube did not confirm the copy after ${added} of ${videos.length} videos. Check the destination before retrying.`);
      }
      added += batch.length;
      onProgress(added, videos.length);
    }
    return added;
  },

  async verifyAdded(playlistId, videos, { timeoutMs = 15000, intervalMs = 800 } = {}) {
    const expected = new Set(videos.map(video => video.id));
    const started = Date.now();
    do {
      const current = await this.readForCopy(playlistId);
      const present = new Set(current.map(video => video.id));
      const missing = [...expected].filter(id => !present.has(id));
      if (missing.length === 0 || Date.now() - started >= timeoutMs) return missing;
      await new Promise(resolve => setTimeout(resolve, intervalMs));
    } while (true);
  },

  /** Remove only the specified playlist occurrences in one edit request. */
  async removeEntries(playlistId, setVideoIds) {
    if (setVideoIds.length === 0) return;
    const actions = setVideoIds.map(setVideoId => ({ action: 'ACTION_REMOVE_VIDEO', setVideoId }));
    const result = await WLInnerTube.call('browse/edit_playlist', { playlistId, actions });
    if (result?.status !== 'STATUS_SUCCEEDED') {
      throw new Error(`Playlist removal failed (${result?.status || 'no success status'})`);
    }
  },

  /** Plan only moves that change the current order, simulating each one. */
  buildMoveActions(ordered, current) {
    if (ordered.length < 2) return [];
    if (!Array.isArray(current) || current.length !== ordered.length ||
        new Set(current).size !== ordered.length ||
        ordered.some(id => !current.includes(id))) {
      throw new Error('Playlist entries changed before the reorder. Sort it again.');
    }
    const simulated = [...current];
    const actions = [];
    for (let index = 0; index < ordered.length; index++) {
      const setVideoId = ordered[index];
      if (simulated[index] === setVideoId) continue;
      const from = simulated.indexOf(setVideoId);
      if (index === 0) {
        actions.push({ action: 'ACTION_MOVE_VIDEO_BEFORE', setVideoId,
          movedSetVideoIdSuccessor: simulated[0] });
      } else {
        actions.push({ action: 'ACTION_MOVE_VIDEO_AFTER', setVideoId,
          movedSetVideoIdPredecessor: ordered[index - 1] });
      }
      simulated.splice(from, 1);
      simulated.splice(index, 0, setVideoId);
    }
    if (simulated.some((id, index) => id !== ordered[index])) {
      throw new Error('Could not plan a safe playlist reorder.');
    }
    return actions;
  },

  async _currentOrder(playlistId, ordered) {
    // Stop paging early during polling as soon as the already-fetched prefix
    // disagrees with the expected order, avoiding redundant continuation calls.
    const shouldContinue = ordered
      ? (pages) => {
          const prefix = this._videosFromPages(pages);
          if (prefix.length > ordered.length) return false;
          return prefix.every((v, i) => v.setVideoId === ordered[i]);
        }
      : undefined;
    const videos = await this.read(playlistId, shouldContinue ? { shouldContinue } : {});
    return videos.map(v => v.setVideoId);
  },

  /**
   * Apply an order in one call, then poll until it is visible.
   * Reads are cached server-side, so an immediate read returns stale data.
   */
  async applyOrder(playlistId, ordered, { currentOrder, timeoutMs = 15000, intervalMs = 800 } = {}) {
    if (ordered.length < 2) return { applied: true, waitedMs: 0 };
    const current = currentOrder ?? await this._currentOrder(playlistId);
    const actions = this.buildMoveActions(ordered, current);
    if (actions.length === 0) return { applied: true, waitedMs: 0 };

    const editResult = await WLInnerTube.call('browse/edit_playlist', { playlistId, actions });
    if (editResult?.status && editResult.status !== 'STATUS_SUCCEEDED') {
      throw new Error(`Playlist edit failed (${editResult.status})`);
    }

    const target = ordered.join(',');
    const started = Date.now();

    while (Date.now() - started < timeoutMs) {
      const current = await this._currentOrder(playlistId, ordered);
      if (current.join(',') === target) {
        return { applied: true, waitedMs: Date.now() - started };
      }
      await new Promise(resolve => setTimeout(resolve, intervalMs));
    }
    return { applied: false, waitedMs: Date.now() - started };
  },
};
