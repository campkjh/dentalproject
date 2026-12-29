'use client';

import { useParams } from 'next/navigation';
import { siteConfig } from '@/lib/site-config';
import TopBar from '@/components/common/TopBar';
import { useEffect, useState, ReactNode } from 'react';
import {
  Info,
  AlertTriangle,
  Lightbulb,
  CheckCircle2,
  FileText,
  Phone,
  Mail,
  Clock,
  ChevronDown,
  ArrowUpRight,
  Smartphone,
} from 'lucide-react';


// 약관 상세 — 읽기 좋은 본문 타이포(프리티풀 마이 결).
//  · 글자 #191F28 · 본문 #4E5968 16/1.75 · 보조 #8B95A1 · 테두리 #E5E8EB · 옅은 바탕 #F7F8FA · 강조 파랑 #8037FF.
//  · 머리는 공통 TopBar(큰 제목 + 회색 부제 = 마지막 업데이트). 본문 조각은 아래 공용 부품으로만 그린다.

/* -----------------------------------------------
   본문 공용 부품
   ----------------------------------------------- */

type InfoBoxVariant = 'info' | 'warning' | 'tip' | 'success';

const INFO_TONE: Record<InfoBoxVariant, { bg: string; fg: string }> = {
  info: { bg: '#F4EFFF', fg: '#8037FF' },
  warning: { bg: '#FFF4F4', fg: '#F04452' },
  tip: { bg: '#FFF8E6', fg: '#E59A00' },
  success: { bg: '#EFFAF4', fg: '#16A36A' },
};

function InfoBox({ variant = 'info', children }: { variant?: InfoBoxVariant; children: ReactNode }) {
  const icons: Record<InfoBoxVariant, ReactNode> = {
    info: <Info size={18} />,
    warning: <AlertTriangle size={18} />,
    tip: <Lightbulb size={18} />,
    success: <CheckCircle2 size={18} />,
  };
  const tone = INFO_TONE[variant];
  return (
    <div className="my-5 rounded-[16px] px-4 py-4" style={{ backgroundColor: tone.bg }}>
      <div className="flex items-start gap-2.5">
        <span className="mt-[3px] shrink-0" style={{ color: tone.fg }}>{icons[variant]}</span>
        <div className="break-keep text-[15px] leading-[1.7] text-[#4E5968] [&_strong]:font-semibold [&_strong]:text-[#191F28]">{children}</div>
      </div>
    </div>
  );
}

function SectionTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2 id={id} className="mb-3 mt-11 break-keep text-[19px] font-bold leading-[1.4] tracking-[-0.4px] text-[#191F28] first:mt-0">
      {children}
    </h2>
  );
}

