import { useEffect, useState } from "react";

/**
 * Seconds after the school's midnight, ticking on from the server's wall time (`now`, such as
 * "2026-12-09T10:00:00") read at `readAt`. A device with a wrong clock or time zone still counts right.
 */
export function useSchoolClock(now: string, readAt: number, everyMs = 1000) {
  const [here, setHere] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setHere(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  const at = now.slice(11).split(":").map(Number);
  const seconds = (at[0] ?? 0) * 3600 + (at[1] ?? 0) * 60 + (at[2] ?? 0);
  return seconds + Math.max(0, Math.floor((here - readAt) / 1000));
}
