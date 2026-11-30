// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveKey } from '../../web/timeline/keys.js';

test('the shortcut table', () => {
  assert.equal(resolveKey({ key: ' ' }), 'toggle');
  assert.equal(resolveKey({ key: 'ArrowLeft' }), 'prev');
  assert.equal(resolveKey({ key: 'ArrowRight' }), 'next');
  assert.equal(resolveKey({ key: 'ArrowLeft', shiftKey: true }), 'back30');
  assert.equal(resolveKey({ key: 'ArrowRight', shiftKey: true }), 'forward30');
  assert.equal(resolveKey({ key: 'Home' }), 'start');
  assert.equal(resolveKey({ key: 'End' }), 'end');
  for (const key of ['ArrowUp', '+', '=']) assert.equal(resolveKey({ key }), 'faster');
  for (const key of ['ArrowDown', '-', '_']) assert.equal(resolveKey({ key }), 'slower');
  assert.equal(resolveKey({ key: 'm' }), 'mute');
  assert.equal(resolveKey({ key: 'P' }), 'postcard');
  assert.equal(resolveKey({ key: 'f' }), 'fullscreen');
  assert.equal(resolveKey({ key: '?', shiftKey: true }), 'help');
  assert.equal(resolveKey({ key: 'Escape' }), 'escape');
  assert.equal(resolveKey({ key: 'q' }), null);
});

test('browser and system shortcuts are left alone', () => {
  assert.equal(resolveKey({ key: 'p', metaKey: true }), null);
  assert.equal(resolveKey({ key: 'f', ctrlKey: true }), null);
  assert.equal(resolveKey({ key: 'ArrowLeft', altKey: true }), null);
  assert.equal(resolveKey({ key: '-', metaKey: true }), null);
});
