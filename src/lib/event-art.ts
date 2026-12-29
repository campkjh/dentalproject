import type { Product } from '@/types';

// The first photo is the card and banner. The second is the full-width editorial photograph.
const testId = '4c7affe9-3d82-4e77-8b04-17ebfefff99f';
type Art = [string,string,string,string,string,string,string,string,string];
const art: Record<string, Art> = {
  service0:['#0b5856','#d7f4ed','SMILE','자연스럽게 웃는 순간','전문가 치아미백','1회','밝기를 정하는 기준','원하는 색을 말로 설명하기 어렵다면 색상표에서 가까운 톤을 골라보세요. 앞니의 기존 보철물도 함께 확인해요.','미백 전후 색상 기록'],
  service1:['#204b86','#dcedff','ALIGN','다른 각도로 만나는 내 치아','투명교정 정밀진단','3D','교정은 진단부터','앞니만 보이는 정면 사진과 달리 스캔 자료에서는 안쪽 치아의 배열도 볼 수 있어요. 원하는 변화와 실제 계획을 비교해 보세요.','교정 장치 제작비 별도'],
  service2:['#036477','#d7f8fb','AQUA','내 피부에 맞춘 물빛 케어','수분 충전 아쿠아필','1회','코부터 턱까지','세안 후 유독 신경 쓰이는 곳을 먼저 짚어 보세요. 관리를 원하는 부위와 피하고 싶은 곳을 나누어 상담할 수 있어요.','진정 마스크 포함'],
  service3:['#2b564b','#dcece0','MOVE','책상 앞에서 굳은 하루','목·어깨 도수치료','40분','움직임을 보는 시간','목을 돌릴 때와 팔을 올릴 때, 언제 불편한지 알려 주세요. 자주 쓰는 의자와 모니터 위치도 상담의 실마리가 됩니다.','일대일 움직임 평가'],
  service4:['#254d7b','#e4efff','FOCUS','화면을 오래 보는 당신에게','안구건조 정밀검사','2종','눈물막과 마이봄샘','눈물막 검사와 눈꺼풀의 기름샘 촬영을 함께 진행해요. 렌즈를 착용한 날과 안경을 쓴 날의 차이도 기록해 보세요.','촬영 결과 상담 포함'],
  test:['#193c78','#dfeaff','CHECKOUT','테스트병원 내과','예약·결제 테스트','200원','결제 전에 멈춰도 돼요','화면만 살펴본다면 금액을 확인한 뒤 결제창을 닫으세요. 최종 승인을 하면 실제로 금액이 청구될 수 있어요.','실제 검진 제공 안 함'],
  service6:['#884a38','#ffebe0','SOFT','하루 중 잠깐의 쉼','얼굴 초음파 관리','12분','12분은 기기 사용 시간','세안과 상담, 보습 마무리 시간은 따로 필요해요. 다음 일정이 있다면 전체 소요 시간을 먼저 물어보세요.','보습 마무리 포함'],
  service7:['#69442d','#f3e7d7','BALANCE','평소 자세를 살피는 시간','한방 상담과 추나','1회','어느 동작이 불편한가요?','오래 앉았다 일어날 때, 고개를 돌릴 때처럼 일상에서 불편했던 순간을 떠올려 보세요. 상담에서 동작의 범위를 정해요.','한의사 상담 포함'],
  service8:['#144c77','#dfefff','CLEAN','매일 하는 양치도 꼼꼼하게','스케일링과 검진','1회','칫솔이 닿지 않는 곳','검진 후 치아 모형을 보며 평소 놓치기 쉬운 어금니 안쪽과 치아 사이를 확인해요. 평소 쓰는 칫솔도 상담에 참고할 수 있어요.','비보험 기준'],
  set0:['#095e58','#c9f6eb','BRIGHT','검진부터 두 번째 미백까지','스케일링 + 미백','2회','한 번의 검진, 두 번의 미백','스케일링은 한 번, 원내 미백은 두 번 포함돼요. 첫 방문 때 기록한 색상을 기준으로 다음 회차에 비교해 보세요.','스케일링 1회 포함'],
  set1:['#563667','#efe2fc','CONTOUR','부위별로 세우는 계획','리프팅 & 진정','300샷','숫자보다 먼저, 관리 부위','상담에서 얼굴의 어느 부위에 몇 샷을 배분할지 확인하세요. 관리 후 쿨링과 진정 팩이 이어지는 구성이에요.','쿨링과 진정 팩 포함'],
  set2:['#943e61','#ffe3ee','DEW','한 달의 보습 루틴','수분 집중 관리','4회','두 가지 관리를 번갈아','아쿠아필 두 번과 앰플 관리 두 번으로 구성했어요. 자주 비우는 요일을 미리 정하고 방문 일정을 맞춰 보세요.','한 달 동안 방문 4회'],
  set3:['#153fa0','#dce8ff','STRIDE','발을 딛는 순간부터','러너 움직임 분석','3회','걷는 내 모습을 영상으로','한 번의 보행 촬영과 세 번의 운동 교육을 구분해요. 달리기 거리와 평소 코스를 함께 알려주면 상담하기 편해요.','보행 촬영 1회 포함'],
  set4:['#6b4c27','#fff0d4','TOGETHER','함께 정하는 검진 일정','부모님 종합검진','2인','두 분을 위한 각자의 검진','두 분 모두 기본검진과 복부 초음파, 결과 상담이 포함돼요. 준비 사항과 검사 결과는 각자 따로 안내받으세요.','표시 가격은 두 분 합계'],
  set5:['#4d4277','#ebe7fa','VISION','매일 마주하는 거리에 맞춰','안경 처방 검사','3단계','책과 모니터 사이','주로 보는 화면까지의 거리와 안경을 쓰는 상황을 비교해요. 독서용과 운전용을 따로 쓴다면 둘 다 챙겨 보세요.','안경 제작비 별도'],
  set6:['#123986','#dceaff','PLAN','치료를 결정하기 전에','임플란트 정밀검사','2종','영상으로 살펴보는 계획','파노라마와 치과 CT를 바탕으로 보철 계획을 상의해요. 검사 비용과 이후의 수술 비용을 구분해서 확인하세요.','수술 및 보철물 비용 별도'],
  set7:['#5c4535','#efe5d8','WARM','따뜻하게 시작하는 시간','온열 관리 + 추나','3회','매회 온열과 추나를 함께','총 세 번의 방문에 온열 관리와 추나가 각각 한 번씩 포함돼요. 직전 방문 때 불편했던 동작을 다음 상담에 알려 주세요.','온열 3회와 추나 3회'],
};

export function eventArt(id: string) {
  const key = id === testId ? 'test' : id.startsWith('preview-') ? id.slice(8) : '';
  if (!Object.hasOwn(art,key)) return null;
  const [ink,tint,word,kicker,title,quantity,focus,explanation,extra] = art[key];
  return { key,ink,tint,word,kicker,title,quantity,focus,explanation,extra,
    cover: '/images/events/'+key+'-cover.webp', detail: '/images/events/'+key+'-detail.webp',
    original: '/images/local-preview/'+(key==='test'?'service5':key)+'.webp' };
}

export function eventPhotos(product:Product):Product {
  const design = eventArt(product.id);
  if (!design || (design.key === 'test' && product.price !== 200)) return product;
  return { ...product, imageUrl: design.cover, imageUrls: [design.cover,design.detail,design.original] };
}
