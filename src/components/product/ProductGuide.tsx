'use client';
/* eslint-disable @next/next/no-img-element */
import { useId, useRef, useState, type CSSProperties } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import type { Product } from '@/types';
import { guides } from '@/lib/product-guides';
import { eventArt } from '@/lib/event-art';
import s from './event.module.css';

function palette(a: NonNullable<ReturnType<typeof eventArt>>) {
  return { '--ink':a.ink, '--tint':a.tint } as CSSProperties;
}

export function EventBanner({product}:{product:Product}) {
  const a = eventArt(product.id);
  if (!a) return null;
  return <span className={s.banner} style={palette(a)}>
    <img src={a.cover} alt={product.title} fetchPriority="high" />
    <span className={s.bannerCopy}>
      <small>{a.key === 'test' ? '결제 테스트 전용' : a.kicker}</small>
      <strong>{a.title}</strong>
      <span>{product.price.toLocaleString('ko-KR')}<b>원</b></span>
      <em>{a.key === 'test' ? '실제 결제 가능 · 검진 미제공' : '예시 상품 · '+a.extra}</em>
    </span>
  </span>;
}

export default function ProductGuide({ product }: { product: Product }) {
  const [open,setOpen] = useState(false);
  const anchor = useRef<HTMLElement>(null);
  const contentId = useId();
  const a = eventArt(product.id);
  if (!a) return null;
  const test = a.key === 'test';
  const [intro, audience, note] = test ? [
    '예약 시간을 고르고 결제 금액을 확인하는 테스트 상품입니다. 실제 건강검진이나 진료는 제공하지 않습니다.',
    '테스트병원 내과의 예약과 결제 연동을 확인하는 담당자',
    '최종 승인 시 실제로 200원이 청구될 수 있습니다. 승인 후에는 예약내역에서 결제 상태와 취소 가능 여부를 확인하세요.',
  ] : guides[a.key];
  const steps = test ? ['테스트병원 내과 선택', '방문 날짜와 시간 선택', '결제 금액 200원 확인', '승인 후 예약내역 확인'] : product.description?.split(' · ') ?? [];
  const amount = product.price.toLocaleString('ko-KR');
  return <section className={s.poster} style={palette(a)} ref={anchor} aria-label={product.title+' 이미지 상세 정보'}>
    <div className={s.hero}>
      <img src={a.cover} loading="lazy" alt={product.title+' 대표 이미지'} />
      <span className={s.brand}>MYDOC　/　{a.word}</span>
      <div className={s.headline}>
        <span>{a.kicker}</span>
        <h3>{a.title}</h3>
        <p>{test ? '테스트 전용 · 진료 미제공' : '예시 상품 · '+a.extra}</p>
      </div>
    </div>
    <div className={s.intro}>
      <div className={s.label}>{test ? '결제 전 안내' : product.subCategory+' 프로그램'}</div>
      <strong>{a.quantity}</strong>
      <p>{intro}</p>
    </div>
    <div id={contentId} hidden={!open}>
      {open && <>
        <div className={s.focus}>
          <img src={a.detail} alt={a.focus+' 설명용 예시 이미지'} loading="lazy"/>
          <div className={s.label}>01　 /　 {test ? '결제 확인' : '프로그램 특징'}</div>
          <h3>{a.focus}</h3><p>{a.explanation}</p>
        </div>
        <div className={s.audience}>
          <img src={a.original} alt="" loading="lazy"/>
          <div className={s.label}>02　 /　 {test ? '테스트 대상' : '이런 분께 추천해요'}</div>
          <h3>{audience}</h3>
        </div>
        <div className={s.steps}>
          <div className={s.label}>03　 /　 STEP BY STEP</div>
          <h3>{test ? '예약과 결제 순서' : '진행 순서와 포함 항목'}</h3>
          <ol>{steps.map((step,i)=><li key={step}><b>0{i+1}</b>{step}</li>)}</ol>
          <div className={s.fee}><span>{test ? '테스트 결제 금액' : '예시 가격'}<small>{a.extra}</small></span><strong>{amount}원</strong></div>
        </div>
        <div className={s.note}>
          <div className={s.label}>04　 /　 CHECK LIST</div>
          <h3>{test ? '승인 전 확인해 주세요' : '상담 전 확인해 주세요'}</h3>
          <p><Check aria-hidden/>{note}</p>
          {!test && <p><Check aria-hidden/>진행 여부와 주의사항은 개인에 따라 다릅니다. 예상되는 부작용과 추가 비용을 의료진에게 확인하세요.</p>}
          <footer>{product.hospitalName}　·　AI 생성 이미지</footer>
        </div>
      </>}
    </div>
    <button type="button" className={s.expand} aria-expanded={open} aria-controls={contentId} onClick={()=>{
      if(open) anchor.current?.scrollIntoView({block:'start'});
      setOpen(!open);
    }}>{open ? '상세 이미지 접기' : '상세 이미지 더보기'} <ChevronDown size={20} style={{transform:open?'rotate(180deg)':''}}/></button>
  </section>;
}
