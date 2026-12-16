import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeIndianPhone, authFormPayload } from '../public/js/authService.js';

test('normalizeIndianPhone accepts only a valid Indian mobile number', () => {
  assert.equal(normalizeIndianPhone('+91 98765 43210'), '9876543210');
  assert.equal(normalizeIndianPhone('09876543210'), '9876543210');
  assert.equal(normalizeIndianPhone('12345'), '');
  assert.equal(normalizeIndianPhone('1234567890'), '');
});

test('authFormPayload trims profile fields and never invents a phone', () => {
  const payload = authFormPayload({ name: '  Asha Farmer ', phone: '+91 98765 43210', role: 'Farmer', language: 'hi', location: '  Sitapur  ' });
  assert.deepEqual(payload, { name: 'Asha Farmer', phone: '9876543210', role: 'Farmer', language: 'hi', location: 'Sitapur' });
  assert.throws(() => authFormPayload({ name: 'A', phone: '123', role: 'Farmer' }), /valid Indian mobile/);
});
