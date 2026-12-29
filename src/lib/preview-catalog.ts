import { guides } from './product-guides';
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
  doctors: [], rating: 0, reviewCount: 0,
}));

// 병원, 구성, 정상가, 표시가, 관심
type Entry = [number, string, string, number, number, number];
const services: Entry[] = [
  [0,'전문가 치아미백 1회','미백 전 구강 확인 · 치아 색상 비교 · 원내 미백',160000,99000,542],
  [1,'투명교정 3D 정밀진단','구강 스캔 · 교합 확인 · 교정 계획 상담',120000,79000,160],
  [2,'수분 충전 아쿠아필','클렌징 · 아쿠아필 · 진정 마스크',77000,39000,663],
  [3,'목·어깨 도수치료 40분','움직임 평가 · 일대일 도수치료 · 생활 자세 상담',110000,88000,410],
  [4,'안구건조 정밀검사','눈물막 검사 · 마이봄샘 촬영 · 결과 설명',60000,45000,114],
  [5,'직장인 기본 건강검진','신체 계측 · 혈액 및 소변 검사 · 결과 상담',130000,99000,286],
  [7,'얼굴 전체 초음파 관리','피부 상담 · 초음파 관리 12분 · 보습 마무리',99000,59000,510],
  [6,'한방 체형 상담과 추나 1회','체형 확인 · 한의사 상담 · 추나 1회',75000,55000,92],
  [8,'치아 스케일링과 구강검진','비보험 스케일링 · 구강검진 · 칫솔질 교육',70000,50000,305],
];
const bundles: Entry[] = [
  [0,'스케일링 + 전문가 미백 2회','구강검진 · 스케일링 1회 · 원내 미백 2회',390000,249000,133],
  [2,'윤곽 리프팅 & 진정 케어','초음파 리프팅 300샷 · 쿨링 · 진정 팩',330000,198000,165],
  [7,'한 달 수분 집중 관리 4회','아쿠아필 2회 · 보습 앰플 관리 2회',280000,129000,93],
  [3,'러너를 위한 움직임 분석 3회권','보행 촬영 1회 · 체형 분석 · 운동 교육 3회',240000,150000,121],
  [5,'부모님 종합검진 2인 패키지','두 분 각각 기본검진 · 복부 초음파 · 결과 상담',680000,490000,172],
  [4,'안경 맞추기 전 시력검사 세트','굴절 검사 · 안압 측정 · 안경 처방 상담',80000,39000,67],
  [8,'임플란트 사전 정밀검사','파노라마 촬영 · 치과 CT · 보철 계획 상담',150000,69000,135],
  [6,'온열 관리 + 추나 3회권','한방 상담 · 온열 관리 3회 · 추나 3회',210000,129000,66],
];

function cards(entries: Entry[], group: string): Product[] {
  return entries.map(([index,title,description,originalPrice,price,likeCount], i) => {
    const h = hospitals[index];

    const imageUrl = photo(group + i);
    return {
      id: 'preview-' + group + i, title, description, originalPrice, price, likeCount, reviewCount: 0,
      discount: Math.round(100 * (1 - price / originalPrice)), hospitalName: h.name, hospitalId: h.id,
      hospitalImage: h.coverImages[0], location: h.location, imageUrl, imageUrls: [imageUrl, ...h.coverImages],
      tags: group === 'set' ? ['패키지', h.tags[0]] : h.tags, category: clinics[index][1],
      subCategory: h.tags[0], rating: h.rating,
    };
  });
}
const products = [...cards(services,'service'), ...cards(bundles,'set')];
const aliases = ['귤나무','오후산책','초코칩','여름비','단추','라온','초록문','우주','모닝커피','가을숲','먼바다','햇무리','종이배','미루','새벽별','시나몬','오렌지빛','백일홍','쏠','도토리','소나기','구름빵','솔바람','가로수','파도소리','호박씨','바닐라','별무리','새싹','무화과','리본','파란달','반디','보리차','유채','연필','봄볕','클로버','별사탕'];
let serial = 0;
const reviews: Review[] = products.flatMap((p,i) => {
  const notes = guides[p.id.slice('preview-'.length)]?.slice(4) ?? [];
  return notes.map((content,j) => {
    const n = serial++;
    const createdAt = new Date(Date.UTC(2026,11,28,11) - (i*11+j*213)*3600000).toISOString();
    const date = createdAt.slice(0,10);
    return { id: 'preview-v2-'+n, productId: p.id, hospitalId: p.hospitalId, authorId: 'example-reader-'+n,
      authorName: aliases[n % aliases.length], content, createdAt, date, treatmentDate: date,
      treatmentName: p.title, totalCost: p.price, rating: (i+j)%3===0 ? 4 : 5 };
  });
}).sort((a,b)=>(b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
export const catalog = { hospitals, products, categories, reviews, announcements: [] };
