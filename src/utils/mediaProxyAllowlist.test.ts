import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedMediaContentType,
  validateAllowedPamperoMediaUrl,
} from './mediaProxyAllowlist';

test('accepts valid Pampero Firebase Storage and GCS image URLs', () => {
  const fbUrl =
    'https://firebasestorage.googleapis.com/v0/b/pampero-catalogo.firebasestorage.app/o/products%2F111105000%2Ffoto.png?alt=media&token=abc-123';
  assert.equal(validateAllowedPamperoMediaUrl(fbUrl), fbUrl);

  const legacyBucketUrl =
    'https://firebasestorage.googleapis.com/v0/b/pampero-catalogo.appspot.com/o/products%2F123.jpg?alt=media';
  assert.equal(validateAllowedPamperoMediaUrl(legacyBucketUrl), legacyBucketUrl);

  const gcsUrl =
    'https://storage.googleapis.com/pampero-catalogo.firebasestorage.app/products/111105000/foto.png';
  assert.equal(validateAllowedPamperoMediaUrl(gcsUrl), gcsUrl);
});

test('rejects non-Pampero buckets, arbitrary hosts, internal IPs, non-HTTPS, and traversal', () => {
  const blocked = [
    'http://firebasestorage.googleapis.com/v0/b/pampero-catalogo.firebasestorage.app/o/a.png',
    'https://firebasestorage.googleapis.com/v0/b/other-project.firebasestorage.app/o/a.png',
    'https://firebasestorage.googleapis.com/v0/b/pampero-catalogo.firebasestorage.app/o/',
    'https://169.254.169.254/latest/meta-data/',
    'https://127.0.0.1/secret',
    'https://localhost:3000/api/health',
    'https://evil.example.com/image.png',
    'https://user:pass@firebasestorage.googleapis.com/v0/b/pampero-catalogo.firebasestorage.app/o/a.png',
    'https://firebasestorage.googleapis.com:8443/v0/b/pampero-catalogo.firebasestorage.app/o/a.png',
    'https://firebasestorage.googleapis.com/v0/b/pampero-catalogo.firebasestorage.app/o/..%2F..%2Fetc/passwd',
    'javascript:alert(1)',
    '',
  ];

  blocked.forEach((candidate) => {
    assert.equal(
      validateAllowedPamperoMediaUrl(candidate),
      null,
      `Expected blocked URL to be rejected: ${candidate}`
    );
  });
});

test('allows only image, PDF, and binary content types', () => {
  assert.equal(isAllowedMediaContentType('image/png'), true);
  assert.equal(isAllowedMediaContentType('image/jpeg; charset=utf-8'), true);
  assert.equal(isAllowedMediaContentType('application/pdf'), true);
  assert.equal(isAllowedMediaContentType('application/octet-stream'), true);
  assert.equal(isAllowedMediaContentType('text/html; charset=utf-8'), false);
  assert.equal(isAllowedMediaContentType('application/javascript'), false);
  assert.equal(isAllowedMediaContentType(''), false);
});
