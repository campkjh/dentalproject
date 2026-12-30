import type { LoginType } from '@/lib/login-type';
import type { BookingMethod } from '@/lib/booking-methods';

export interface Product {
  bookingMethods?: BookingMethod[];
  id: string;
  title: string;
  hospitalName: string;
  hospitalId: string;
  hospitalImage?: string;
  location: string;
  price: number;
  originalPrice?: number;
  discount?: number;
  rating: number;
  reviewCount: number;
  likeCount: number;
  imageUrl: string;
  detailImageUrl?: string;
  /** 썸네일 여러 장(첫 장 = imageUrl) */
  imageUrls?: string[];
  /** 상세페이지 이미지 여러 장(위에서 아래로) */
  detailImageUrls?: string[];
  description?: string;
  tags: string[];
  category: string;
  subCategory: string;
  options?: ProductOption[];
}

export interface ProductOption {
  id: string;
  name: string;
  price: number;
}

export interface HomeBanner {
  id: string;
  title: string;
  subtitle?: string;
  imageUrl: string;
  mobileImageUrl?: string;
  targetUrl?: string;
  badgeText?: string;
  sortOrder: number;
  isActive: boolean;
  startsAt?: string;
  endsAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Hospital {
  bookingMethods?: BookingMethod[];
  id: string;
  name: string;
  category: string;
  location: string;
  phone: string;
  tags: string[];
  logoUrl?: string;
  coverImages: string[];
  introduction?: string;
  operatingHours: OperatingHour[];
  holidayNotice?: string;
  address: string;
  addressDetail?: string;
  mapUrl?: string;
  lat?: number;
  lng?: number;
  doctors: Doctor[];
  rating: number;
  reviewCount: number;
}

export interface OperatingHour {
  day: string;
  startTime?: string;
  endTime?: string;
  isClosed?: boolean;
}

export interface Doctor {
  id: string;
  name: string;
  title: string;
  specialty: string;
  hospitalName: string;
  hospitalId?: string;
  profileImage?: string;
  isOwner?: boolean;
  bio?: string;
  careers?: string[];
  certifications?: string[];
}

export interface Review {
  createdAt?: string;
  id: string;
  authorName: string;
  authorId: string;
  date: string;
  rating: number;
  content: string;
  beforeImage?: string;
  afterImage?: string;
  treatmentName: string;
  totalCost: number;
  treatmentDate: string;
  productId?: string;
  reservationId?: string;
  hospitalId?: string;
  doctorId?: string;
  doctorName?: string;
}

export interface Reservation {
  pointsUsed?: number;
  couponId?: string;
  optionId?: string;
  paymentStatus?: string | null;
  id: string;
  status: 'pending' | 'confirmed' | 'completed' | 'cancelled';
  date: string;
  productId?: string;
  productTitle: string;
  productImage: string;
  hospitalName: string;
  hospitalId: string;
  hospitalImage?: string;
  location: string;
  visitDate: string;
  /** 방문 일시(ISO) — 취소할 수 있는 날인지 계산할 때 쓴다 */
  visitAt?: string;
  reservationDate: string;
  /** 취소한 시각(ISO) */
  cancelAt?: string;
  cancelDate?: string;
  amount: number;
  customerName: string;
  customerPhone: string;
  cancelReason?: string;
  assignedDoctor?: string;
  assignedDoctorImage?: string;
  assignedDoctorTitle?: string;
  paymentMethod?: string;
  paymentType?: string;
  scheduleHistory?: ScheduleHistoryItem[];
  /** 고객이 예약내역에서 지운 예약(결제·환불 내역에는 남는다) */
  hidden?: boolean;
}

export interface ScheduleHistoryItem {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

export interface Post {
  id: string;
  boardType: 'question' | 'free' | 'dental';
  title: string;
  content: string;
  authorName: string;
  authorTitle?: string;
  authorHospital?: string;
  authorProfileImage?: string;
  authorId: string;
  isAnonymous?: boolean;
  anonymousId?: string;
  /** 비밀 상담글 — 글쓴이와 의사만 본다 */
  isSecret?: boolean;
  date: string;
  createdAt?: string;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  imageUrl?: string;
  thumbnailUrl?: string;
  tags: string[];
  hasAnswer?: boolean;
  answerCount?: number;
}

export interface Comment {
  id: string;
  postId: string;
  authorName: string;
  authorTitle?: string;
  authorHospital?: string;
  authorId: string;
  isAnonymous?: boolean;
  anonymousId?: string;
  content: string;
  date: string;
  likeCount: number;
  isReply?: boolean;
  parentCommentId?: string;
}

export interface Notification {
  id: string;
  type: 'event' | 'important' | 'recommendation' | 'info' | 'update';
  title: string;
  content: string;
  date: string;
  isRead: boolean;
  link?: string;
}

export interface Coupon {
  id: string;
  name: string;
  description: string;
  discountAmount: number;
  expiryDate?: string;
  daysLeft?: number;
  status: 'available' | 'used' | 'expired';
}

export interface PointHistory {
  id: string;
  type: 'earn' | 'use';
  description: string;
  amount: number;
  date: string;
}

export interface User {
  id: string;
  name: string;
  phone: string;
  loginType: LoginType;
  gender?: string;
  birthYear?: string;
  country?: string;
  profileImage?: string;
  points: number;
  coupons: Coupon[];
  isDoctor?: boolean;
  doctorInfo?: Doctor;
}
