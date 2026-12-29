import Image from 'next/image';

type Section = 'coupons' | 'points' | 'payments' | 'posts' | 'reviews' | 'notifications' | 'search' | 'community-posts' | 'community-comments';

export default function MyEmptyArt({ section }: { section: Section }) {
  return (
    <Image
      src={`/mypage-empty/${section}.webp`}
      alt=""
      width={640}
      height={640}
      unoptimized
      className={section === 'community-comments'
        ? 'h-auto w-[min(42vw,148px)] shrink-0'
        : 'h-auto w-[min(60vw,232px)] shrink-0'}
    />
  );
}
