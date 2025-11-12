import { useEffect } from 'react';
import { supabase } from './supabase';

export function useRealtime(roomId: string, onStateUpdate: (data: any) => void) {
  useEffect(() => {
    if (!roomId) return;

    const channel = supabase.channel(`room:${roomId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'state',
        filter: `room_id=eq.${roomId}`,
      }, payload => onStateUpdate(payload.new))
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [roomId, onStateUpdate]);
}
