import type { Product } from '@/types';
import { guides } from '@/lib/product-guides';

export default function ProductGuide({ product }: { product: Product }) {
  const test = product.id === '4c7affe9-3d82-4e77-8b04-17ebfefff99f';
  const guide = guides[product.id.replace(/^preview-/, '')];
  if (!guide && !test) return null;
  const [intro, audience, note, image] = test ? [
    '예약 시간을 고르고 결제 화면에서 금액을 확인하는 테스트 상품입니다. 실제 건강검진이나 진료는 제공하지 않습니다.',
    '테스트병원 내과의 예약과 결제 연동을 확인하는 담당자',
    '화면만 확인하려면 최종 승인 전에 멈춰 주세요. 결제를 승인하면 200원이 청구될 수 있습니다. 결제 후에는 예약내역에서 결제 상태와 취소 가능 여부를 확인하세요.', 'clinic5',
  ] : guide;
  const steps = test ? ['테스트병원 내과 선택', '방문 날짜와 시간 선택', '결제 금액 200원 확인', '승인 후 예약내역 확인'] : product.description?.split(' · ') ?? [];
  return <section className="mb-6 text-[#191F28]">
    <div className="overflow-hidden rounded-[24px] bg-[#F3F6FA]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={'/images/local-preview/'+image+'.webp'} alt={product.title+' 안내용 예시 이미지'} loading="lazy" className="aspect-[5/3] w-full object-cover" />
      <div className="p-5">
        <p className="text-[13px] font-bold text-[#325FC0]">{test ? '결제 테스트 전용' : '예시 상품 · '+product.subCategory}</p>
        <h3 className="mt-1 text-[22px] font-bold leading-snug">{product.title}</h3>
        <p className="mt-3 text-[16px] leading-7 text-[#384456]">{intro}</p>
      </div>
    </div>
    <h3 className="mt-8 text-[19px] font-bold">{test ? '테스트 대상' : '이런 분께 추천해요'}</h3>
    <p className="mt-2 leading-7 text-[#4E5968]">{audience}</p>
    <h3 className="mt-8 text-[19px] font-bold">{test ? '예약과 결제 순서' : '진행 순서와 포함 항목'}</h3>
    <ol className="mt-4 space-y-3">{steps.map((step,i) => <li key={step} className="flex items-center gap-3 font-medium">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EAF2FF] text-sm font-bold text-[#2359AD]">{i+1}</span>{step}
    </li>)}</ol>
    <aside className="mt-7 rounded-2xl bg-[#FFF6E8] p-5 text-[15px] leading-6 text-[#66462A]">
      <h3 className="mb-1 font-bold">{test ? '승인 전 확인해 주세요' : '상담 전 확인해 주세요'}</h3>
      {note}
      {!test && <p className="mt-2">개인에 따라 진행 여부와 주의사항이 달라집니다. 예상되는 부작용과 추가 비용은 진료 전에 의료진에게 확인하세요.</p>}
    </aside>
  </section>;
}
