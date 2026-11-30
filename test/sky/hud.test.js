// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDay, tickerSubject } from '../../web/sky/hud.js';

test('ticker subjects drop the PR suffix and merge boilerplate, and stay short', () => {
  assert.equal(tickerSubject('fix(api): guard retries (#42)', 42), 'fix(api): guard retries');
  assert.equal(tickerSubject('Merge pull request #7 from wren/ledger Ledger close', 7), 'Ledger close');
  assert.equal(tickerSubject('no pr here', null), 'no pr here');
  const long = tickerSubject('x'.repeat(120), null);
  assert.ok(long.length <= 64 && long.endsWith('…'));
});

test('days read like a chart legend, in UTC', () => {
  assert.equal(formatDay(Date.UTC(2024, 5, 24, 23, 30) / 1000), '24 Jun 2024');
});
