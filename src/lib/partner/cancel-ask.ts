/**
 * 병원이 "취소하기"를 눌렀을 때 먼저 묻는 확인창. 예약 상세와 병원 홈이 같은 글을 쓴다.
 * 아직 취소된 것이 아니라 다음 화면에서 사유를 보내야 끝난다는 것을 여기서 알린다.
 */
export const PARTNER_CANCEL_ASK = {
  title: '정말 예약을 취소하시겠습니까?',
  message: '다음 화면에서 취소 사유를 고르고 "예약 취소하기"를 눌러야 취소가 끝나요.',
  options: { confirmText: '사유 고르기', cancelText: '닫기' },
} as const;
