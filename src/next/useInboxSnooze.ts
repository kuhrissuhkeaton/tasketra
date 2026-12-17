import { useEffect, useState } from "react";

type Snoozes = Record<string, number>;
const key = (userId: string) => `tasketra-inbox-snooze:${userId}`;

function read(userId: string, now: number): Snoozes {
  try {
    const raw = JSON.parse(localStorage.getItem(key(userId)) ?? "{}");
    return Object.fromEntries(Object.entries(raw).filter(([, until]) => typeof until === "number" && Number.isFinite(until) && until > now)) as Snoozes;
  } catch {
    return {};
  }
}

export function useInboxSnooze(userId: string) {
  const [entries, setEntries] = useState(() => ({ userId, items: read(userId, Date.now()) }));
  const [now, setNow] = useState(Date.now);
  const items = entries.userId === userId ? entries.items : read(userId, now);
  const next = Math.min(...Object.values(items).filter((until) => until > now));

  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timeout = window.setTimeout(() => setNow(Date.now()), Math.max(1, next - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [next]);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== key(userId)) return;
      const time = Date.now();
      setEntries({ userId, items: read(userId, time) });
      setNow(time);
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [userId]);

  function change(id: string, until: number | null) {
    const time = Date.now();
    const nextItems = Object.fromEntries(Object.entries(items).filter(([itemId, value]) => itemId !== id && value > time));
    if (until !== null) nextItems[id] = until;
    setEntries({ userId, items: nextItems });
    setNow(time);
    try { localStorage.setItem(key(userId), JSON.stringify(nextItems)); } catch { /* The in-page state still works. */ }
  }

  return { until: (id: string) => (items[id] > now ? items[id] : null), change };
}
