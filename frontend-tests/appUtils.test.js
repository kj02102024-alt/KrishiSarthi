import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRoute, normalizeConfig, userInitials } from '../public/js/appUtils.js';

test('normalizeRoute supports legacy links and rejects unknown sections', () => {
  assert.equal(normalizeRoute('#/dashboard'), 'dashboard');
  assert.equal(normalizeRoute('#marketplace'), 'wholesale');
  assert.equal(normalizeRoute('#sec-orders'), 'orders');
  assert.equal(normalizeRoute('#sec-grouping'), 'logistics');
  assert.equal(normalizeRoute('javascript:alert(1)'), 'dashboard');
});

test('normalizeConfig handles direct and wrapped public configuration', () => {
  const config = normalizeConfig({ success: true, config: { demoAuthAllowed: true, firebaseConfig: { apiKey: 'public', projectId: 'demo', appId: 'web-app' }, integrations: { gemini: false } } });
  assert.equal(config.demoAuthAllowed, true);
  assert.equal(config.firebaseConfig.apiKey, 'public');
  assert.equal(config.integrations.gemini, false);
});

test('userInitials is Unicode-safe and bounded', () => {
  assert.equal(userInitials('Asha Verma'), 'AV');
  assert.equal(userInitials('किसान'), 'क');
  assert.equal(userInitials(''), 'KS');
});
