import test from 'node:test';
import assert from 'node:assert/strict';
import { ASTRAS, ASTRA_KEYS, astraForCode, ASTRA_BY_ID } from '../src/combat/astras.js';

test('prototype exposes exactly three readable spell slots', () => {
  assert.equal(ASTRAS.length, 3);
  assert.equal(ASTRA_KEYS.length, 3);
  assert.deepEqual(ASTRAS.map((spell) => spell.name), ['Cinderfall', 'Galeweave', 'Mirage Ward']);
  assert.deepEqual(ASTRAS.map((spell) => spell.kind), ['burst', 'cone', 'ward']);
});

test('every spell has a distinct tactical role and valid resource tuning', () => {
  assert.equal(new Set(ASTRAS.map((spell) => spell.kind)).size, 3);
  for (const spell of ASTRAS) {
    assert.ok(spell.cost >= 0 && spell.cost <= 100);
    assert.ok(spell.cooldown > 0);
    assert.ok(spell.duration > 0);
    assert.ok(spell.lore.length > 15);
  }
  assert.equal(ASTRA_BY_ID.cinderfall, ASTRAS[0]);
  assert.equal(ASTRA_BY_ID.galeweave, ASTRAS[1]);
  assert.equal(ASTRA_BY_ID['mirage-ward'], ASTRAS[2]);
});

test('only the three documented keys resolve to spells', () => {
  for (let i = 0; i < ASTRA_KEYS.length; i++) assert.equal(astraForCode(ASTRA_KEYS[i]), ASTRAS[i]);
  assert.equal(astraForCode('Digit4'), null);
});
