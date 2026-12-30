import { redirect } from 'next/navigation';

// 예전 새 예약 알림의 주소. 어느 예약인지 담겨 있지 않으므로, 날짜와 상관없이 새 예약이 맨 위에 모이는 병원 홈으로 보낸다.
export default function LegacyHospitalAppointmentsPage() {
  redirect('/partner');
}
