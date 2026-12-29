import assert from 'node:assert/strict';
import test from 'node:test';
import { publicListing } from '../src/lib/showcase';
import { identityReturnAction } from '../src/lib/identity-shared';
import { guides } from '../src/lib/product-guides';

test('all example details, card totals and average scores use exactly the visible rows',()=>{
  const data = publicListing([],[],[]);
  assert.equal(data.products.length,16);
  assert.equal(new Set(data.reviews.map(r=>r.id)).size,data.reviews.length);
  for (const product of data.products) {
    const reviews = data.reviews.filter(r=>r.productId===product.id);
    assert(guides[product.id.slice(8)]);
    assert(reviews.length>=2);
    assert.equal(product.reviewCount,reviews.length);
    assert.equal(product.rating,reviews.reduce((sum,r)=>sum+r.rating,0)/reviews.length);
    assert(reviews.every(r=>r.authorName.includes('예시')));
  }
  for(const h of data.hospitals) assert.equal(h.reviewCount,data.reviews.filter(r=>r.hospitalId===h.id).length);
});
test('back navigation resumes only a server-confirmed identity, never an OTP',()=>{
  const id = 'idv'+'a'.repeat(32);
  assert.equal(identityReturnAction({loggedIn:true,verified:true},null,false),'complete');
  assert.equal(identityReturnAction({loggedIn:true,verified:true},id,true),'complete');
  assert.equal(identityReturnAction({loggedIn:true,verified:false},id,false),'confirm');
  assert.equal(identityReturnAction({loggedIn:false,verified:true},id,false),'signed_out');
  assert.equal(identityReturnAction(null,id,false),'confirm');
  assert.equal(identityReturnAction(null,null,false),'unavailable');
  assert.equal(identityReturnAction({loggedIn:true},id,true),'cancelled');
  assert.equal(identityReturnAction({loggedIn:true},'123456',false),'idle');
});
