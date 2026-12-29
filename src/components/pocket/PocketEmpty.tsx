'use client';

// 흰 바탕 위 장바구니와 동전.
//  인터랙션(은은하게): 들어올 때 장바구니는 오른쪽에서 미끄러져 들어오고 동전은 톡 떠오른다 → 이후 각자 다른 박자로 둥실,
//  손가락·마우스를 움직이면 겹마다 조금씩 다르게 따라 기울어진다(깊이감). 움직임 줄이기면 모두 멈춘 그림.
import { useId, useRef } from 'react';
import Link from 'next/link';
import styles from './pocket-empty.module.css';

export default function PocketEmpty({ title, sub, href = '/', cta = '상품 둘러보기' }: { title: string; sub: string; href?: string; cta?: string }) {
  const colorId = useId();
  const ref = useRef<HTMLDivElement>(null);

  // 손 위치 → -1~1 값을 CSS 변수로(겹마다 다른 깊이로 옮긴다)
  const move = (x: number, y: number) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--px', String(Math.max(-1, Math.min(1, ((x - r.left) / r.width) * 2 - 1))));
    el.style.setProperty('--py', String(Math.max(-1, Math.min(1, ((y - r.top) / r.height) * 2 - 1))));
  };
  const reset = () => {
    ref.current?.style.setProperty('--px', '0');
    ref.current?.style.setProperty('--py', '0');
  };

  return (
    <div
      ref={ref}
      className={styles.wrap}
      onPointerMove={(e) => move(e.clientX, e.clientY)}
      onPointerLeave={reset}
    >
      <div className={styles.stage} aria-hidden>
        {/* 파란 부분의 시안은 줄이고 마젠타를 늘린다. 무채색과 투명도는 유지한다. */}
        <svg width="0" height="0" className="absolute" aria-hidden="true">
          <defs>
            <filter id={colorId} colorInterpolationFilters="sRGB">
              <feColorMatrix type="matrix" values="
                .60 0 .40 0 0
                .68 .55 -.23 0 0
                0 0 1 0 0
                0 0 0 1 0" />
            </filter>
          </defs>
        </svg>
        <span className={`${styles.layer} ${styles.glassCoin}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img style={{ filter: `url(#${colorId})` }} src="/pocket/glass-coin.webp" alt="" draggable={false} />
        </span>
        <span className={`${styles.layer} ${styles.cart}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img style={{ filter: `url(#${colorId})` }} src="/pocket/cart.webp" alt="" draggable={false} />
        </span>
        <span className={`${styles.layer} ${styles.checkCoin}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img style={{ filter: `url(#${colorId})` }} src="/pocket/check-coin.webp" alt="" draggable={false} />
        </span>
      </div>
      <div className={styles.copy}>
        <p className={styles.title}>{title}</p>
        <p className={styles.sub}>{sub}</p>
        <Link href={href} className={styles.cta}>
          {cta}
        </Link>
      </div>
    </div>
  );
}
