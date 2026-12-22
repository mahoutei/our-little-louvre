import { useEffect, useEffectEvent } from 'react';
import type { Collection } from '../../shared/types';

// Signed URLs last six hours. Refresh early and ignore results from superseded snapshots.
export function useCollectionRefresh(snapshot: object | undefined, read: () => Promise<Collection | undefined>, update: (value: Collection) => void) {
  const fetchLatest = useEffectEvent(read);
  const apply = useEffectEvent(update);
  useEffect(() => {
    if (!snapshot) return;
    const due = Date.now() + 5 * 60 * 60 * 1000;
    let active = true;
    let pending = false;
    async function refresh() {
      if (document.hidden || pending || Date.now() < due) return;
      pending = true;
      try {
        const next = await fetchLatest();
        if (active && next) apply(next);
      } catch {
        // Keep the last working collection and retry when the connection returns.
      } finally {
        pending = false;
      }
    }
    const timer = window.setInterval(refresh, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('online', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [snapshot]);
}
