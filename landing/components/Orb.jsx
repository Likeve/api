'use client';

import { useEffect, useRef, useState } from 'react';
import { models } from '@/lib/models';

export default function Orb() {
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState('idle');
  const stageRef = useRef(null);
  const orbRef = useRef(null);

  // 3D parallax on hover
  useEffect(() => {
    const stage = stageRef.current;
    const orb = orbRef.current;
    if (!stage || !orb) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const reset = () => {
      orb.style.transform = '';
      stage.style.setProperty('--px', '0');
      stage.style.setProperty('--py', '0');
    };
    const onMove = (e) => {
      if (reduceMotion.matches) return;
      const r = stage.getBoundingClientRect();
      const x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      const y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
      stage.style.setProperty('--px', x.toFixed(3));
      stage.style.setProperty('--py', y.toFixed(3));
      orb.style.transform = `rotateY(${(x * 11).toFixed(2)}deg) rotateX(${(-y * 11).toFixed(2)}deg) scale(0.97)`;
    };

    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerleave', reset);
    stage.addEventListener('pointercancel', reset);
    return () => {
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerleave', reset);
      stage.removeEventListener('pointercancel', reset);
    };
  }, []);

  // 45° slide-in / slide-out model carousel every 2.8s
  useEffect(() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let swapTimeout = null;
    let intervalId = null;
    let rafA = null;
    let rafB = null;

    const swap = () => {
      if (reduceMotion.matches) return;
      setPhase('leaving');
      swapTimeout = setTimeout(() => {
        setIndex((i) => (i + 1) % models.length);
        setPhase('entering');
        rafA = requestAnimationFrame(() => {
          rafB = requestAnimationFrame(() => setPhase('idle'));
        });
      }, 300);
    };

    const start = () => {
      clearInterval(intervalId);
      intervalId = null;
      if (reduceMotion.matches) {
        setPhase('idle');
        return;
      }
      intervalId = setInterval(swap, 2800);
    };

    start();
    if (reduceMotion.addEventListener) reduceMotion.addEventListener('change', start);
    else if (reduceMotion.addListener) reduceMotion.addListener(start);

    return () => {
      clearInterval(intervalId);
      clearTimeout(swapTimeout);
      cancelAnimationFrame(rafA);
      cancelAnimationFrame(rafB);
      if (reduceMotion.removeEventListener) reduceMotion.removeEventListener('change', start);
      else if (reduceMotion.removeListener) reduceMotion.removeListener(start);
    };
  }, []);

  const model = models[index];

  return (
    <div className="orb-stage" ref={stageRef} aria-label="模型光环展示">
      <div className="orb" ref={orbRef}>
        <div className="orb-dash orb-dash-outer" />
        <div className="orb-dash orb-dash-inner" />
        <div className="orb-core">
          <div className="orb-progress" />
          <div className="orb-carousel">
            <div className={`orb-model${phase === 'leaving' ? ' is-leaving' : ''}${phase === 'entering' ? ' is-entering' : ''}`}>
              <img src={model.mark} alt="" />
              <span>{model.name}</span>
            </div>
          </div>
        </div>
        <svg className="orb-sparkle" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 0c.7 6.5 4.8 10.6 12 12-7.2 1.4-11.3 5.5-12 12-.7-6.5-4.8-10.6-12-12C7.2 10.6 11.3 6.5 12 0z" fill="#1A1A1C" />
        </svg>
        <span className="orb-dot" />
      </div>
    </div>
  );
}
