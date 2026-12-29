import type { Hospital, Product, Review } from '@/types';
import { categories } from '@/lib/mock-data';

const photo = (name: string) => '/images/local-preview/' + name + '.webp';
const clinics = [
  ['늘봄결치과의원', 'dental', '강남구', '신논현역', '심미치료', '야간진료'],
  ['바른선교정치과', 'dental', '송파구', '잠실역', '치아교정', '디지털 스캔'],
  ['소윤빛피부과', 'dermatology', '강남구', '압구정역', '피부 관리', '개인 관리실'],
  ['한걸음재활의학과', 'orthopedic', '마포구', '공덕역', '운동 재활', '자세 분석'],
  ['눈결안과의원', 'eye', '서초구', '교대역', '시력 검사', '토요일 진료'],
  ['숲길내과의원', 'internal', '성동구', '서울숲역', '건강검진', '오전 진료'],
  ['오후마루한의원', 'korean-medicine', '종로구', '안국역', '한방 진료', '예약제'],
  ['온빛결피부과', 'dermatology', '마포구', '합정역', '수분 관리', '예약제'],
  ['연희담치과의원', 'dental', '서대문구', '홍대입구역', '보철 상담', '구강검진'],
];

const hospitals: Hospital[] = clinics.map(([name, code, district, station, focus, extra], i) => ({
  id: 'preview-clinic-' + i, name, location: district + ' · ' + station,
  category: categories.find(c => c.id === code)!.name,
  address: '서울특별시 ' + district + ' ' + station + ' 인근', phone: '',
  tags: [focus, extra], coverImages: [photo('clinic' + i)],
  introduction: station + ' 근처에서 ' + focus + ' 중심으로 진료합니다. 첫 방문에는 상담과 검사 시간을 별도로 두고 있어요.',
  operatingHours: [...'월화수목금토일'].map((day, d) => ({
    day, isClosed: d === 6, startTime: '09:30', endTime: d === 5 ? '14:00' : i === 0 && d === 1 ? '20:30' : '18:30',
  })),
  doctors: [], rating: [4.9,4.8,4.9,4.7,4.8,4.9,4.7,4.8,4.9][i], reviewCount: 0,
}));

// 병원, 구성, 정상가, 표시가, 후기, 관심
type Entry = [number, string, string, number, number, number, number];
const services: Entry[] = [
  [0,'전문가 치아미백 1회','미백 전 구강 확인 · 치아 색상 비교 · 원내 미백',160000,99000,183,542],
  [1,'투명교정 3D 정밀진단','구강 스캔 · 교합 확인 · 교정 계획 상담',120000,79000,81,160],
  [2,'수분 충전 아쿠아필','클렌징 · 아쿠아필 · 진정 마스크',77000,39000,135,663],
  [3,'목·어깨 도수치료 40분','움직임 평가 · 일대일 도수치료 · 생활 자세 상담',110000,88000,118,410],
  [4,'안구건조 정밀검사','눈물막 검사 · 마이봄샘 촬영 · 결과 설명',60000,45000,59,114],
  [5,'직장인 기본 건강검진','신체 계측 · 혈액 및 소변 검사 · 결과 상담',130000,99000,86,286],
  [7,'얼굴 전체 초음파 관리','피부 상담 · 초음파 관리 12분 · 보습 마무리',99000,59000,207,510],
  [6,'한방 체형 상담과 추나 1회','체형 확인 · 한의사 상담 · 추나 1회',75000,55000,48,92],
  [8,'치아 스케일링과 구강검진','비보험 스케일링 · 구강검진 · 칫솔질 교육',70000,50000,96,305],
];
const bundles: Entry[] = [
  [0,'스케일링 + 전문가 미백 2회','구강검진 · 스케일링 1회 · 원내 미백 2회',390000,249000,326,133],
  [2,'윤곽 리프팅 & 진정 케어','초음파 리프팅 300샷 · 쿨링 · 진정 팩',330000,198000,287,165],
  [7,'한 달 수분 집중 관리 4회','아쿠아필 2회 · 보습 앰플 관리 2회',280000,129000,146,93],
  [3,'러너를 위한 움직임 분석 3회권','보행 촬영 1회 · 체형 분석 · 운동 교육 3회',240000,150000,163,121],
  [5,'부모님 종합검진 2인 패키지','두 분 각각 기본검진 · 복부 초음파 · 결과 상담',680000,490000,254,172],
  [4,'안경 맞추기 전 시력검사 세트','굴절 검사 · 안압 측정 · 안경 처방 상담',80000,39000,104,67],
  [8,'임플란트 사전 정밀검사','파노라마 촬영 · 치과 CT · 보철 계획 상담',150000,69000,197,135],
  [6,'온열 관리 + 추나 3회권','한방 상담 · 온열 관리 3회 · 추나 3회',210000,129000,112,66],
];

function cards(entries: Entry[], group: string): Product[] {
  return entries.map(([index,title,description,originalPrice,price,reviewCount,likeCount], i) => {
    const h = hospitals[index];
    h.reviewCount += reviewCount;
    const imageUrl = photo(group + i);
    return {
      id: 'preview-' + group + i, title, description, originalPrice, price, likeCount, reviewCount,
      discount: Math.round(100 * (1 - price / originalPrice)), hospitalName: h.name, hospitalId: h.id,
      hospitalImage: h.coverImages[0], location: h.location, imageUrl, imageUrls: [imageUrl, ...h.coverImages],
      tags: group === 'set' ? ['패키지', h.tags[0]] : h.tags, category: clinics[index][1],
      subCategory: h.tags[0], rating: h.rating,
    };
  });
}
const products = [...cards(services,'service'), ...cards(bundles,'set')];
const notes = [
  '상담할 때 색상표를 같이 보고 시작했어요. 퇴근하고 갈 수 있는 시간대가 있어서 좋았어요.',
  '스캔한 화면을 돌려 보면서 궁금했던 앞니 쪽을 자세히 물어봤어요. 상담까지 한 시간 정도 걸렸습니다.',
  '세안 공간이 따로 있고 머리끈도 준비돼 있었어요. 점심시간에 다녀오기 편했어요.',
  '책상 앞에 앉는 습관부터 물어보시더라고요. 마지막에 배운 동작은 잊어버릴까 봐 메모해 왔어요.',
  '검사실 이동할 때마다 다음 순서를 알려주셔서 처음 갔는데도 헤매지 않았어요.',
  '아침 첫 타임에 갔더니 접수가 빨랐어요. 결과를 언제 어디서 확인하는지도 문자로 받았습니다.',
  '개인실이라 조용했어요. 중간에 온도가 괜찮은지 물어봐 주셔서 편하게 이야기했어요.',
  '예약보다 십 분 정도 기다렸어요. 상담할 때 평소 운동량까지 꼼꼼하게 물어봐 주셨어요.',
  '치실을 자꾸 놓친다고 했더니 모형으로 손 잡는 위치를 보여 주셨어요. 덕분에 이해가 쉬웠어요.',
];
const reviews: Review[] = notes.map((content,i) => {
  const p = products[i];
  const createdAt = new Date(Date.now() - (i+1)*86400000).toISOString();
  const date = createdAt.slice(0,10);
  return { id: 'preview-review-' + i, productId: p.id, hospitalId: p.hospitalId, authorId: 'reader-'+i,
    authorName: ['산책중','포도씨','한낮','달리미','초점','오목이','연두콩','우디','미소씨'][i],
    content, createdAt, date, treatmentDate: date, treatmentName: p.title, totalCost: p.price, rating: i===7 ? 4 : 5 };
});
export const catalog = { hospitals, products, categories, reviews, announcements: [] };
