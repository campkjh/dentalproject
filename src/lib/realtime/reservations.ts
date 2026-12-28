'use client';

import { useEffect, useRef } from 'react';
import { createClient, hasSupabaseEnv } from '@/lib/supabase/client';
import { subscribeReservationChanges } from '@/lib/realtime/reservation-channels';

const RESERVATION_REALTIME_DEBOUNCE_MS = 250;

type ReservationRealtimeOptions = {
  enabled?: boolean;
  hospitalId?: string | null;
  userId?: string | null;
  onChange: () => void | Promise<void>;
  revalidateOnFocus?: boolean;
};

function getReservationFilter({ hospitalId, userId }: Pick<ReservationRealtimeOptions, 'hospitalId' | 'userId'>) {
  if (hospitalId) return `hospital_id=eq.${hospitalId}`;
  if (userId) return `user_id=eq.${userId}`;
  return null;
}

export function useReservationRealtimeRefresh({
  enabled = true,
  hospitalId,
  userId,
  onChange,
  revalidateOnFocus = true,
}: ReservationRealtimeOptions) {
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const filter = getReservationFilter({ hospitalId, userId });
    if (!enabled || !filter || !hasSupabaseEnv()) return;

    const supabase = createClient();
    let mounted = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const queueRefresh = () => {
      if (!mounted) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (mounted) void onChangeRef.current();
      }, RESERVATION_REALTIME_DEBOUNCE_MS);
    };

    const subscription = subscribeReservationChanges(supabase, { filter, hospitalId, onSignal: queueRefresh });
    const revalidate = () => {
      subscription.reconnect();
      queueRefresh();
    };

    if (revalidateOnFocus) {
      window.addEventListener('focus', revalidate);
      window.addEventListener('online', revalidate);
    }

    return () => {
      mounted = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      if (revalidateOnFocus) {
        window.removeEventListener('focus', revalidate);
        window.removeEventListener('online', revalidate);
      }
      subscription.unsubscribe();
    };
  }, [enabled, hospitalId, revalidateOnFocus, userId]);
}
