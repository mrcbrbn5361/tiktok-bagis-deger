import { useEffect, useRef, useState } from 'react';

/** Hedef değere yumuşak bir sayı animasyonuyla yaklaşır. */
export function useCountUp(target: number, durationMs = 700): number {
  const [value, setValue] = useState(target);
  const displayed = useRef(target);

  useEffect(() => {
    const from = displayed.current;
    if (from === target) return undefined;

    let frame = 0;
    const start = performance.now();
    const step = (now: number): void => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      const current = Math.round(from + (target - from) * eased);
      displayed.current = current;
      setValue(current);
      if (progress < 1) frame = requestAnimationFrame(step);
    };

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs]);

  return value;
}
