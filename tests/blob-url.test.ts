import assert from 'node:assert/strict';
import test from 'node:test';
import { isOwnBlobUrl, isProfileImageUrl } from '../src/lib/blob-url';

const HOST = 'https://4ipmgcqyzk6ysqa7.public.blob.vercel-storage.com';

test('우리 저장소의 정해진 폴더에 있는 파일만 받는다', () => {
  assert.equal(isOwnBlobUrl(`${HOST}/hospital-docs/1.pdf`, ['hospital-docs']), true);
  assert.equal(isOwnBlobUrl(`${HOST}/images/1.png`, ['hospital-docs']), false);
  assert.equal(isOwnBlobUrl(`${HOST}/images/1.png`), true);
  assert.equal(isOwnBlobUrl(`${HOST}/hospital-docs/../images/1.png`, ['hospital-docs']), false);
});

test('바깥 사이트이거나 우리 주소처럼 꾸민 값은 받지 않는다', () => {
  for (const value of [
    'https://evil.example/hospital-docs/1.pdf',
    `${HOST}.evil.example/hospital-docs/1.pdf`,
    'https://other.public.blob.vercel-storage.com/hospital-docs/1.pdf',
    `${HOST.replace('https', 'http')}/hospital-docs/1.pdf`,
    `${HOST}:8443/hospital-docs/1.pdf`,
    `${HOST.replace('https://', 'https://user:pw@')}/hospital-docs/1.pdf`,
    `${HOST}@evil.example/hospital-docs/1.pdf`,
    `${HOST}\\@evil.example/hospital-docs/1.pdf`,
    ` ${HOST}/hospital-docs/1.pdf`,
    `${HOST}/hospital-docs/1.pdf\n`,
    '/api/live-questions', 'javascript:alert(1)', 'data:image/png;base64,AA', '', null, undefined, 1, {},
  ]) assert.equal(isOwnBlobUrl(value, ['hospital-docs']), false, String(value));
});

test('프로필 사진은 기본 그림이나 프로필로 올린 사진만', () => {
  for (const value of ['', '/profile-avatars/avatar-01.png', `${HOST}/profile-images/1-a.jpg`, `${HOST}/images/1.png`]) assert.equal(isProfileImageUrl(value), true, value);
  for (const value of ['blob:https://my-doc.co.kr/1', 'https://evil.example/p.png', `${HOST}/hospital-docs/1.png`, '/profile-avatars/../api/me', '//evil.example/p.png', '/api/me']) assert.equal(isProfileImageUrl(value), false, value);
});

test('토큰이 가리키는 저장소가 있으면 그 저장소만 받는다', () => {
  const previous = process.env.BLOB_READ_WRITE_TOKEN;
  process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_PreviewStore_x';
  try {
    assert.equal(isOwnBlobUrl('https://previewstore.public.blob.vercel-storage.com/images/1.png'), true);
    assert.equal(isOwnBlobUrl(`${HOST}/images/1.png`), false);
  } finally {
    if (previous === undefined) delete process.env.BLOB_READ_WRITE_TOKEN; else process.env.BLOB_READ_WRITE_TOKEN = previous;
  }
});
