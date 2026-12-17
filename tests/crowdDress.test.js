import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupHash, teamOf, kitWear, NBANNERS } from '../src/render/crowd.js';

function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// A row of seats as stadium.js lays them: 0.5 m apart round a 90 m radius.
const row = (n, r = 90, rowNo = 3, block = 40) => Array.from({ length: n }, (_, k) => { const a = 1.2 + (k * 0.5) / r; return { x: Math.sin(a) * r, z: Math.cos(a) * r, row: rowNo, block }; });

test('a party of neighbours shares its numbers; the next party along does not', () => {
  const seats = row(400), keys = seats.map((s) => groupHash(s, 7)[0]);
  // runs of equal values about four seats long (2.1 m), never one seat
  let runs = 1, len = 0, lens = [];
  for (let i = 1; i < keys.length; i++) { len++; if (keys[i] !== keys[i - 1]) { runs++; lens.push(len); len = 0; } }
  const mean = keys.length / runs;
  assert.ok(mean > 3 && mean < 5.5, `mean party ${mean}`);
  assert.ok(Math.min(...lens.slice(1)) >= 3, 'no party of one or two seats inside a row');
  for (const v of keys) assert.ok(v >= 0 && v < 1);
  // the row behind is a different set of parties
  const behind = row(400, 90.85, 4).map((s) => groupHash(s, 7)[0]);
  const same = keys.filter((v, i) => v === behind[i]).length;
  assert.ok(same < 20);
});

test('a block keeps its shares, but its colours come in clumps', () => {
  const r = mulberry(3), seats = row(4000), home = 0.5, away = 0.2;
  const teams = seats.map((s) => teamOf(home, away, groupHash(s, 1)[0], r(), r()));
  const share = (t) => teams.filter((v) => v === t).length / teams.length;
  assert.ok(Math.abs(share(1) - home) < 0.05, `home ${share(1)}`);
  assert.ok(Math.abs(share(2) - away) < 0.05, `away ${share(2)}`);
  // neighbours agree far more often than chance (0.5^2 + 0.2^2 + 0.3^2 = 0.38)
  let agree = 0;
  for (let i = 1; i < teams.length; i++) if (teams[i] === teams[i - 1]) agree++;
  assert.ok(agree / (teams.length - 1) > 0.55, `neighbours agree ${agree / (teams.length - 1)}`);
});

test('team fans: a share in the shirt (a keen party more), the rest in the colours or not', () => {
  const r = mulberry(9), N = 20000;
  const count = (p, g) => { const c = { kit: 0, alt: 0, tee: 0, casual: 0 }; for (let i = 0; i < N; i++) c[kitWear(p, g, r(), r())]++; return c; };
  const mid = count(0.42, 0.5), keen = count(0.42, 0.95), cool = count(0.42, 0.05);
  const shirt = (c) => (c.kit + c.alt) / N;
  assert.ok(Math.abs(shirt(mid) - 0.42) < 0.02);
  assert.ok(shirt(keen) > 0.6 && shirt(cool) < 0.25, `${shirt(keen)} ${shirt(cool)}`);
  assert.ok(mid.alt > 0.15 * (mid.kit + mid.alt) && mid.alt < 0.3 * (mid.kit + mid.alt), 'some in an older or change shirt');
  assert.ok(mid.tee > 0.3 * (mid.tee + mid.casual) && mid.tee < 0.5 * (mid.tee + mid.casual), 'some in a plain top in the colours');
  assert.ok(shirt(count(0.82, 0.5)) > 0.78, 'the ultras mostly in shirts');
});

test('five banner designs fit the specials column (rows 7-11)', () => {
  assert.equal(NBANNERS, 5);
});
