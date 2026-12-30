'use client';

import Modal from './Modal';
import Toast from './Toast';
import BottomNav from './BottomNav';
import { SessionProvider } from '@/lib/supabase/SessionProvider';
import AppInteractions from './AppInteractions';
import IdentityGate from '@/components/auth/IdentityGate';
import SheetDragClose from './SheetDragClose';
import NativePushBridge from '@/components/notifications/NativePushBridge';
import AppUpdater from './AppUpdater';

export default function Providers({ children }: { children?: React.ReactNode }) {
  return (
    <SessionProvider>
      {children}
      <BottomNav />
      <Modal />
      <Toast />
      <AppInteractions />
      <NativePushBridge />
      <IdentityGate />
      <SheetDragClose />
      <AppUpdater />
    </SessionProvider>
  );
}
