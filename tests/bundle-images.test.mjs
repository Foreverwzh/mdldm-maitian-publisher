import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, PLATFORMS } from '../lib/bundle.js';

test('PLATFORMS defines all 10 platforms with image capabilities', () => {
  for (const id of ['bilibili', 'xhs', 'douyin', 'channels', 'kuaishou', 'youtube', 'x', 'instagram', 'threads', 'tiktok']) {
    assert.ok(PLATFORMS[id], `missing spec for ${id}`);
  }
  assert.equal(PLATFORMS.instagram.supportsImages, true);
  assert.equal(PLATFORMS.instagram.maxImages, 10);
  assert.equal(PLATFORMS.xhs.supportsImages, true);
  assert.equal(PLATFORMS.x.maxImages, 4);
  assert.equal(PLATFORMS.youtube.supportsImages, false);
});

test('validate accepts photo-carousel bundles without video and rejects unskipped video-only platforms', () => {
  const files = new Set(['图集/01.jpg', '图集/02.jpg', '图集/03.jpg', '图集/04.jpg', '图集/05.jpg']);
  const okBundle = {
    version: 1,
    id: 'photo_ok',
    name: 'Photo Pack',
    mediaType: 'images',
    video: null,
    images: [...files],
    covers: {},
    platforms: {
      instagram: { caption: 'CCD portrait #aiart', covers: [] },
      threads: { text: 'Threads portrait study', covers: [] },
      x: { text: 'Four frame study', covers: [] },
      xhs: { title: '胶片人像', body: '自然光测试', topics: ['人像'], covers: [] },
      douyin: { title: '胶片人像', body: '自然光测试', topics: ['人像'], covers: [] },
      youtube: { title: 'Skip me', desc: 'desc', tags: [], skip: '纯图文跳过' },
    },
  };
  const r = validate(okBundle, files);
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some(w => w.includes('X') && w.includes('最多 4 张')));

  const badBundle = {
    ...okBundle,
    platforms: {
      youtube: { title: 'No video', desc: 'desc', tags: [], covers: [] },
    },
  };
  const rBad = validate(badBundle, files);
  assert.ok(rBad.errors.some(e => e.includes('YouTube') && e.includes('暂不支持纯图文')));
});
