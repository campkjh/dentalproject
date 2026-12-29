// Keep past records in personal history. Only subsequent submissions join the new public feed.
export const REVIEW_START = '2026-12-29T06:09:33.000Z';
export function reviewStats(rows: {rating:number}[]) {
  return {reviewCount: rows.length, rating: rows.length ? rows.reduce((sum,r)=>sum+r.rating,0)/rows.length : 0};
}
