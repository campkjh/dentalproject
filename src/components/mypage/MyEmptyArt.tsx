import Image from 'next/image';

type Section = 'coupons' | 'points' | 'payments' | 'posts' | 'reviews' | 'notifications' | 'search';

export default function MyEmptyArt({ section }: { section: Section }) {
  return (
    <Image
      src={`/mypage-empty/${section}.webp`}
      alt=""
      width={640}
      height={640}
      unoptimized
      className="h-auto w-[min(60vw,232px)] shrink-0"
    />
  );
}
