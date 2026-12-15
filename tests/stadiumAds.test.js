import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AD_SETS, AD_GAP, adOrder } from '../src/render/stadium.js';
import { CONFIG } from '../src/config.js';

// The two rings as stadium.js lays them: [radius, board length, seed].
const RINGS = { perimeter: [CONFIG.field.boundaryRadius + CONFIG.field.boardsOffset, 5, 7], ribbon: [97.3, 6, 23] };
const boards = (r, len) => Math.round((2 * Math.PI * r) / len);

test('sixteen different invented sponsors a ring, few of them cricket words', () => {
  for (const set of AD_SETS) {
    assert.equal(set.length, 16);
    assert.equal(new Set(set.map((a) => a[0])).size, 16);
    assert.equal(new Set(set.map((a) => a[5])).size, 16);
  }
  const CRICKET = /\b(BALL|WICKET|LENGTH|MAIDEN|BOUNDARY|OVER|GULLY|HOWZAT|THIRD MAN|NIGHTWATCH|LONG ON|COVER|SILLY|OVERARM|FOLLOW-ON)\b/;
  const terms = AD_SETS.flat().filter((a) => CRICKET.test(a[5]));
  assert.ok(terms.length <= 4, `cricket words on the boards: ${terms.map((a) => a[5]).join(', ')}`);
});

// From the crease a stand's ribbon is at most ~13 boards and the perimeter in front of it ~11.
test('a name comes back no sooner than AD_GAP + 1 boards on, round the whole ring', () => {
  assert.ok(AD_GAP >= 11);
  for (const [name, [r, len, seed]] of Object.entries(RINGS)) {
    const n = boards(r, len), order = adOrder(n, seed);
    assert.equal(order.length, n);
    for (let k = 0; k < n; k++) for (let d = 1; d <= AD_GAP; d++) assert.notEqual(order[k], order[(k + d) % n], `${name}: board ${k} and ${(k + d) % n}`);
    // every ad is used, about equally
    const count = new Array(16).fill(0); order.forEach((a) => count[a]++);
    assert.ok(Math.min(...count) >= Math.floor(n / 16) - 2, `${name}: ${count}`);
  }
});

test('no fixed cycle: the order in which the names come round keeps changing', () => {
  const n = boards(...RINGS.ribbon.slice(0, 2)), order = adOrder(n, RINGS.ribbon[2]);
  const runs = new Set();
  for (let k = 0; k + 3 <= n; k++) runs.add(order.slice(k, k + 3).join(','));
  assert.ok(runs.size > n * 0.85, `${runs.size} different runs of three in ${n} boards`);
});

test('the slide (every ad on by one inside its row of four) keeps the gap', () => {
  const n = boards(...RINGS.ribbon.slice(0, 2)), order = adOrder(n, RINGS.ribbon[2]);
  for (let shift = 0; shift < 4; shift++) {
    const shown = order.map((i) => Math.floor(i / 4) * 4 + ((i % 4) + shift) % 4);
    for (let k = 0; k < n; k++) for (let d = 1; d <= AD_GAP; d++) assert.notEqual(shown[k], shown[(k + d) % n]);
  }
});
