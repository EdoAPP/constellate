// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FAMILY, FAMILY_COUNT, SHADES, authorHue, authorRgb, familyOf, parseColor, shadeRgb } from '../../web/sky/palette.js';

test('extensions map to their colour families', () => {
  const expected = {
    ts: FAMILY.code,
    js: FAMILY.code,
    mjs: FAMILY.code,
    tsx: FAMILY.component,
    jsx: FAMILY.component,
    md: FAMILY.prose,
    mdx: FAMILY.prose,
    json: FAMILY.config,
    yaml: FAMILY.config,
    yml: FAMILY.config,
    toml: FAMILY.config,
    css: FAMILY.style,
    scss: FAMILY.style,
    sql: FAMILY.query,
    sh: FAMILY.script,
    py: FAMILY.script,
    svg: FAMILY.image,
    png: FAMILY.image,
    jpg: FAMILY.image,
    '': FAMILY.other,
    lock: FAMILY.other,
    proto: FAMILY.other,
    constructor: FAMILY.other,
    toString: FAMILY.other,
  };
  for (const [ext, family] of Object.entries(expected)) assert.equal(familyOf(ext), family, ext);
});

test('every family and shade is a valid colour', () => {
  for (let family = 0; family < FAMILY_COUNT; family++) {
    for (let shade = 0; shade < SHADES; shade++) {
      for (const channel of shadeRgb(family, shade)) assert.ok(Number.isInteger(channel) && channel >= 0 && channel <= 255);
    }
  }
});

test('author colours are stable, light enough for a night sky, and differ between names', () => {
  assert.deepEqual(authorRgb('Wren Calloway'), authorRgb('Wren Calloway'));
  assert.notEqual(authorHue('Wren Calloway'), authorHue('Ilse Marten'));
  for (const name of ['Wren Calloway', 'Ilse Marten', 'Teodor Vance', 'Nia Okafor', 'Rafe Lindqvist']) {
    const [r, g, b] = authorRgb(name);
    assert.ok(Math.max(r, g, b) > 180, `${name} is bright`);
  }
});

test('parses CSS colour tokens', () => {
  assert.deepEqual(parseColor('#e9c46a', [0, 0, 0]), [233, 196, 106]);
  assert.deepEqual(parseColor(' rgba(190, 205, 255, 0.07)', [0, 0, 0]), [190, 205, 255]);
  assert.deepEqual(parseColor('nonsense', [1, 2, 3]), [1, 2, 3]);
});
