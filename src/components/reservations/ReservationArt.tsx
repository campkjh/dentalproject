import Image from 'next/image';

export default function ReservationArt({ compact = false }: { compact?: boolean }) {
  return (
    <Image
      src="/reservation-empty.webp"
      alt=""
      width={640}
      height={640}
      unoptimized
      className={compact ? 'h-auto w-40' : 'h-auto w-[min(65vw,256px)]'}
    />
  );
}
