import assert from 'node:assert/strict';
import test from 'node:test';
import { generateActivationPin } from '../src/device-enrollment.js';

test('PIN has six digits and keeps leading zeros', () => {
  const fixed = { getRandomValues(a) { a[0] = 1234; return a; } };
  assert.equal(generateActivationPin(fixed), '001234');
});

test('rejects biased tail and accepts final draw', () => {
  const numbers = [0xffffffff, 999999];
  const fixed = { getRandomValues(a) { a[0] = numbers.shift(); return a; } };
  assert.equal(generateActivationPin(fixed), '999999');
  assert.equal(numbers.length, 0);
});

test('produces valid six-digit PINs using Web Crypto', () => {
  for (let n = 0; n < 128; n++) assert.match(generateActivationPin(), /^[0-9]{6}$/);
});
