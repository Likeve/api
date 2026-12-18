'use client';

import { useEffect, useState } from 'react';
import { dmgFile, dmgHref } from '@/lib/models';

export default function Header() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className={`site-header${scrolled ? ' scrolled' : ''}`}>
      <div className="wrap nav">
        <a className="brand" href="#top" aria-label="ChentoAI 首页">
          <span className="brand-mark"><img src="/Assets/chentoai.svg" alt="ChentoAI" /></span>
          <span className="brand-text">
            <span className="brand-name">ChentoAI</span>
            <span className="brand-tag">CODEX, ANY MODEL</span>
          </span>
        </a>
        <nav className="nav-links" aria-label="主导航">
          <a href="#features">产品特性</a>
          <a href="#models">支持模型</a>
          <a href="#download">下载</a>
        </nav>
        <a className="btn btn-primary btn-sm" href={dmgHref} download={dmgFile}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></svg>
          下载 macOS 版
        </a>
      </div>
    </header>
  );
}
