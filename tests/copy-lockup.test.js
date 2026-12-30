// Other people's playlists can arrive as lockupViewModel items, with no
// setVideoId. They cannot be reordered, but they can be copied. Shapes follow a
// live course playlist response (2026-12-30); ids and titles are made up.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadGlobal } from './helpers/load-global.js';

const lockup = (id, type = 'LOCKUP_CONTENT_TYPE_VIDEO') => ({
  lockupViewModel: {
    contentId: id,
    contentType: type,
    metadata: { lockupMetadataViewModel: { title: { content: `Lesson ${id}` } } },
  },
});
const more = (token) => ({
  continuationItemViewModel: {
    continuationCommand: { innertubeCommand: { continuationCommand: { token } } },
  },
});
const firstPage = (items) => ({
  contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: {
    contents: [{ itemSectionRenderer: { contents: items } }],
  } } } }] } },
  sidebar: { recommendations: [lockup('unrelated')] },
});
const nextPage = (items) => ({
  onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: items } }],
});

function load(responses) {
  const innertube = loadGlobal('content/innertube.js', 'WLInnerTube', {});
  innertube.call = async (_endpoint, body) => responses[body.continuation || body.browseId];
  return loadGlobal('content/playlist.js', 'WLPlaylist', { WLInnerTube: innertube });
}

const course = {
  VLPLcourse: firstPage([lockup('one'), lockup('two'), lockup('list', 'LOCKUP_CONTENT_TYPE_PLAYLIST'), more('t2')]),
  t2: nextPage([lockup('three')]),
};

describe('reading a playlist to copy it', () => {
  it('reads lockup items in order, across pages, ignoring anything outside the list', async () => {
    const videos = await load(course).readForCopy('PLcourse');
    assert.deepEqual([...videos].map(v => [v.id, v.title]),
      [['one', 'Lesson one'], ['two', 'Lesson two'], ['three', 'Lesson three']]);
  });

  it('keeps lockup items out of read(), which sorting and removal rely on', async () => {
    assert.equal((await load(course).read('PLcourse')).length, 0);
  });

  it('still reads the playlistVideoRenderer format', async () => {
    const playlist = load({ VLPLown: firstPage([{ playlistVideoRenderer: {
      videoId: 'v1', setVideoId: 's1', title: { runs: [{ text: 'Mine' }] },
    } }]) });
    const videos = await playlist.readForCopy('PLown');
    assert.deepEqual([...videos].map(v => [v.id, v.setVideoId]), [['v1', 's1']]);
  });

  it('names a destination from playlist metadata when the header has no title', async () => {
    const playlist = load({ VLPLmine: {
      header: { pageHeaderRenderer: {} },
      sidebar: { playlistSidebarRenderer: { items: [{ playlistSidebarPrimaryInfoRenderer: {
        badges: [{ metadataBadgeRenderer: { label: 'Private' } }],
      } }] } },
      metadata: { playlistMetadataRenderer: { title: 'My course' } },
    } });
    assert.equal((await playlist.privateTarget('PLmine')).title, 'My course');
  });
});
