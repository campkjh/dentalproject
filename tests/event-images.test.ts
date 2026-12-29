import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import test from 'node:test';
import { publicListing } from '../src/lib/showcase';
import { catalog } from '../src/lib/preview-catalog';
import { eventArt } from '../src/lib/event-art';

test('17 event banners: matching photos and test payment identity',()=>{
  const paid={ ...catalog.products[5],id:'4c7affe9-3d82-4e77-8b04-17ebfefff99f',hospitalId:'e6c62f66-ff5e-4c28-8255-8d047dbbe9de',price:200};
  const {products}=publicListing([], [paid], []);
  assert.equal(products.length,17);
  assert.equal(products[0].id,paid.id);
  assert.equal(products[0].price,200);
  assert.equal(products[0].hospitalId,paid.hospitalId);
  const photos=new Set<string>();
  for(const p of products) {
    const a=eventArt(p.id);
    assert(a);
    assert.equal(p.imageUrl,a.cover);
    assert.deepEqual(p.imageUrls,[a.cover,a.detail,a.original]);
    for(const path of p.imageUrls!) assert(existsSync('public'+path),path);
    photos.add(a.cover);
    photos.add(a.detail);
  }
  assert.equal(photos.size,34);
  assert.equal(eventArt('unrelated'),null);
});
