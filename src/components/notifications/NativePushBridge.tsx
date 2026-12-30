'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useStore } from '@/store';
import { nativePushLink } from '@/lib/push/policy';
import { holdAppUpdate, openOnLatest } from '@/lib/app-update';
import { useSession } from '@/lib/supabase/SessionProvider';
import { registerNativeDevice, requestNativePushRegistration, type PushWindow } from '@/lib/push/native-client';

export default function NativePushBridge() {
  const router = useRouter();
  const userId = useStore(s => s.user?.id);
  const { loading } = useSession();
  // 로그인 확인이 끝나기 전에는 알림을 받지 않는다. 받는 곳이 없으면 앱이 갖고 있다가 등록된 뒤 다시 준다(먼저 받으면 로그인 화면으로 잘못 보낸다)
  const ready = Boolean(userId) || !loading;
  useEffect(() => {
    const bridge = window as PushWindow;
    bridge.onNativePushToken = device => {
      if (!userId) return;
      void registerNativeDevice(device).catch(() => console.error('Native push registration failed'));
    };
    if (ready) bridge.onNativePushNotification = payload => {
      holdAppUpdate(30_000); // 알림이 가리키는 화면으로 옮기는 동안에는 새로고침하지 않는다
      if (!userId) { router.push('/login'); return; }
      void useStore.getState().refreshNotifications();
      void openOnLatest(nativePushLink(payload.link), link => router.push(link), link => window.location.assign(link));
    };
    const refresh = () => { if (userId && document.visibilityState === 'visible') requestNativePushRegistration(); };
    if (userId) requestNativePushRegistration();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      delete bridge.onNativePushToken;
      delete bridge.onNativePushNotification;
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [router, userId, ready]);
  return null;
}
