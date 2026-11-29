/** One-shot confetti burst (DOM + Web Animations, no dependency). Skipped when the user prefers reduced motion. */
const COLORS = ['#FF5C7A', '#7C5CFF', '#C6F432', '#FFB84D', '#4DD2FF', '#ffffff'];

export function confetti(x = window.innerWidth / 2, y = window.innerHeight * 0.6, count = 46) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:200;overflow:hidden';
  document.body.appendChild(layer);
  let done = 0;
  for (let i = 0; i < count; i++) {
    const p = document.createElement('i');
    const size = 6 + Math.random() * 7;
    p.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${size}px;height:${size * (Math.random() > .5 ? 1 : .5)}px;background:${COLORS[i % COLORS.length]};border-radius:${Math.random() > .6 ? '50%' : '2px'}`;
    layer.appendChild(p);
    const ang = -Math.PI / 2 + (Math.random() - .5) * Math.PI * 1.1;
    const v = 160 + Math.random() * 260;
    const dx = Math.cos(ang) * v, dy = Math.sin(ang) * v;
    p.animate([
      { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
      { transform: `translate(${dx}px,${dy}px) rotate(${Math.random() * 360}deg)`, opacity: 1, offset: .45 },
      { transform: `translate(${dx * 1.25}px,${dy + 340}px) rotate(${Math.random() * 720}deg)`, opacity: 0 },
    ], { duration: 1100 + Math.random() * 600, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' })
      .onfinish = () => { if (++done === count) layer.remove(); };
  }
}
