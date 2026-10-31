"use client";

import { useEffect, useState } from "react";
import { formatLongDate, formatTime } from "../format";

/** Date et heure de Bruxelles, mises à jour chaque minute. */
export function Clock({ initial }: { initial: string }) {
  const [now, setNow] = useState(() => new Date(initial));
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const timer = setInterval(tick, 15_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      <span>{formatLongDate(now)}</span>
      <time className="clock" dateTime={now.toISOString()}>
        {formatTime(now)}
      </time>
    </>
  );
}
