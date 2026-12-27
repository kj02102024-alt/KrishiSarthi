import test from 'node:test';
import assert from 'node:assert/strict';
import { SUPPORTED_LANGUAGES, createTranslator } from '../public/js/i18n.js';

test('all nine required languages are supported', () => {
  assert.deepEqual(Object.keys(SUPPORTED_LANGUAGES), ['en', 'hi', 'pb', 'mr', 'gu', 'bn', 'te', 'ta', 'kn']);
});

test('translator uses selected language and interpolates values', () => {
  const t = createTranslator('hi');
  assert.equal(t('nav_dashboard'), 'डैशबोर्ड');
  assert.equal(t('items_count', { count: 4 }).includes('4'), true);
});

test('translator falls back to English then key without altering user data', () => {
  const t = createTranslator('ta');
  assert.equal(t('definitely_missing_key'), 'definitely_missing_key');
  assert.equal(t('definitely_missing_key', {}, 'Fallback text'), 'Fallback text');
  assert.equal(t('quick_actions'), 'விரைவு செயல்கள்');
  const crop = 'சிறப்பு தக்காளி <script>';
  assert.equal(t('crop_value', { value: crop }), crop);
});

test('every language has a defined fallback and translated order/logistics statuses', () => {
  const english = createTranslator('en');
  for (const language of Object.keys(SUPPORTED_LANGUAGES)) {
    const t = createTranslator(language);
    for (const key of english.keys()) {
      assert.equal(typeof t(key), 'string', `${language} has no usable fallback for ${key}`);
      assert.ok(t(key).length > 0, `${language} has an empty fallback for ${key}`);
    }
    for (const key of english.keys().filter(key => key.startsWith('status_'))) {
      assert.notEqual(t(key), key, `${language} is missing status ${key}`);
    }
  }
});