function DataTable({ headers, rows, caption }: { headers: string[]; rows: string[][]; caption?: string }) {
  return (
    <div className="qd-card my-5 overflow-hidden">
      {caption && <div className="border-b border-[#F2F4F6] px-4 py-3 text-[13px] font-semibold text-[#6B7684]">{caption}</div>}
      <div className="overflow-x-auto hide-scrollbar">
        {/* 칸이 좁아 글자가 한두 자씩 꺾이지 않게 칸당 128 이상 — 넘치면 옆으로 민다 */}
        <table className="w-full text-[14px]" style={{ borderCollapse: 'collapse', minWidth: `${headers.length * 128}px` }}>
          <thead>
            <tr className="bg-[#F7F8FA]">
              {headers.map((h, i) => (
                <th key={i} className="whitespace-nowrap px-4 py-3 text-left text-[13px] font-semibold text-[#4E5968]">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => (
              <tr key={ri} className="border-t border-[#F2F4F6]">
                {row.map((cell, ci) => (
                  <td key={ci} className={`break-keep px-4 py-3 align-top leading-[1.6] ${ci === 0 ? 'font-medium text-[#191F28]' : 'text-[#4E5968]'}`}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AccordionSection({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="qd-card my-3">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-[16px] px-[18px] py-3.5 text-left transition-colors active:bg-[#F8F9FA] pc:hover:bg-[#FAFBFC]"
      >
        <span className="text-[16px] font-semibold text-[#191F28]">{title}</span>
        <ChevronDown size={18} className="shrink-0 transition-transform duration-300" style={{ color: open ? '#8037FF' : '#B0B8C1', transform: open ? 'rotate(180deg)' : undefined }} />
      </button>
      <div className="grid transition-all duration-500" style={{ gridTemplateRows: open ? '1fr' : '0fr', opacity: open ? 1 : 0, transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)' }}>
        <div className="min-h-0 overflow-hidden">
          <div className="mx-[18px] border-t border-[#F2F4F6] pb-3 pt-1">{children}</div>
        </div>
      </div>
    </div>
  );
}

function StepDiagram({ steps }: { steps: string[] }) {
  return (
    <div className="my-6 flex flex-col">
      {steps.map((step, i) => (
        <div key={i} className="flex items-stretch gap-3.5">
          <div className="flex flex-col items-center">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-light text-[14px] font-bold text-primary">{i + 1}</div>
            {i < steps.length - 1 && <div className="my-1 w-px flex-1 bg-[#E5E8EB]" />}
          </div>
          <p className="break-keep pb-5 pt-[5px] text-[15px] leading-[1.6] text-[#333D4B]">{step}</p>
        </div>
      ))}
    </div>
  );
}

function Clause({ number, title, children, highlight = false }: { number: string; title: string; children: ReactNode; highlight?: boolean }) {
  return (
    <div className={`my-6 ${highlight ? 'rounded-[16px] bg-[#F7F8FA] px-4 py-4' : ''}`}>
      <h3 className="mb-2 break-keep text-[17px] font-semibold leading-[1.45] text-[#191F28]">
        {number} {title}
      </h3>
      <div className="space-y-2 text-[16px] leading-[1.75] text-[#4E5968]">{children}</div>
    </div>
  );
}

function ContactCard() {
  const rows = [
    { icon: <Phone size={18} />, label: '전화 상담', value: siteConfig.phone },
    { icon: <Mail size={18} />, label: '이메일 문의', value: siteConfig.email },
    { icon: <Clock size={18} />, label: '운영시간', value: '평일 09:00~18:00 (공휴일 제외)' },
  ];
  return (
    <div className="qd-card mt-10 px-[18px] py-5">
      <h3 className="mb-3 text-[17px] font-bold text-[#191F28]">고객센터 문의</h3>
      <div className="space-y-3">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#F2F4F6] text-[#6B7684]">{r.icon}</span>
            <div className="min-w-0">
              <p className="text-[13px] text-[#8B95A1]">{r.label}</p>
              <p className="text-[15px] font-semibold text-[#191F28]">{r.value}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function LinkButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex h-10 items-center gap-1 rounded-[12px] bg-[#F2F4F6] px-3.5 text-[14px] font-semibold text-[#333D4B] transition-colors active:bg-[#E5E8EB] pc:hover:bg-[#E5E8EB]"
    >
      {children}
      <ArrowUpRight size={15} className="text-[#8B95A1]" />
    </a>
  );
}

function Paragraph({ children }: { children: ReactNode }) {
  return <p className="my-2.5 break-keep text-[16px] leading-[1.75] text-[#4E5968] [&_strong]:font-semibold [&_strong]:text-[#191F28]">{children}</p>;
}

function BulletList({ items }: { items: (string | ReactNode)[] }) {
  return (
    <ul className="my-3 space-y-2">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2.5 break-keep text-[16px] leading-[1.7] text-[#4E5968]">
          <span className="mt-[11px] h-[5px] w-[5px] shrink-0 rounded-full bg-[#B0B8C1]" aria-hidden="true" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function NumberedList({ items }: { items: (string | ReactNode)[] }) {
  return (
    <ol className="my-3 space-y-2.5">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2.5 break-keep text-[16px] leading-[1.7] text-[#4E5968]">
          <span className="mt-[3px] flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-[#F2F4F6] text-[12px] font-bold text-[#4E5968]">{i + 1}</span>
          <span>{item}</span>
        </li>
      ))}
    </ol>
  );
}

/* -----------------------------------------------
   Page Content Renderers
   ----------------------------------------------- */

function PrivacyContent() {
  return (
    <>
      <SectionTitle>제 1 조 (목적)</SectionTitle>
      <Paragraph>
        본 개인정보처리방침은 <strong>마이닥</strong>(이하 &quot;회사&quot;)가 제공하는 의료정보 중개 플랫폼 서비스(이하 &quot;서비스&quot;)를 이용하는 과정에서
        수집되는 개인정보의 처리 기준과 절차, 이용자의 권리 및 보호 방법에 대해 규정함을 목적으로 합니다.
      </Paragraph>
      <Paragraph>
        회사는 개인정보 보호법, 정보통신망 이용촉진 및 정보보호에 관한 법률 등 관계 법령을 준수하며,
        이용자의 개인정보가 안전하게 관리될 수 있도록 최선의 노력을 기울이고 있습니다.
      </Paragraph>

      <InfoBox variant="info">
        <strong>마이닥의 회원 서비스(예약·결제, 상담, 게시글·댓글·후기 작성 등)는 만 19세 이상만 이용할 수 있습니다.</strong>
        <br />
        회사는 휴대폰 본인인증으로 확인된 생년월일을 기준으로 만 19세 이상 여부를 판단하며, 만 19세 미만인 경우 본인인증 결과를 저장하지 않고 해당 서비스 이용을 제한합니다.
        이 경우 가입 시 수집된 회원정보는 회원 탈퇴 시까지 보관되며, 본인인증 화면에서 바로 탈퇴하실 수 있습니다.
        <br />
        만 14세 미만 아동은 회원가입 대상이 아니며, 법정대리인의 동의 없이 만 14세 미만 아동의 개인정보가 수집된 사실을 신고 등으로 알게 된 경우 지체 없이 삭제합니다.
      </InfoBox>

      <SectionTitle>제 2 조 (수집하는 개인정보의 항목 및 수집목적)</SectionTitle>
      <Paragraph>
        회사는 서비스 제공을 위해 필요한 최소한의 개인정보만을 수집하며, 수집 항목과 목적은 다음과 같습니다.
      </Paragraph>
      <DataTable
        caption="개인정보 수집 항목 및 목적"
        headers={['구분', '수집항목', '수집목적', '보유기간']}
        rows={[
          ['회원가입\n(필수)', '이름, 휴대전화번호, 이메일, 생년월일, 성별, 비밀번호', '회원 식별 및 가입의사 확인, 본인확인, 중복가입 방지', '회원 탈퇴 시까지'],
          ['휴대폰 본인인증\n(필수)', '이름, 생년월일, 성별, 휴대전화번호, 내/외국인 구분, 연계정보(CI, 일방향 암호화하여 저장), 본인인증 거래번호, 인증일시', '본인 확인, 만 19세 이상 연령 확인, 동일인 중복가입 방지', '회원 탈퇴 시까지'],
          ['회원가입\n(선택)', '프로필사진, 관심 진료과목, 거주지역', '맞춤형 서비스 및 콘텐츠 추천 제공', '회원 탈퇴 시 또는 동의 철회 시'],
          ['예약 서비스', '이름, 연락처, 예약일시, 시술항목, 병원정보', '병원 예약 접수 및 확인, 예약 알림 발송', '예약 완료 후 5년 (전자상거래법)'],
          ['결제 서비스', '카드사명, 카드번호(일부), 결제금액, 승인번호', '결제 처리, 환불 처리, 결제 이력 관리', '거래일로부터 5년 (전자상거래법)'],
          ['고객 상담', '이름, 연락처, 이메일, 상담 내용', '민원 접수 및 처리, 분쟁 해결을 위한 기록 보존', '상담 완료 후 3년 (전자상거래법)'],
          ['자동 수집', '기기정보(OS, 모델), 접속IP, 접속일시, 서비스 이용기록, 쿠키', '서비스 이용 통계 분석, 부정이용 방지, 서비스 개선', '수집일로부터 1년'],
          ['마케팅\n(선택)', '이름, 이메일, 휴대전화번호, 서비스 이용기록', '이벤트 정보 및 혜택 안내, 광고성 정보 전달', '동의 철회 시까지'],
        ]}
      />

      <InfoBox variant="info">
        <strong>휴대폰 본인인증 안내</strong>
        <br />
        휴대폰 본인인증은 엔에이치엔케이씨피 주식회사(NHN KCP)가 제공하는 본인확인 창에서 PASS 앱 또는 휴대폰 문자로 진행되며,
        회사는 주식회사 코리아포트원(포트원)을 통해 인증 결과를 전달받습니다.
        본인확인 창에서 입력하신 정보는 회사로부터 본인확인 업무를 위탁받은 NHN KCP가 처리하며,
        본인확인 과정에서 이동통신사(SK텔레콤, KT, LG유플러스 및 알뜰폰 사업자) 등 본인확인기관이 처리하는 정보와 NHN KCP가 자체적으로 보관하는 정보는
        해당 창에서 동의하신 내용과 각 사의 개인정보처리방침에 따릅니다.
        <br />
        회사는 주민등록번호를 수집하지 않으며, 연계정보(CI)는 원문을 저장하지 않고 일방향 암호화한 값만 보관합니다.
        인증 결과와 함께 전달되는 통신사 정보와 중복가입확인정보(DI)는 회사의 서비스 데이터베이스에 저장하지 않으며,
        만 19세 미만이거나 이미 다른 계정에서 인증한 명의인 경우 등 인증이 완료되지 않으면 전달받은 인증 결과를 회사의 서비스 데이터베이스에 저장하지 않습니다.
        다만 포트원과 NHN KCP가 보관하는 본인인증 거래 기록은 제3조의 처리위탁 현황과 각 사의 개인정보처리방침에 따릅니다.
      </InfoBox>

      <SectionTitle>제 3 조 (개인정보의 제3자 제공 및 처리위탁)</SectionTitle>
      <Paragraph>
        회사는 이용자의 동의 없이 개인정보를 제3자에게 제공하지 않습니다. 다만, 다음의 경우에는 이용자의 별도 동의를 받아 제공할 수 있습니다.
      </Paragraph>
      <DataTable
        caption="제3자 제공 현황"
        headers={['제공받는 자', '제공항목', '제공목적', '보유기간']}
        rows={[
          ['예약 병원', '이름, 연락처, 예약일시, 시술항목', '진료 예약 확인 및 관리', '이용목적 달성 시'],
          ['PG사 (결제대행)', '결제 관련 정보', '결제 처리 및 환불', '거래일로부터 5년'],
          ['클라우드 서비스(AWS)', '서비스 이용 데이터', '데이터 보관 및 서비스 인프라 운영', '위탁 계약 종료 시'],
          ['SMS/알림톡 발송 업체', '휴대전화번호', '예약 알림, 서비스 공지 발송', '발송 완료 후 6개월'],
        ]}
      />

      <InfoBox variant="tip">
        <strong>참고:</strong> 법령에 따라 수사기관의 정당한 요청이 있는 경우, 법적 절차에 따라 개인정보를 제공할 수 있습니다.
        이 경우에도 최소한의 정보만을 제공하며, 이용자에게 사후 통지합니다.
      </InfoBox>

      <Paragraph>
        회사는 휴대폰 본인인증을 위해 다음과 같이 개인정보 처리업무를 위탁하고 있으며, 본인인증과 관련하여 이용자의 개인정보를 제3자에게 제공하지 않습니다.
      </Paragraph>
      <DataTable
        caption="휴대폰 본인인증 관련 처리위탁 현황"
        headers={['수탁자', '위탁업무', '보유기간']}
        rows={[
          ['주식회사 코리아포트원\n(포트원)', '본인인증 연동 서비스 제공(본인인증 요청 전달, 인증 결과 조회·전달)', '위탁계약 종료 시까지'],
          ['엔에이치엔케이씨피 주식회사\n(NHN KCP)', '휴대폰 본인확인 서비스 제공(PASS·문자 인증)', '위탁계약 종료 시까지\n(NHN KCP가 자체 보관하는 정보는 NHN KCP 개인정보처리방침에 따름)'],
        ]}
      />

      <SectionTitle>제 4 조 (개인정보의 보유 및 이용기간)</SectionTitle>
      <Paragraph>
        회사는 개인정보 수집 및 이용목적이 달성된 후에는 해당 정보를 지체 없이 파기합니다.
        다만, 관련 법령에 의해 보존이 필요한 경우 아래 기간 동안 안전하게 보관합니다.
      </Paragraph>
      <DataTable
        caption="법적 보존 의무에 따른 보유기간"
        headers={['보존 근거 법률', '보존 항목', '보유 기간']}
        rows={[
          ['전자상거래법', '계약 또는 청약철회에 관한 기록', '5년'],
          ['전자상거래법', '대금결제 및 재화 등의 공급에 관한 기록', '5년'],
          ['전자상거래법', '소비자의 불만 또는 분쟁처리에 관한 기록', '3년'],
          ['전자상거래법', '표시/광고에 관한 기록', '6개월'],
          ['통신비밀보호법', '웹사이트 방문(접속) 기록', '3개월'],
          ['전자금융거래법', '전자금융 거래에 관한 기록', '5년'],
        ]}
      />

      <SectionTitle>제 5 조 (개인정보의 파기절차 및 방법)</SectionTitle>
      <AccordionSection title="파기절차 및 방법 상세보기">
        <Paragraph>
          <strong>1. 파기절차</strong><br />
          이용자가 서비스 가입 등을 위해 입력한 정보는 목적이 달성된 후 별도의 DB로 옮겨져(종이의 경우 별도의 서류함)
          내부 방침 및 기타 관련 법령에 의한 정보보호 사유에 따라 일정 기간 저장된 후 파기됩니다.
          별도 DB로 옮겨진 개인정보는 법률에 의한 경우가 아니고서는 보유 이외의 다른 목적으로 이용되지 않습니다.
        </Paragraph>
        <Paragraph>
          <strong>2. 파기방법</strong>
        </Paragraph>
        <BulletList
          items={[
            '전자적 파일 형태로 저장된 개인정보는 기록을 재생할 수 없는 기술적 방법을 사용하여 완전히 삭제합니다.',
            '종이에 출력된 개인정보는 분쇄기로 분쇄하거나 소각하여 파기합니다.',
            '파기 시 복구 및 재생이 불가능하도록 조치합니다.',
          ]}
        />
      </AccordionSection>

      <SectionTitle>제 6 조 (쿠키(Cookie)의 사용)</SectionTitle>
      <Paragraph>
        회사는 이용자에게 개별적인 맞춤 서비스를 제공하기 위해 쿠키(Cookie)를 사용합니다.
        쿠키는 웹사이트가 이용자의 브라우저에 보내는 소량의 텍스트 파일로, 이용자의 컴퓨터 하드디스크에 저장됩니다.
      </Paragraph>
      <AccordionSection title="쿠키의 사용 목적 및 관리 방법">
        <Paragraph><strong>사용 목적:</strong></Paragraph>
        <BulletList
          items={[
            '이용자의 접속 빈도나 방문 시간 등을 분석하여 서비스 개선에 활용',
            '이용자의 관심 분야에 따른 맞춤형 콘텐츠 및 광고 제공',
            '로그인 상태 유지 및 보안 강화',
          ]}
        />
        <Paragraph><strong>쿠키 설정 거부 방법:</strong></Paragraph>
        <BulletList
          items={[
            'Chrome: 설정 > 개인정보 및 보안 > 쿠키 및 기타 사이트 데이터',
            'Safari: 환경설정 > 개인정보 보호 > 쿠키 및 웹 사이트 데이터 관리',
            'Edge: 설정 > 쿠키 및 사이트 권한 > 쿠키 및 사이트 데이터 관리',
          ]}
        />
        <InfoBox variant="warning">
          쿠키 저장을 거부할 경우 로그인이 필요한 일부 서비스 이용에 제한이 있을 수 있습니다.
        </InfoBox>
      </AccordionSection>

      <SectionTitle>제 7 조 (이용자의 권리와 행사 방법)</SectionTitle>
      <Paragraph>
        이용자(또는 법정대리인)는 언제든지 자신의 개인정보에 대해 다음의 권리를 행사할 수 있습니다.
      </Paragraph>
      <NumberedList
        items={[
          '개인정보 열람 요구: 회사가 보유하고 있는 본인의 개인정보를 열람할 수 있습니다.',
          '개인정보 정정 요구: 오류가 있는 개인정보의 정정을 요청할 수 있습니다.',
          '개인정보 삭제 요구: 불필요한 개인정보의 삭제를 요청할 수 있습니다.',
          '개인정보 처리 정지 요구: 개인정보의 처리 정지를 요청할 수 있습니다.',
          '동의 철회: 개인정보 수집/이용에 대한 동의를 철회할 수 있습니다.',
        ]}
      />
      <InfoBox variant="tip">
        <strong>권리 행사 방법:</strong> 마이페이지 &gt; 개인정보 설정에서 직접 처리하거나,
        개인정보 보호책임자에게 서면, 이메일로 요청하시면 지체 없이 조치하겠습니다.
      </InfoBox>

      <SectionTitle>제 8 조 (개인정보의 안전성 확보 조치)</SectionTitle>
      <Paragraph>
        회사는 개인정보의 안전성 확보를 위해 다음과 같은 조치를 취하고 있습니다.
      </Paragraph>
      <BulletList
        items={[
          <><strong>관리적 조치:</strong> 개인정보 취급 직원의 최소화 및 정기적인 교육 실시</>,
          <><strong>기술적 조치:</strong> 개인정보의 암호화 저장, 해킹 방지를 위한 보안 시스템 구축, 접속 기록 보관 및 위변조 방지</>,
          <><strong>물리적 조치:</strong> 전산실 및 자료 보관실의 접근 통제</>,
          <><strong>접근 권한 관리:</strong> 개인정보 처리 시스템에 대한 접근 권한 부여, 변경, 말소 관리</>,
          <><strong>본인인증 정보 보호:</strong> 본인인증 결과는 회원 프로필 정보와 분리하여 별도로 보관하며, 회사 서버만 기록하고 다른 이용자는 열람할 수 없도록 접근을 통제하고, 연계정보(CI)는 일방향 암호화하여 저장</>,
        ]}
      />

      <SectionTitle>제 9 조 (개인정보 보호책임자)</SectionTitle>
      <Paragraph>
        회사는 개인정보 처리에 관한 업무를 총괄하여 책임지고, 이용자의 불만처리 및 피해구제를 위하여
        아래와 같이 개인정보 보호책임자를 지정하고 있습니다.
      </Paragraph>
      <div
        className="my-5 rounded-[16px] p-5"
        style={{
          backgroundColor: '#F7F8FA',
          
        }}
      >
        <div className="grid grid-cols-[auto,1fr] gap-x-6 gap-y-2 text-[15px]">
          <span className="font-medium" style={{ color: '#8B95A1' }}>성명</span>
          <span className="font-semibold" style={{ color: '#191F28' }}>{siteConfig.representative}</span>
          <span className="font-medium" style={{ color: '#8B95A1' }}>직위</span>
          <span style={{ color: '#191F28' }}>사업자 대표</span>
          <span className="font-medium" style={{ color: '#8B95A1' }}>이메일</span>
          <span style={{ color: '#191F28' }}>{siteConfig.email}</span>
          <span className="font-medium" style={{ color: '#8B95A1' }}>전화</span>
          <span style={{ color: '#191F28' }}>{siteConfig.phone}</span>
        </div>
      </div>
      <Paragraph>
        기타 개인정보 침해에 대한 신고나 상담이 필요하신 경우 아래 기관에 문의하실 수 있습니다.
      </Paragraph>
      <BulletList
        items={[
          '개인정보침해 신고센터 (국번없이 118, privacy.kisa.or.kr)',
          '개인정보 분쟁조정위원회 (1833-6972, www.kopico.go.kr)',
          '대검찰청 사이버수사과 (국번없이 1301, www.spo.go.kr)',
          '경찰청 사이버수사국 (국번없이 182, ecrm.police.go.kr)',
        ]}
      />

      <SectionTitle>제 10 조 (고지의 의무)</SectionTitle>
      <Paragraph>
        본 개인정보처리방침은 법령, 정책 또는 보안 기술의 변경에 따라 내용이 추가, 삭제 및 수정될 수 있으며,
        변경 시에는 시행일의 <strong>7일 전</strong>부터 서비스 내 공지사항을 통해 고지할 것입니다.
        다만, 이용자의 권리에 중대한 변경이 있을 경우에는 <strong>30일 전</strong>에 고지합니다.
      </Paragraph>
    </>
  );
}

function ServiceContent() {
  return (
    <>
      <Clause number="제 1 조" title="(목적)">
        <Paragraph>
          본 약관은 <strong>마이닥</strong>(이하 &quot;회사&quot;)가 제공하는 의료정보 중개 플랫폼 서비스(이하 &quot;서비스&quot;)의
          이용조건 및 절차, 회사와 회원 간의 권리, 의무 및 책임사항에 대해 규정함을 목적으로 합니다.
        </Paragraph>
      </Clause>

      <Clause number="제 2 조" title="(정의)">
        <NumberedList
          items={[
            <><strong>&quot;서비스&quot;</strong>란 회사가 운영하는 웹사이트 및 모바일 애플리케이션을 통해 제공하는 병원 검색, 시술 정보 제공, 예약 중개, 리뷰, 커뮤니티 등 일체의 서비스를 말합니다.</>,
            <><strong>&quot;회원&quot;</strong>이란 본 약관에 동의하고 회원가입을 완료한 자를 말합니다.</>,
            <><strong>&quot;병원회원&quot;</strong>이란 회사와 별도의 계약을 체결하고 서비스에 병원 정보를 등록한 의료기관을 말합니다.</>,
            <><strong>&quot;콘텐츠&quot;</strong>란 회사 또는 이용자가 서비스에 게시한 텍스트, 사진, 동영상, 리뷰 등 정보를 말합니다.</>,
            <><strong>&quot;포인트&quot;</strong>란 서비스 내에서 사용할 수 있는 가상의 결제 수단으로 회사가 정한 기준에 따라 지급되는 것을 말합니다.</>,
          ]}
        />
      </Clause>

      <Clause number="제 3 조" title="(약관의 효력 및 변경)">
        <NumberedList
          items={[
            '본 약관은 서비스 화면에 게시하거나 기타의 방법으로 회원에게 공지함으로써 효력이 발생합니다.',
            '회사는 합리적인 사유가 발생할 경우 관계 법령에 위배되지 않는 범위에서 약관을 변경할 수 있으며, 변경된 약관은 적용일자 7일 전부터 공지합니다.',
            '회원에게 불리한 약관 변경의 경우 적용일자 30일 전부터 개별 통지하며, 동의하지 않는 회원은 이용을 중단하고 탈퇴할 수 있습니다.',
          ]}
        />
      </Clause>

      <Clause number="제 4 조" title="(회원가입)">
        <NumberedList
          items={[
            '서비스 이용을 원하는 자는 회사가 정한 가입 양식에 따라 회원정보를 기입한 후 본 약관에 동의함으로써 회원가입을 신청합니다.',
            '회사는 제1항의 신청에 대해 원칙적으로 승낙합니다. 다만, 다음 각 호에 해당하는 경우 승낙을 거부하거나 유보할 수 있습니다.',
          ]}
        />
        <BulletList
          items={[
            '실명이 아니거나 타인의 정보를 이용한 경우',
            '허위 정보를 기재한 경우',
            '만 14세 미만인 경우',
            '이전에 회원 자격을 상실한 적이 있는 경우 (회사의 재가입 승인을 얻은 경우 제외)',
            '기타 회사가 정한 가입 요건을 충족하지 못한 경우',
          ]}
        />
      </Clause>

      <Clause number="제 5 조" title="(서비스의 제공 및 변경)">
        <Paragraph>회사는 다음과 같은 서비스를 제공합니다.</Paragraph>
        <BulletList
          items={[
            '병원 및 시술 정보 검색 서비스',
            '예약 중개 서비스',
            '리뷰 및 평가 서비스',
            '커뮤니티 서비스',
            '결제 대행 서비스',
            '맞춤형 콘텐츠 추천 서비스',
            '이벤트 및 프로모션 서비스',
            '기타 회사가 정하는 서비스',
          ]}
        />
        <Paragraph>회사는 서비스의 내용을 변경할 수 있으며, 변경 시 사전에 공지합니다.</Paragraph>
      </Clause>

      <Clause number="제 6 조" title="(서비스 이용시간)">
        <NumberedList
          items={[
            '서비스는 연중무휴, 1일 24시간 제공을 원칙으로 합니다.',
            '다만, 시스템 정기점검 등 회사가 필요한 경우 일시적으로 서비스를 중단할 수 있으며, 이 경우 사전에 공지합니다.',
            '회사는 긴급한 시스템 점검, 증설, 교체, 장애 등 부득이한 사유가 발생한 경우 사전 공지 없이 일시적으로 서비스를 중단할 수 있습니다.',
          ]}
        />
      </Clause>

      <Clause number="제 7 조" title="(서비스 이용의 제한 및 중지)" highlight>
        <Paragraph>회사는 다음 각 호에 해당하는 경우 서비스 제공을 제한하거나 중지할 수 있습니다.</Paragraph>
        <InfoBox variant="warning">
          <strong>서비스 이용 제한 사유</strong>
          <br /><br />
          <strong>1.</strong> 서비스용 설비의 보수 등 공사로 인한 부득이한 경우<br />
          <strong>2.</strong> 전기통신사업법에 규정된 기간통신사업자가 전기통신서비스를 중지한 경우<br />
          <strong>3.</strong> 국가비상사태, 정전, 서비스 설비의 장애 또는 서비스 이용의 폭주 등으로 정상적인 서비스 이용에 지장이 있는 경우<br />
          <strong>4.</strong> 회원이 본 약관에서 금지한 행위를 한 경우<br />
          <strong>5.</strong> 기타 회사가 서비스 제공을 지속하기 어려운 중대한 사유가 발생한 경우
        </InfoBox>
      </Clause>

      <Clause number="제 8 조" title="(회원의 의무)">
        <Paragraph>회원은 관계법령, 본 약관, 이용안내 및 서비스와 관련하여 공지한 주의사항을 준수하여야 합니다.</Paragraph>
        <Paragraph><strong>회원은 다음 행위를 하여서는 안 됩니다.</strong></Paragraph>
        <BulletList
          items={[
            '타인의 정보 도용 및 허위 정보 등록',
            '회사가 게시한 정보의 무단 변경',
            '회사 및 제3자의 저작권 등 지적재산권 침해',
            '외설적이거나 폭력적인 메시지, 이미지, 음성 등 공서양속에 반하는 정보를 서비스에 게시하는 행위',
            '서비스를 통해 얻은 정보를 회사의 사전 승낙 없이 복제, 유통, 상업적으로 이용하는 행위',
            '다른 이용자의 개인정보를 무단으로 수집, 저장, 공개하는 행위',
            '영리를 목적으로 서비스를 부정 이용하는 행위',
            '회사의 운영을 방해하거나 서비스의 안정적 운영을 저해하는 행위',
          ]}
        />
      </Clause>

      <Clause number="제 9 조" title="(회원의 게시물)">
        <NumberedList
          items={[
            '회원이 서비스에 게시한 콘텐츠에 대한 책임은 해당 회원에게 있습니다.',
            '회사는 회원이 게시한 콘텐츠가 다음에 해당하는 경우 사전 통지 없이 삭제할 수 있습니다: 법령 위반, 타인의 권리 침해, 허위 정보, 영리 목적의 광고, 공서양속 위반 등.',
            '회원은 자신이 게시한 콘텐츠에 대해 회사에 비독점적 이용 허락을 부여합니다. 이는 서비스 운영, 개선, 홍보 목적에 한합니다.',
          ]}
        />
      </Clause>

      <Clause number="제 10 조" title="(예약 서비스)">
        <NumberedList
          items={[
            '회사는 회원과 병원회원 간의 예약을 중개하는 서비스를 제공합니다.',
            '예약은 회원의 신청과 병원회원의 확인으로 성립됩니다.',
            '회사는 예약 중개만을 제공하며, 실제 의료 서비스에 대한 책임은 병원회원에게 있습니다.',
            '예약 확정 후의 변경 또는 취소는 환불약관에 따릅니다.',
          ]}
        />
      </Clause>

      <Clause number="제 11 조" title="(결제)">
        <NumberedList
          items={[
            '서비스를 통한 결제는 회사가 제공하는 결제 수단을 통해 이루어집니다.',
            '회사는 결제 대행 서비스를 제공하며, 실제 결제 처리는 PG사(결제대행사)를 통해 이루어집니다.',
            '결제와 관련한 분쟁은 회사의 고객센터를 통해 접수 및 처리합니다.',
          ]}
        />
      </Clause>

      <Clause number="제 12 조" title="(포인트 및 쿠폰)">
        <NumberedList
          items={[
            '회사는 서비스 이용 촉진을 위해 포인트 및 쿠폰을 발행할 수 있습니다.',
            '포인트 및 쿠폰의 사용 조건, 유효기간 등은 회사가 별도로 정합니다.',
            '포인트 및 쿠폰은 현금으로 환불되지 않으며, 타인에게 양도할 수 없습니다.',
            '회원 탈퇴 시 미사용 포인트 및 쿠폰은 소멸됩니다.',
          ]}
        />
      </Clause>

      <Clause number="제 13 조" title="(면책조항)" highlight>
        <NumberedList
          items={[
            <>회사는 <strong>의료행위의 주체가 아니며</strong>, 병원회원이 제공하는 시술 및 진료의 결과에 대해 책임지지 않습니다.</>,
            '회사는 중개 서비스만을 제공하며, 회원과 병원회원 간의 거래에서 발생하는 분쟁에 대해 개입하지 않습니다. 다만, 원활한 분쟁 해결을 위해 중재 노력을 할 수 있습니다.',
            '천재지변, 전쟁, 기간통신사업자의 서비스 중지 등 불가항력으로 인한 서비스 중단에 대해 회사는 책임을 지지 않습니다.',
            '회원이 자신의 개인정보를 타인에게 유출하거나 관리를 소홀히 하여 발생하는 피해에 대해 회사는 책임을 지지 않습니다.',
            '회사는 이용자가 서비스를 통해 기대하는 수익을 얻지 못한 것이나 서비스 자료에 대한 취사선택 또는 이용으로 발생하는 손해에 대해 책임을 지지 않습니다.',
          ]}
        />
      </Clause>

      <Clause number="제 14 조" title="(손해배상)">
        <NumberedList
          items={[
            '회사는 무료로 제공되는 서비스 이용과 관련하여 관계 법령에 특별한 규정이 없는 한 책임을 지지 않습니다.',
            '회사의 고의 또는 중대한 과실로 인해 회원에게 손해가 발생한 경우, 회사는 그 손해를 배상할 책임이 있습니다.',
          ]}
        />
      </Clause>

      <Clause number="제 15 조" title="(분쟁 해결)" highlight>
        <NumberedList
          items={[
            '서비스 이용과 관련하여 회사와 회원 간에 분쟁이 발생한 경우, 양 당사자는 분쟁의 해결을 위해 성실히 협의합니다.',
            '협의로 해결되지 않을 경우, 전자거래기본법 제28조에 따라 전자거래분쟁조정위원회에 분쟁조정을 신청할 수 있습니다.',
            '본 약관과 관련된 소송은 회사의 주된 사무소 소재지를 관할하는 법원을 전속적 관할 법원으로 합니다.',
          ]}
        />
        <InfoBox variant="info">
          <strong>분쟁 해결 절차:</strong> 고객센터 접수 → 담당자 배정(1영업일 이내) → 사실관계 확인 → 해결방안 안내(7영업일 이내) → 분쟁 해결.
          고객센터: <strong>{siteConfig.phone}</strong> | 이메일: <strong>{siteConfig.email}</strong>
        </InfoBox>
      </Clause>

      <Clause number="제 16 조" title="(약관 외 준칙)">
        <Paragraph>
          본 약관에 명시되지 않은 사항에 대해서는 전기통신사업법, 전자거래기본법, 전자서명법, 정보통신망 이용촉진 및 정보보호 등에 관한 법률,
          전자상거래 등에서의 소비자보호에 관한 법률 등 관계 법령 및 회사가 정한 서비스의 세부 이용지침에 따릅니다.
        </Paragraph>
      </Clause>

      <Clause number="부칙" title="">
        <Paragraph>본 약관은 <strong>2026년 1월 20일</strong>부터 시행합니다.</Paragraph>
      </Clause>
    </>
  );
}

function ThirdPartyContent() {
  return (
    <>
      <SectionTitle>제 1 조 (개인정보 제3자 제공 개요)</SectionTitle>
      <Paragraph>
        <strong>마이닥</strong>(이하 &quot;회사&quot;)는 이용자의 개인정보를 「개인정보처리방침」에서 명시한 범위 내에서만 처리하며,
        이용자의 사전 동의 없이 제3자에게 개인정보를 제공하지 않습니다.
      </Paragraph>
      <Paragraph>
        다만, 서비스 제공을 위해 아래와 같이 이용자의 동의를 받아 제3자에게 개인정보를 제공합니다.
      </Paragraph>

      <SectionTitle>제 2 조 (개인정보 제3자 제공 현황)</SectionTitle>
      <DataTable
        caption="제3자 제공 상세 현황"
        headers={['제공받는 자', '제공항목', '이용목적', '보유기간']}
        rows={[
          ['예약 병원\n(서비스 이용 시 선택한 의료기관)', '이름, 연락처, 예약일시, 시술항목, 특이사항', '진료 예약 확인 및 관리, 고객 상담, 시술 준비', '이용목적 달성 시 또는 동의 철회 시까지\n(최대 5년)'],
          ['결제 대행사\n(토스페이먼츠)', '카드번호(암호화), 결제금액, 승인번호, 결제일시', '결제 처리 및 환불, 결제 내역 관리', '거래일로부터 5년\n(전자상거래법)'],
          ['SMS/알림톡 발송 업체\n(비즈엠 등)', '휴대전화번호, 이름', '예약 확인/변경/취소 알림, 서비스 공지 발송', '발송 완료 후 6개월'],
          ['보험사\n(이용자 동의 시에 한함)', '이름, 생년월일, 시술 내역', '보험 청구 지원', '보험 청구 완료 후 3년'],
          ['클라우드 인프라\n(AWS, Google Cloud)', '서비스 이용 데이터(암호화 상태)', '서비스 인프라 운영, 데이터 백업', '위탁 계약 종료 시'],
        ]}
      />

      <InfoBox variant="info">
        <strong>휴대폰 본인인증 안내:</strong> 만 19세 이상 확인을 위한 휴대폰 본인인증은 회사가 이용자의 개인정보를 제3자에게 제공하는 것이 아닙니다.
        이용자가 엔에이치엔케이씨피 주식회사(NHN KCP)의 본인확인 창에서 인증한 결과를 회사가 주식회사 코리아포트원(포트원)을 통해 전달받는 방식이며,
        전달받는 항목과 보유기간, 처리위탁 현황은 「개인정보처리방침」 제2조 및 제3조에서 확인하실 수 있습니다.
      </InfoBox>

      <SectionTitle>제 3 조 (제공 동의의 법적 근거)</SectionTitle>
      <Paragraph>
        개인정보의 제3자 제공은 「개인정보 보호법」 제17조 및 제18조에 근거하며,
        이용자의 별도 동의를 받아 처리합니다.
      </Paragraph>
      <BulletList
        items={[
          '이용자가 사전에 동의한 경우',
          '법률에 특별한 규정이 있거나 법령상 의무를 준수하기 위해 불가피한 경우',
          '수사 목적으로 법령에 정해진 절차와 방법에 따라 수사기관의 요구가 있는 경우',
        ]}
      />

      <SectionTitle>제 4 조 (제3자 제공 시 안전조치)</SectionTitle>
      <Paragraph>
        회사는 제3자에게 개인정보를 제공할 때 다음과 같은 안전조치를 취합니다.
      </Paragraph>
      <NumberedList
        items={[
          '개인정보를 제공받는 자와 개인정보 보호에 관한 계약을 체결하여 안전한 관리를 요구합니다.',
          '개인정보 전송 시 암호화 처리(SSL/TLS)를 적용합니다.',
          '제공받는 자의 개인정보 관리 실태를 정기적으로 점검합니다.',
          '이용목적이 달성된 개인정보의 파기를 확인합니다.',
        ]}
      />

      <InfoBox variant="warning">
        <strong>동의 거부 권리 안내</strong>
        <br /><br />
        이용자는 개인정보의 제3자 제공에 대한 동의를 거부할 수 있습니다.
        다만, 동의를 거부하실 경우 <strong>예약 서비스, 결제 서비스</strong> 등 해당 서비스의 이용이 제한될 수 있습니다.
        선택적 제공 항목(보험사 제공 등)에 대한 동의 거부 시에는 기본 서비스 이용에 제한이 없습니다.
      </InfoBox>

      <SectionTitle>제 5 조 (동의 철회 방법)</SectionTitle>
      <Paragraph>
        이용자는 언제든지 제3자 제공에 대한 동의를 철회할 수 있으며, 다음의 방법으로 철회를 요청할 수 있습니다.
      </Paragraph>
      <NumberedList
        items={[
          '마이페이지 > 개인정보 설정 > 제3자 제공 동의 관리에서 직접 철회',
          `고객센터(${siteConfig.phone})로 전화하여 동의 철회 요청`,
          `이메일(${siteConfig.email})로 동의 철회 요청`,
        ]}
      />

      <InfoBox variant="tip">
        <strong>참고:</strong> 동의 철회 요청 시 본인 확인 절차를 거치며, 요청일로부터 <strong>10일 이내</strong>에 처리 완료됩니다.
        이미 제3자에게 제공된 정보에 대해서는 해당 제공받는 자에게 파기를 요청합니다.
      </InfoBox>

      <SectionTitle>제 6 조 (보유 및 이용기간)</SectionTitle>
      <Paragraph>
        제공받는 자는 개인정보 이용목적이 달성된 후 지체 없이 해당 정보를 파기합니다.
        다만, 관련 법령에 의해 보존이 필요한 경우 아래 기간까지 안전하게 보관합니다.
      </Paragraph>
      <DataTable
        headers={['보존 근거', '보존 항목', '보유 기간']}
        rows={[
          ['전자상거래법', '계약 또는 청약철회 기록', '5년'],
          ['전자상거래법', '대금결제 및 재화 공급 기록', '5년'],
          ['전자상거래법', '소비자 불만/분쟁처리 기록', '3년'],
          ['통신비밀보호법', '접속 기록', '3개월'],
        ]}
      />

      <ContactCard />
    </>
  );
}

function RefundContent() {
  return (
    <>
      <SectionTitle>제 1 조 (환불 원칙)</SectionTitle>
      <Paragraph>
        회원이 <strong>마이닥</strong>(이하 &quot;회사&quot;) 서비스를 통해 예약한 시술에 대한 환불은 본 약관에 따릅니다.
        환불은 원래 결제 수단으로 처리되며, 결제 수단에 따라 처리 기간이 상이할 수 있습니다.
      </Paragraph>
      <BulletList
        items={[
          <>신용카드 결제: 취소 후 <strong>3~5영업일</strong> 이내 카드사 승인 취소</>,
          <>계좌이체: 취소 후 <strong>3~5영업일</strong> 이내 입금 계좌로 환불</>,
          <>간편결제(카카오페이, 네이버페이 등): 취소 후 <strong>즉시~3영업일</strong> 이내 환불</>,
        ]}
      />

      <SectionTitle>제 2 조 (예약 취소 및 환불 기준)</SectionTitle>
      <Paragraph>
        예약일 기준으로 취소 시점에 따라 환불 비율이 달라집니다.
      </Paragraph>
      <DataTable
        caption="취소시점별 환불비율"
        headers={['취소 시점', '환불 비율', '비고']}
        rows={[
          ['예약일 7일 전까지', '100% 환불', '전액 환불'],
          ['예약일 5~6일 전', '90% 환불', '위약금 10%'],
          ['예약일 3~4일 전', '80% 환불', '위약금 20%'],
          ['예약일 2일 전', '60% 환불', '위약금 40%'],
          ['예약일 1일 전', '50% 환불', '위약금 50%'],
          ['예약일 당일', '환불 불가', '-'],
          ['노쇼(No-show)', '환불 불가', '-'],
        ]}
      />

      <InfoBox variant="info">
        <strong>예약금 vs 시술비 안내</strong>
        <br /><br />
        예약 시 결제하는 금액은 <strong>예약금(시술비의 10~30%)</strong>입니다.
        잔여 시술비는 병원에서 직접 수납하며, 예약금에 대해서만 위 환불 기준이 적용됩니다.
        병원에서 직접 수납한 시술비에 대한 환불은 해당 병원의 환불 정책을 따릅니다.
      </InfoBox>

      <SectionTitle>제 3 조 (병원 사정에 의한 취소)</SectionTitle>
      <InfoBox variant="success">
        <strong>병원 사정으로 예약이 취소된 경우, 결제금액의 100%를 전액 환불합니다.</strong>
        <br /><br />
        병원의 휴진, 의료진 변경, 장비 고장 등 병원 측 사유로 예약이 불가능해진 경우,
        취소 확인 후 <strong>3영업일 이내</strong>에 원래 결제 수단으로 전액 환불됩니다.
        추가로, 회사는 불편을 겪은 회원에게 포인트 또는 쿠폰을 지급할 수 있습니다.
      </InfoBox>

      <SectionTitle>제 4 조 (환불 절차)</SectionTitle>
      <Paragraph>환불은 다음의 절차를 통해 처리됩니다.</Paragraph>
      <StepDiagram
        steps={[
          `환불 신청: 마이페이지 > 예약 내역에서 [예약 취소] 버튼 클릭 또는 고객센터(${siteConfig.phone}) 전화`,
          '접수 확인: 회사가 환불 신청을 접수하고 취소 사유를 확인합니다 (1영업일 이내)',
          '환불 승인: 환불 기준에 따라 환불 금액을 산정하고 환불을 승인합니다',
          '환불 완료: 원래 결제 수단으로 환불이 처리됩니다 (3~5영업일 소요)',
        ]}
      />

      <SectionTitle>제 5 조 (시술 후 환불)</SectionTitle>
      <NumberedList
        items={[
          '시술이 완료된 경우 원칙적으로 환불이 불가합니다.',
          '다만, 시술 과정에서 명백한 의료 과실 또는 하자가 있는 경우 병원과 협의하여 처리합니다.',
          '회사는 회원과 병원 간의 분쟁 중재를 위해 최선의 노력을 기울입니다.',
          '의료 분쟁에 대해서는 한국의료분쟁조정중재원(1670-2545)에 조정을 신청할 수 있습니다.',
        ]}
      />

      <SectionTitle>제 6 조 (쿠폰 및 포인트 환불)</SectionTitle>
      <AccordionSection title="쿠폰 및 포인트 관련 환불 규정 상세보기">
        <DataTable
          headers={['구분', '취소 시 처리', '비고']}
          rows={[
            ['쿠폰 사용 후 취소', '쿠폰 재발급 불가', '취소 시점에 관계없이 소멸'],
            ['포인트 사용 후 취소', '사용 포인트 복구', '복구까지 1~2영업일 소요'],
            ['적립 포인트', '결제 취소 시 함께 차감', '환불 비율에 비례하여 차감'],
            ['이벤트 포인트', '결제 취소 시 소멸', '재적립 불가'],
          ]}
        />
        <InfoBox variant="tip">
          <strong>참고:</strong> 부분 환불의 경우, 쿠폰 할인분과 포인트 사용분은 환불 대상에서 제외됩니다.
          실제 결제 금액 기준으로 환불이 이루어집니다.
        </InfoBox>
      </AccordionSection>

      <SectionTitle>제 7 조 (특수한 환불 사유)</SectionTitle>
      <AccordionSection title="특수한 환불 사유 상세보기">
        <Paragraph><strong>다음의 경우 별도의 환불 기준이 적용됩니다.</strong></Paragraph>
        <BulletList
          items={[
            <><strong>중복 결제:</strong> 동일 예약에 대해 중복 결제가 확인된 경우, 중복분 전액을 즉시 환불합니다.</>,
            <><strong>시스템 오류:</strong> 회사의 시스템 오류로 인한 잘못된 결제는 확인 즉시 전액 환불합니다.</>,
            <><strong>미성년자 결제:</strong> 법정대리인의 동의 없는 미성년자의 결제는 법정대리인의 요청에 따라 취소 및 환불합니다.</>,
            <><strong>사기 거래:</strong> 도용된 결제 수단에 의한 거래가 확인된 경우, 관련 법령에 따라 처리합니다.</>,
          ]}
        />
      </AccordionSection>

      <SectionTitle>제 8 조 (분쟁 해결)</SectionTitle>
      <Paragraph>
        환불과 관련한 분쟁은 회사의 고객센터를 통해 접수 및 처리합니다.
        분쟁이 원만히 해결되지 않는 경우, 소비자보호원에 피해구제를 신청하거나 전자거래분쟁조정위원회에 조정을 요청할 수 있습니다.
      </Paragraph>

      <ContactCard />
    </>
  );
}

function WithdrawalContent() {
  return (
    <>
      <SectionTitle>회원탈퇴 절차 안내</SectionTitle>
      <Paragraph>
        <strong>마이닥</strong> 서비스 이용을 원하지 않으시는 경우, 아래 절차에 따라 회원탈퇴를 진행하실 수 있습니다.
        회원탈퇴 전 반드시 아래 유의사항을 확인해 주세요.
      </Paragraph>

      <SectionTitle>탈퇴 방법</SectionTitle>
      <Paragraph>회원탈퇴는 다음 두 가지 방법으로 진행할 수 있습니다.</Paragraph>

      <div className="my-6 grid gap-4 sm:grid-cols-2">
        <div
          className="rounded-[16px] p-5"
          style={{ border: '1.5px solid #E5E8EB' }}
        >
          <div
            className="w-10 h-10 flex items-center justify-center mb-3"
            style={{ color: '#8B95A1' }}
          >
            <Smartphone size={22} />
          </div>
          <h4 className="font-bold text-[15px] mb-2" style={{ color: '#191F28' }}>
            앱에서 직접 탈퇴
          </h4>
          <p className="text-[15px] leading-relaxed" style={{ color: '#4E5968' }}>
            마이페이지 &gt; 내 프로필 &gt;<br />
            회원탈퇴 버튼
          </p>
        </div>
        <div
          className="rounded-[16px] p-5"
          style={{ border: '1.5px solid #E5E8EB' }}
        >
          <div
            className="w-10 h-10 flex items-center justify-center mb-3"
            style={{ color: '#8B95A1' }}
          >
            <Phone size={22} />
          </div>
          <h4 className="font-bold text-[15px] mb-2" style={{ color: '#191F28' }}>
            고객센터를 통한 탈퇴
          </h4>
          <p className="text-[15px] leading-relaxed" style={{ color: '#4E5968' }}>
            전화: {siteConfig.phone}<br />
            (평일 09:00~18:00)
          </p>
        </div>
      </div>

      <SectionTitle>탈퇴 진행 단계</SectionTitle>
      <StepDiagram
        steps={[
          '탈퇴 신청: 마이페이지에서 회원탈퇴 버튼을 누르거나 고객센터에 요청합니다.',
          '본인 확인: 비밀번호 입력 또는 본인인증을 통해 본인 여부를 확인합니다.',
          '유의사항 확인: 탈퇴 시 삭제되는 정보와 보존되는 정보를 안내받고 동의합니다.',
          '탈퇴 사유 선택: 서비스 개선을 위해 탈퇴 사유를 선택합니다. (선택사항)',
          '탈퇴 완료: 즉시 탈퇴가 처리되며, 확인 알림을 발송합니다.',
        ]}
      />

      <SectionTitle>탈퇴 시 주의사항</SectionTitle>
      <InfoBox variant="warning">
        <strong>탈퇴 전 반드시 확인해 주세요!</strong>
        <br /><br />
        <strong>1.</strong> 탈퇴 시 회원님의 모든 개인정보는 <strong>즉시 삭제</strong>되며, 복구가 불가능합니다.<br />
        <strong>2.</strong> 보유 중인 <strong>포인트 및 쿠폰은 모두 소멸</strong>되며, 복구되지 않습니다.<br />
        <strong>3.</strong> 작성하신 리뷰는 &quot;탈퇴회원&quot;으로 표시됩니다. 삭제를 원하시면 <strong>탈퇴 전 직접 삭제</strong>해 주세요.<br />
        <strong>4.</strong> 진행 중인 예약이 있는 경우, 예약을 먼저 <strong>취소 또는 완료</strong>한 후 탈퇴 가능합니다.<br />
        <strong>5.</strong> 미정산 금액이 있는 경우, <strong>정산 완료 후</strong> 탈퇴 가능합니다.
      </InfoBox>

      <SectionTitle>탈퇴 시 삭제되는 정보</SectionTitle>
      <BulletList
        items={[
          '프로필 정보 (이름, 연락처, 이메일, 프로필 사진 등)',
          '서비스 이용 기록 (검색 기록, 관심 병원, 포켓(찜) 목록 등)',
          '포인트, 쿠폰, 혜택 정보',
          '알림 설정 및 수신 내역',
          '소셜 로그인 연동 정보',
        ]}
      />

      <SectionTitle>법적 보존 의무</SectionTitle>
      <Paragraph>
        관련 법령에 따라 일부 정보는 탈퇴 후에도 일정 기간 동안 안전하게 보존됩니다.
        보존 기간 동안 해당 정보는 법적 의무 이행 목적으로만 사용되며, 다른 목적으로는 활용되지 않습니다.
      </Paragraph>
      <DataTable
        caption="탈퇴 후 법적 보존 의무 항목"
        headers={['근거 법률', '보존 항목', '보유 기간']}
        rows={[
          ['전자상거래법', '계약 또는 청약철회에 관한 기록', '5년'],
          ['전자상거래법', '대금결제 및 재화 등의 공급에 관한 기록', '5년'],
          ['전자상거래법', '소비자의 불만 또는 분쟁처리에 관한 기록', '3년'],
          ['전자상거래법', '표시/광고에 관한 기록', '6개월'],
          ['통신비밀보호법', '웹사이트 방문(접속) 기록', '3개월'],
          ['전자금융거래법', '전자금융 거래에 관한 기록', '5년'],
        ]}
      />

      <SectionTitle>탈퇴 후 재가입</SectionTitle>
      <AccordionSection title="재가입 관련 안내 보기">
        <NumberedList
          items={[
            '탈퇴 후 동일한 소셜 계정(카카오, 구글, 애플 등)으로 재가입이 가능합니다.',
            '재가입 시 이전 계정의 정보(포인트, 쿠폰, 예약 이력 등)는 복구되지 않습니다.',
            '부정이용 방지를 위해 탈퇴 후 일정 기간(30일) 동안 동일 정보로의 재가입이 제한될 수 있습니다.',
            '재가입 시 신규 회원과 동일한 가입 절차를 거치게 됩니다.',
          ]}
        />
      </AccordionSection>

      <InfoBox variant="info">
        <strong>도움이 필요하신가요?</strong>
        <br />
        탈퇴와 관련하여 궁금한 사항이 있으시면 고객센터로 문의해 주세요.
        회원님의 소중한 의견은 서비스 개선에 반영하겠습니다.
      </InfoBox>

      <ContactCard />
    </>
  );
}

function MetaContent() {
  return (
    <>
      <SectionTitle>제 1 조 (목적)</SectionTitle>
      <Paragraph>
        본 방침은 <strong>마이닥</strong>(이하 &quot;회사&quot;) 서비스가 Meta Platforms, Inc.(이하 &quot;Meta&quot;)의 서비스
        (Facebook, Instagram 등)와 연동하여 제공하는 기능에 대한 이용 방침을 규정합니다.
      </Paragraph>
      <Paragraph>
        회사는 Meta 플랫폼 이용약관 및 개발자 정책을 준수하며, 이용자의 데이터를 안전하게 관리합니다.
      </Paragraph>

      <SectionTitle>제 2 조 (Meta 서비스 연동 범위)</SectionTitle>
      <Paragraph>회사가 Meta 서비스와 연동하는 범위는 다음과 같습니다.</Paragraph>
      <DataTable
        caption="연동 서비스 현황"
        headers={['연동 서비스', '수집 정보', '활용 목적']}
        rows={[
          ['Facebook/Instagram\n소셜 로그인', '이름, 이메일, 프로필 사진, Meta 사용자 ID', '간편 회원가입 및 로그인, 계정 연동'],
          ['Facebook Pixel\n(전환 추적)', '페이지 방문 기록, 전환 이벤트\n(예약, 결제, 회원가입 등)', '광고 성과 분석, 맞춤형 광고 최적화,\n리타겟팅 광고 제공'],
          ['Instagram\n병원 프로필 연동', '병원 Instagram 피드, 팔로워 수', '병원 정보 페이지에 실시간 Instagram\n콘텐츠 노출'],
          ['Meta Messenger\n고객 상담', '메시지 내용, 첨부파일', '이용자 문의 접수 및 상담 응대'],
          ['Facebook/Instagram\n광고 API', '광고 성과 데이터\n(노출수, 클릭수, 전환수)', '광고 캠페인 성과 측정 및 최적화'],
          ['Conversions API\n(서버 사이드)', '이벤트 데이터\n(해시 처리된 이용자 정보 포함)', '브라우저 제한을 보완한 정확한\n전환 추적'],
        ]}
      />

      <SectionTitle>제 3 조 (데이터 수집 및 활용)</SectionTitle>
      <AccordionSection title="소셜 로그인 데이터" defaultOpen>
        <BulletList
          items={[
            <>수집 항목: 이름, 이메일 주소, 프로필 사진 URL, Meta 사용자 고유 ID</>,
            <>이용 목적: 간편 회원가입, 로그인 편의 제공, 계정 연동 관리</>,
            <>보유 기간: 회원 탈퇴 시 또는 소셜 로그인 연동 해제 시까지</>,
          ]}
        />
      </AccordionSection>
      <AccordionSection title="Meta Pixel 데이터">
        <BulletList
          items={[
            <>수집 항목: 페이지 URL, 방문 시간, 이벤트 유형(페이지뷰, 예약, 결제 등), 기기 정보, 브라우저 정보</>,
            <>이용 목적: 광고 효과 측정, 맞춤형 광고 제공, 서비스 이용 분석</>,
            <>보유 기간: 수집일로부터 최대 180일 (Meta 정책에 따름)</>,
          ]}
        />
        <InfoBox variant="info">
          <strong>알고 계셨나요?</strong> Meta Pixel은 쿠키를 기반으로 작동하며, 개인을 직접 식별하는 정보는 수집하지 않습니다.
          단, 해시(Hash) 처리된 형태로 이용자 매칭에 활용될 수 있습니다.
        </InfoBox>
      </AccordionSection>
      <AccordionSection title="Conversions API 데이터">
        <BulletList
          items={[
            <>수집 항목: 이벤트 데이터, 해시 처리된 이메일/전화번호 (SHA-256)</>,
            <>이용 목적: 브라우저 쿠키 제한을 보완한 정확한 광고 전환 측정</>,
            <>보유 기간: 전송 후 Meta 정책에 따라 관리</>,
          ]}
        />
      </AccordionSection>

      <SectionTitle>제 4 조 (데이터 공유 및 보호)</SectionTitle>
      <Paragraph>회사와 Meta 간의 데이터 공유는 다음 원칙에 따릅니다.</Paragraph>
      <NumberedList
        items={[
          'Meta와 공유되는 정보는 이벤트 데이터(페이지뷰, 예약, 결제 등의 전환 이벤트)에 한합니다.',
          '개인을 직접 식별할 수 있는 정보(이름, 연락처 등)는 SHA-256 해시 처리되어 전달됩니다.',
          '회사는 Meta와 데이터 처리 계약(DPA, Data Processing Agreement)을 체결하고 있습니다.',
          'Meta로 전송되는 모든 데이터는 SSL/TLS 암호화를 통해 안전하게 전달됩니다.',
        ]}
      />

      <SectionTitle>제 5 조 (이용자의 권리 및 데이터 제어 방법)</SectionTitle>
      <InfoBox variant="tip">
        <strong>데이터 제어 방법</strong>
        <br /><br />
        이용자는 언제든지 아래 방법을 통해 Meta 관련 데이터 수집 및 활용을 제한하거나 해제할 수 있습니다.
        <br /><br />
        <strong>1. 소셜 로그인 연동 해제:</strong> 마이페이지 &gt; 계정 설정 &gt; 연동 관리<br />
        <strong>2. 쿠키 차단:</strong> 브라우저 설정에서 제3자 쿠키를 차단하여 Pixel 데이터 수집 제한<br />
        <strong>3. Meta 광고 설정:</strong> Meta 계정 설정에서 마이닥 앱의 데이터 접근 권한 해제<br />
        <strong>4. 맞춤형 광고 수신 거부:</strong> Meta 광고 설정에서 관심사 기반 광고를 비활성화
      </InfoBox>

      <Paragraph>아래 링크에서 직접 Meta 개인정보 설정을 관리할 수 있습니다.</Paragraph>
      <div className="my-4 flex flex-wrap gap-2">
        <LinkButton href="https://www.facebook.com/settings?tab=applications">
          Facebook 앱 설정
        </LinkButton>
        <LinkButton href="https://www.facebook.com/adpreferences">
          Facebook 광고 설정
        </LinkButton>
        <LinkButton href="https://www.instagram.com/accounts/manage_access/">
          Instagram 연동 관리
        </LinkButton>
      </div>

      <SectionTitle>제 6 조 (소셜 로그인 연동 해제 시 처리)</SectionTitle>
      <Paragraph>
        Meta 소셜 로그인 연동 해제 시, 기존 계정 정보(이름, 이메일, 예약 이력 등)는 유지되며 로그인 방식만 변경됩니다.
      </Paragraph>
      <BulletList
        items={[
          '연동 해제 후에도 이메일/비밀번호 또는 다른 소셜 계정으로 로그인이 가능합니다.',
          '연동 해제 시 Meta에서 마이닥로의 데이터 접근이 중단됩니다.',
          '이미 수집된 데이터의 삭제를 원하시면 별도로 개인정보 삭제를 요청해 주세요.',
        ]}
      />

      <SectionTitle>제 7 조 (책임의 한계)</SectionTitle>
      <NumberedList
        items={[
          'Meta 서비스의 정책 변경으로 인한 서비스 변동 사항은 회사의 책임 범위 밖이며, 변경 시 신속히 안내합니다.',
          'Meta 서비스 장애로 인한 로그인 불가 시, 대체 로그인 수단(카카오, 애플, 이메일)을 이용할 수 있습니다.',
          'Meta 플랫폼 내에서의 개인정보 처리에 대해서는 Meta의 개인정보 처리방침이 적용됩니다.',
          '이용자가 Meta 플랫폼에서 직접 공개한 정보에 대해서는 회사가 책임지지 않습니다.',
        ]}
      />

      <SectionTitle>제 8 조 (방침 변경)</SectionTitle>
      <Paragraph>
        본 방침은 Meta의 정책 변경, 관련 법령 개정, 또는 서비스 변경에 따라 수정될 수 있습니다.
        변경 시 적용일자 <strong>7일 전</strong>부터 서비스 내 공지사항을 통해 고지하며,
        이용자의 권리에 중대한 변경이 있는 경우 <strong>30일 전</strong>에 개별 통지합니다.
      </Paragraph>

      <InfoBox variant="info">
        <strong>문의 안내:</strong> Meta 서비스 연동 관련 문의사항이 있으시면
        <strong> {siteConfig.email}</strong>로 이메일을 보내주시거나 고객센터(<strong>{siteConfig.phone}</strong>)로 연락해 주세요.
      </InfoBox>

      <ContactCard />
    </>
  );
}

/* -----------------------------------------------
   Terms Metadata
   ----------------------------------------------- */

const termsMeta: Record<string, { title: string; updatedAt: string }> = {
  privacy: { title: '개인정보처리방침', updatedAt: '2026년 12월 8일' },
  service: { title: '서비스 이용약관', updatedAt: '2026년 1월 20일' },
  thirdparty: { title: '개인정보 제3자 제공 동의', updatedAt: '2026년 12월 8일' },
  refund: { title: '환불규정에 대한 약관', updatedAt: '2026년 1월 20일' },
  withdrawal: { title: '회원탈퇴 안내', updatedAt: '2026년 1월 20일' },
  meta: { title: 'META 서비스 이용방침', updatedAt: '2026년 1월 20일' },
};

const termsRenderers: Record<string, () => ReactNode> = {
  privacy: PrivacyContent,
  service: ServiceContent,
  thirdparty: ThirdPartyContent,
  refund: RefundContent,
  withdrawal: WithdrawalContent,
  meta: MetaContent,
};

/* -----------------------------------------------
   Main Page Component
   ----------------------------------------------- */

export default function TermsDetailPage() {
  const params = useParams();
  const id = params.id as string;
  const meta = termsMeta[id];
  const ContentRenderer = termsRenderers[id];
  const [override, setOverride] = useState<{ title: string; content: string; updatedAt: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/terms', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const match = (data.terms ?? []).find((t: { id: string; content: string }) => t.id === id);
        if (!cancelled && match && match.content && match.content.trim()) {
          setOverride({ title: match.title, content: match.content, updatedAt: match.updatedAt });
        }
      } catch {
        // ignore
      }
    })();
    return () => { cancelled = true; };
  }, [id]);

  if (!meta && !override) {
    return (
      <div className="mx-auto min-h-screen max-w-[500px] bg-white pc:max-w-[720px]">
        <TopBar title="약관" />
        <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
          <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-[20px] bg-[#F2F4F6] text-[#8B95A1]"><FileText size={30} /></span>
          <p className="text-[17px] font-bold text-[#191F28]">약관 정보를 찾을 수 없어요</p>
        </div>
      </div>
    );
  }

  const title = override?.title ?? meta?.title ?? '약관';
  const updatedLabel = override?.updatedAt
    ? new Date(override.updatedAt).toLocaleDateString('ko-KR')
    : meta?.updatedAt ?? '';

  return (
    <div className="mx-auto min-h-screen max-w-[500px] bg-white pb-20 pc:max-w-[720px]" style={{ letterSpacing: '-0.02em' }}>
      <TopBar
        title={title}
        sub={
          <span className="inline-flex items-center gap-2">
            <span className="rounded-[8px] bg-primary-light px-2 py-[3px] text-[12px] font-semibold text-primary">최신</span>
            마지막 업데이트 {updatedLabel}
          </span>
        }
      />

      <div className="qd-a-item px-6 pt-2 pc:px-10" style={{ animationDelay: '.3s' }}>
        {override ? (
          <div className="whitespace-pre-wrap break-keep text-[16px] leading-[1.75] text-[#4E5968]">{override.content}</div>
        ) : ContentRenderer ? (
          <ContentRenderer />
        ) : null}

        <p className="mt-12 rounded-[16px] bg-[#F7F8FA] px-4 py-4 text-center text-[13px] leading-[1.7] text-[#8B95A1]">
          본 약관은 {meta?.updatedAt ?? updatedLabel}부터 시행됩니다.
          <br />
          &copy; 마이닥. All rights reserved.
        </p>
      </div>
    </div>
  );
}
