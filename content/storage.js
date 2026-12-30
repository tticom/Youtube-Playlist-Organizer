// content/storage.js
// Typed wrapper over chrome.storage.local.
const WLStorage = {
  _queue: Promise.resolve(),

  // Chrome can remove extension APIs from a content script that was injected
  // before the extension was reloaded. In that case chrome.storage itself is
  // undefined, rather than a storage call rejecting with the usual message.
  _area(name) {
    const area = globalThis.chrome?.storage?.[name];
    if (!area) throw new Error('Extension context invalidated. Reload this tab.');
    return area;
  },

  async getGroupMap() {
    const data = await this._area('local').get('groupMap');
    return data.groupMap || {};
  },

  setGroupMap(map) {
    this._queue = this._queue.then(async () => {
      await this._area('local').set({ groupMap: map });
    }).catch((err) => {
      // Reset queue on error so subsequent mutations can proceed
      this._queue = Promise.resolve();
      throw err;
    });
    return this._queue;
  },
};
