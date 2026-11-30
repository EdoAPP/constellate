// @ts-check
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { describePath, validateHistory } from '../../web/core/history.js';

test('describePath splits top, dir and extension', () => {
  assert.deepEqual(describePath('README.md'), { top: '.', dir: '.', ext: 'md' });
  assert.deepEqual(describePath('apps/api/src/Main.TS'), { top: 'apps', dir: 'apps/api/src', ext: 'ts' });
  assert.deepEqual(describePath('.env'), { top: '.', dir: '.', ext: '' });
  assert.deepEqual(describePath('docker/Dockerfile'), { top: 'docker', dir: 'docker', ext: '' });
});

test('the demo fixture satisfies the contract', async () => {
  const demo = JSON.parse(await readFile(new URL('../../web/fixtures/demo.json', import.meta.url), 'utf8'));
  assert.deepEqual(validateHistory(demo), []);
});

test('validateHistory rejects emails, unsorted commits and stray rename sources', async () => {
  const demo = JSON.parse(await readFile(new URL('../../web/fixtures/demo.json', import.meta.url), 'utf8'));
  demo.authors[0].name = 'someone@example.com';
  [demo.commits[1].at, demo.commits[2].at] = [demo.commits[2].at + 1, demo.commits[1].at];
  demo.commits[3].changes[0].from = 0;
  demo.commits[3].changes[0].kind = 'M';
  const problems = validateHistory(demo);
  assert.equal(problems.length, 3, problems.join('\n'));
});
