import { useEffect, useState } from 'react';

/** Reveal arriving tokens smoothly, including providers that return one large chunk. */
export function useAnimatedText(text: string, generation: number) {
  const [visible, setVisible] = useState(0);
  useEffect(() => { setVisible(0); }, [generation]);
  useEffect(() => {
    if (!text) { setVisible(0); return; }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setVisible(text.length); return; }
    if (visible >= text.length) return;
    let frame = 0;
    const advance = () => { setVisible(n => Math.min(text.length, n + Math.max(1, Math.ceil((text.length - n) / 8)))); frame = requestAnimationFrame(advance); };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [text, generation, visible]);
  return text.slice(0, visible);
}
