'use client';

import { useEffect, useRef } from 'react';
import { BEFORE_UPDATE_EVENT } from '@/lib/app-update';

// 새 버전으로 바뀌며 새로고침될 때만 고른 날짜·탭을 이어 준다. 평소에 화면을 새로 열면 처음 상태 그대로다.
const PREFIX = 'mydoc:keep:';
const KEEP_MS = 60_000;

/** 새로고침 직전에 남긴 값. 없거나 오래됐으면 null */
export function keptOnUpdate<T>(key: string): T | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PREFIX + key) ?? 'null') as { at: number; value: T } | null;
    return saved && Date.now() - saved.at < KEEP_MS ? saved.value : null;
  } catch { return null; }
}

export function useKeepOnUpdate<T>(key: string, value: T) {
  const latest = useRef(value);
  useEffect(() => { latest.current = value; });
  useEffect(() => {
    try { sessionStorage.removeItem(PREFIX + key); } catch { /* 저장소 막힘 */ }
    const save = () => { try { sessionStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), value: latest.current })); } catch { /* 저장소 막힘 */ } };
    window.addEventListener(BEFORE_UPDATE_EVENT, save);
    return () => window.removeEventListener(BEFORE_UPDATE_EVENT, save);
  }, [key]);
}
