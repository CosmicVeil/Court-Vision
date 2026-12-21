import { useEffect, useRef, useState } from 'react';

const easeOutCubic = t => 1 - (1 - t) ** 3;

// Counts a number up from 0 the first time its element scrolls into view. Decorative: callers
// should keep the real value in the DOM for screen readers. Reduced motion, or a browser without
// IntersectionObserver, shows the final value straight away.
export default function useCountUp(target, { duration = 900 } = {}) {
  const ref = useRef(null);
  const end = Number(target) || 0;
  const [value, setValue] = useState(0);

  useEffect(() => {
    const element = ref.current;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!element || reduced || typeof IntersectionObserver === 'undefined') {
      setValue(end);
      return undefined;
    }
    let frame = 0;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      const start = performance.now();
      const tick = now => {
        const progress = Math.min(1, (now - start) / duration);
        setValue(Math.round(end * easeOutCubic(progress)));
        if (progress < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }, { threshold: 0.4 });
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [end, duration]);

  return [ref, value];
}
