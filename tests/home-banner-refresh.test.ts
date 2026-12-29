import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import test from 'node:test';
import {defaultHomeBanners,normalizeHomeBanner} from '../src/lib/home-banners';

test('all seven home slides use the new photographs including existing default database rows',()=>{
  assert.equal(new Set(defaultHomeBanners.map(b=>b.imageUrl)).size,7);
  for(const banner of defaultHomeBanners) {
    assert(existsSync('public'+banner.imageUrl));
    const old = banner.imageUrl.replace('-v2.webp','.jpg');
    const row=normalizeHomeBanner({id:banner.id,image_url:old,mobile_image_url:old});
    assert.equal(row.imageUrl,banner.imageUrl);
    assert.equal(row.mobileImageUrl,banner.imageUrl);
    assert.equal(normalizeHomeBanner({...banner,imageUrl:'/custom.jpg'}).imageUrl,'/custom.jpg');
  }
});
