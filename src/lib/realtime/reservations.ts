'use client';

import { useEffect, useRef } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { createClient, hasSupabaseEnv } from '@/lib/supabase/client';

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

/** 채널 이름은 권한을 확인한 서버만 알려 준다. 못 받으면 null — DB 변경 알림(RLS)과 화면 복귀 때의 새로고침만 쓴다. */
async function fetchReservationTopic(hospitalId?: string | null): Promise<string | null> {
  try {
    const query = hospitalId ? `?hospitalId=${encodeURIComponent(hospitalId)}` : '';
    const res = await fetch(`/api/realtime/reservation-topic${query}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const { topic } = (await res.json()) as { topic?: string | null };
    return topic || null;
  } catch {
    return null;
  }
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

    let channel: RealtimeChannel | null = null;
    void fetchReservationTopic(hospitalId).then((topic) => {
      if (!mounted) return;
      channel = supabase
        .channel(topic ?? `reservation-changes:${Math.random().toString(36).slice(2)}`)
        .on('broadcast', { event: 'reservation_changed' }, queueRefresh)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'reservations',
            filter,
          },
          queueRefresh
        )
        .subscribe();
    });

    if (revalidateOnFocus) {
      window.addEventListener('focus', queueRefresh);
      window.addEventListener('online', queueRefresh);
    }

    return () => {
      mounted = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      if (revalidateOnFocus) {
        window.removeEventListener('focus', queueRefresh);
        window.removeEventListener('online', queueRefresh);
      }
      if (channel) void supabase.removeChannel(channel);
    };
  }, [enabled, hospitalId, revalidateOnFocus, userId]);
}
