// app/components/CountUp.tsx
"use client";
import React, { useEffect, useRef, useState } from "react";

type Props = {
  value: number;
  duration?: number;          // ms
  formatter?: (n: number) => string; // if omitted, raw int
};

export default function CountUp({ value, duration = 800, formatter }: Props) {
  const [display, setDisplay] = useState(0);
  const fromRef = useRef(0);
  const toRef = useRef(value);
  const raf = useRef<number>();

  useEffect(() => {
    const from = fromRef.current;
    const to = value;
    toRef.current = to;
    const start = performance.now();
    const anim = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3); // easeOutCubic
      setDisplay(from + (to - from) * eased);
      if (p < 1) raf.current = requestAnimationFrame(anim);
      else fromRef.current = to;
    };
if (raf.current) cancelAnimationFrame(raf.current);   
 raf.current = requestAnimationFrame(anim);
    return () => { if (raf.current) cancelAnimationFrame(raf.current); };
  }, [value, duration]);

  return <>{formatter ? formatter(display) : Math.round(display)}</>;
}
