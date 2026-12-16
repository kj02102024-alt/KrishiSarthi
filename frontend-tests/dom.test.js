import test from 'node:test';
import assert from 'node:assert/strict';
import { safeImageUrl, recordId, isOwnedBy, statusKey } from '../public/js/dom.js';

test('safeImageUrl allows valid HTTPS crop images and rejects active content', () => {
  assert.equal(safeImageUrl('https://images.unsplash.com/photo-1'), 'https://images.unsplash.com/photo-1');
  assert.equal(safeImageUrl('javascript:alert(1)'), '');
  assert.equal(safeImageUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(safeImageUrl('/assets/logo.jpg'), '/assets/logo.jpg');
});

test('recordId and ownership handle Mongoose and DTO identifiers', () => {
  assert.equal(recordId({ _id: 'abc' }), 'abc');
  assert.equal(recordId({ id: 'xyz' }), 'xyz');
  assert.equal(isOwnedBy({ isOwner: true }, { id: 'u1' }), true);
  assert.equal(isOwnedBy({ ownerId: 'u1' }, { id: 'u1' }), true);
  assert.equal(isOwnedBy({ sellerId: 'u2' }, { id: 'u1' }), false);
});

test('statusKey maps backend labels to translation keys', () => {
  assert.equal(statusKey('Order Requested'), 'status_order_requested');
  assert.equal(statusKey('Ready for Dispatch'), 'status_ready_dispatch');
  assert.equal(statusKey('Loading Cargo'), 'status_loading');
  assert.equal(statusKey('Unknown'), 'status');
});
