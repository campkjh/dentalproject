import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeProductImageUrl, resolveHospitalImageUrl } from '../src/lib/images';
import { normalizeHospital } from '../src/lib/api/normalize';

const DEFAULT = '/partner-template/nav-hospital.svg';

test('파일이 없는 예전 예시 병원 사진은 사진이 없는 것으로 본다', () => {
  for (const url of ['/images/hospital1.jpg', 'images/hospital1.jpg', '/images/hospital_h2.jpg', '/images/hospital_1.jpg']) {
    assert.equal(normalizeProductImageUrl(url), undefined, url);
    assert.equal(resolveHospitalImageUrl({ cover_images: [url] }), DEFAULT, url);
  }
  assert.deepEqual(normalizeHospital({ id: 'h', name: '병원', cover_images: ['/images/hospital1.jpg', 'https://example.com/a.jpg'] }).coverImages, ['https://example.com/a.jpg']);
});

test('실제로 있는 사진은 그대로 쓴다', () => {
  for (const url of ['/images/hospital-cta.png', 'https://example.com/images/hospital1.jpg', '/images/etc_1620284296.jpg']) {
    assert.equal(normalizeProductImageUrl(url), url);
  }
  assert.equal(resolveHospitalImageUrl({ cover_images: ['/images/hospital1.jpg', 'https://example.com/a.jpg'] }), 'https://example.com/a.jpg');
  assert.equal(resolveHospitalImageUrl({ logo_url: '/images/hospital1.jpg', cover_images: ['https://example.com/a.jpg'] }), 'https://example.com/a.jpg');
});
