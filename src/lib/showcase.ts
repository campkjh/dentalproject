import { eventPhotos } from './event-art';
import { reviewStats, REVIEW_START } from './review-window';
import type { Hospital, Product, Post, Review } from '@/types';
import { catalog } from './preview-catalog';
import { conversations } from './preview-feed';

// Only retire the old public examples. Never change database records or suppress future products.
export const retired = new Set([
  '9e98f9cf-c87f-4c93-9d15-76ec1562fabb',
  '1246d59b-48fa-4e2f-ba08-421c8214011a', '27df80a2-2229-4abe-9d3f-770bfaa58672',
  'c6966441-c696-6441-c696-6441c6966441', 'c6966443-c696-6443-c696-6443c6966443',
  'c6966442-c696-6442-c696-6442c6966442', 'c6966444-c696-6444-c696-6444c6966444',
  'c6966445-c696-6445-c696-6445c6966445', 'c6966446-c696-6446-c696-6446c6966446',
  '1e1820ba-07ba-4f4f-b6ab-a3e5bf2954e9', '8da93f52-004e-4583-8279-10a35413d84f',
  '2023254e-10c0-45b4-9931-b95f91332897',
  '9d956589-f408-4470-882d-4499a78ca9e7',
]);
const testId = '4c7affe9-3d82-4e77-8b04-17ebfefff99f';
const testHospital = 'e6c62f66-ff5e-4c28-8255-8d047dbbe9de';
const plasticHospital = '5a11230e-48b4-4c98-88b6-bec13348ab13';
const legacyHospitals = new Set(['h1','h2','h3','h4','21fca7aa-9341-4f6e-beb7-ae3c98cdf905']);

function present(p: Product): Product {
  if (p.id !== testId || p.hospitalId !== testHospital || p.price !== 200) return p;
  const imageUrl = '/images/local-preview/service5.webp';
  return { ...p, title: '건강검진 예약 · 결제 테스트', imageUrl, imageUrls: [imageUrl],
    detailImageUrl: undefined, detailImageUrls: [], originalPrice: undefined, discount: undefined,
    description: '테스트병원 예약과 결제 과정을 확인하는 상품입니다. 실제 검진은 제공되지 않습니다. 결제 승인 시 200원이 청구될 수 있습니다.',
    tags: ['결제 테스트', '건강검진'] };
}

export function publicListing(hospitals: Hospital[], products: Product[], reviews: Review[]) {
  const active = products.filter(p => !retired.has(p.id)).map(present);
  const visible = hospitals.filter(h => !legacyHospitals.has(h.id) || active.some(p => p.hospitalId === h.id))
    .map(h => {
      const index = h.id === testHospital ? 5 : h.id === plasticHospital ? 7 : undefined;
      return index === undefined ? h : { ...h, coverImages: ['/images/local-preview/clinic'+index+'.webp'], tags: [...h.tags, '예시 이미지'] };
    });
  const samples = catalog.products.filter(p => p.id !== 'preview-service5').map(p => ({
    ...p, hospitalName: p.hospitalName+' (예시)',
  }));
  const feed = [
    ...reviews.filter(r => (r.createdAt ?? '') >= REVIEW_START && active.some(p => p.id === r.productId)),
    ...catalog.reviews.map(r=>({...r,authorName:r.authorName+' · 예시'})),
  ];
  const clinics = [...visible,...catalog.hospitals.map(h => ({...h, name: h.name+' (예시)'}))];
  return {
    products: [...active,...samples].map(eventPhotos).map(p=>({...p,...reviewStats(feed.filter(r=>r.productId===p.id))})),
    hospitals: clinics.map(h=>({...h,...reviewStats(feed.filter(r=>r.hospitalId===h.id))})),
    reviews: feed,
  };
}

export function publicFeed(posts: Post[], limit: number) {
  const current = posts.filter(p => p.boardType !== 'question' || Date.parse(p.createdAt ?? p.date) >= Date.parse('2026-12-29T05:56:56Z'));
  return [...current, ...conversations.map(c => c.post)].slice(0, limit);
}
