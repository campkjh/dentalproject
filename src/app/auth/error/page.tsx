import Link from 'next/link';

const MESSAGES: Record<string, string> = {
  relogin: '안전을 위해 로그아웃했어요. 다시 로그인해 주세요.',
  blocked: '계정 확인이 필요해요. 고객센터로 문의해 주세요.',
};

export default async function AuthErrorPage({ searchParams }: { searchParams: Promise<{ reason?: string | string[] }> }) {
  const { reason } = await searchParams;
  return (
    <div className="min-h-screen bg-white flex items-center justify-center px-6">
      <div className="text-center max-w-sm">
        <h1 className="text-xl font-bold text-gray-900 mb-2">로그인 오류</h1>
        <p className="text-sm text-gray-500 mb-6">
          {(typeof reason === 'string' && MESSAGES[reason]) || '인증에 실패했습니다. 다시 시도해 주세요.'}
        </p>
        <Link
          href="/"
          className="inline-block px-5 py-2.5 bg-[#8037FF] text-white rounded-xl text-sm font-bold"
        >
          홈으로
        </Link>
      </div>
    </div>
  );
}
