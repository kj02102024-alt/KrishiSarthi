import test from 'node:test';
import assert from 'node:assert/strict';
import { apiRequest, queryString, maskedPhone } from '../public/js/api.js';

test('queryString includes filters and omits blank values', () => {
  assert.equal(queryString({ search: 'red onion', page: 2, location: '', maxPrice: 0 }), '?search=red+onion&page=2&maxPrice=0');
});

test('apiRequest sends cookies and JSON and returns real server payload', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/api/example');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.equal(options.body, JSON.stringify({ quantity: 2 }));
    return new Response(JSON.stringify({ success: true, value: 9 }), { status: 201, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const result = await apiRequest('/api/example', { method: 'POST', body: { quantity: 2 } });
    assert.equal(result.value, 9);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('apiRequest rejects HTTP and network failures without local success fallback', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ success: false, error: { code: 'CAPACITY_FULL', message: 'Route is full' } }), { status: 409, headers: { 'Content-Type': 'application/json' } });
    await assert.rejects(apiRequest('/api/logistics/join', { method: 'POST', body: {} }), error => error.status === 409 && error.code === 'CAPACITY_FULL');
    globalThis.fetch = async () => { throw new TypeError('offline'); };
    await assert.rejects(apiRequest('/api/orders'), error => error.status === 0 && error.isNetworkError === true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('maskedPhone never returns a complete ten digit number', () => {
  assert.equal(maskedPhone('9876543210'), '••••••3210');
  assert.equal(maskedPhone(''), '');
});
