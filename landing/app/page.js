import Header from '@/components/Header';
import Orb from '@/components/Orb';
import Reveal from '@/components/Reveal';
import { dmgFile, dmgHref, models } from '@/lib/models';

const features = [
  {
    title: 'Codex × 任意大模型',
    desc: 'GPT-6.3 Astra、Claude Opus 5.5、DeepSeek V4 Pro、Kimi K3.1 Pro、Gemini 4 Carbon，在 Codex 中随时切换。',
    icon: (
      <>
        <path d="m12 2 9 4.5-9 4.5L3 6.5 12 2Z" />
        <path d="m3 12 9 4.5 9-4.5" />
        <path d="m3 17.5 9 4.5 9-4.5" />
      </>
    ),
  },
  {
    title: '积分额度，心中有数',
    desc: '剩余积分、使用百分比与总积分一目了然，让每一次模型调用都清晰可控。',
    icon: <path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2Z" />,
  },
  {
    title: '独立工作空间',
    desc: '保留原有 Codex 配置与使用习惯，登录即进入属于你的 AI 工作空间，无需重新配置。',
    icon: (
      <>
        <path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
  },
  {
    title: '兑换积分，即刻生效',
    desc: '输入积分兑换码完成兑换，自动跳转工作台，马上用任意模型驱动 Codex。',
    icon: (
      <>
        <path d="M3 11h18v9H3z" />
        <path d="M3 7h18v4H3z" />
        <path d="M12 7v13" />
        <path d="M12 7c-1.5 0-4-.6-4-2.5S10.5 2 12 7Z" />
        <path d="M12 7c1.5 0 4-.6 4-2.5S13.5 2 12 7Z" />
      </>
    ),
  },
  {
    title: '使用记录，清晰可查',
    desc: '每一次调用、积分消耗与额度变化都有迹可循，随时回看自己的工作轨迹。',
    icon: (
      <>
        <path d="M4 20V10" />
        <path d="M10 20V4" />
        <path d="M16 20v-7" />
        <path d="M22 20H2" />
      </>
    ),
  },
  {
    title: '原生 macOS 体验',
    desc: 'SwiftUI 原生构建，轻巧快速、细节克制，与你的桌面融为一体。',
    icon: (
      <>
        <rect x="2.5" y="4" width="19" height="16" rx="3" />
        <path d="m7 9 3 3-3 3" />
        <path d="M13 15h4" />
      </>
    ),
  },
];

function DownloadIcon({ size = 19 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 21h14" />
    </svg>
  );
}

function WindowsIcon({ size = 17 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M3 5.4 10.4 4.4v7.1H3V5.4Zm8.4-1.1L21 3v8.5h-9.6V4.3ZM3 12.5h7.4v7.1L3 18.6v-6.1Zm8.4 0H21V21l-9.6-1.3v-7.2Z" />
    </svg>
  );
}

export default function Home() {
  return (
    <>
      <Header />

      <main id="top">
        {/* Hero */}
        <section className="hero">
          <div className="wrap hero-grid">
            <div className="hero-copy">
              <span className="eyebrow"><span className="pulse-dot" />原生 macOS 客户端 · 为 Codex 解锁任意大模型</span>
              <h1>让 Codex，<br />用上任意大模型<span className="accent">。</span></h1>
              <p className="hero-sub">把 GPT、Claude、DeepSeek、Kimi、Gemini 接进你的 Codex 工作流。<br />保留原有习惯，按积分灵活使用，随时切换。</p>
              <div className="hero-actions">
                <a className="btn btn-primary btn-lg" href={dmgHref} download={dmgFile}>
                  <DownloadIcon />
                  下载 ChentoAI for macOS
                </a>
                <button type="button" className="btn btn-disabled btn-lg" disabled>
                  <WindowsIcon />
                  ChentoAI for Windows
                  <span className="soon-badge">即将上线</span>
                </button>
              </div>
              <div className="hero-meta">
                <span>macOS 原生应用</span>
                <span className="sep" />
                <span>ChentoAI-0.4.0.dmg · 1.4 MB</span>
                <span className="sep" />
                <span>免费下载</span>
              </div>
            </div>

            <Orb />
          </div>
        </section>

        {/* Logo strip */}
        <section className="logo-strip" aria-label="支持的模型">
          <div className="wrap">
            <div className="logo-strip-inner">
              <span className="logo-strip-label">Codex 可用模型</span>
              <div className="marquee">
                <div className="marquee-track">
                  {[...models, ...models].map((m, i) => (
                    <span className="marquee-item" key={`${m.id}-${i}`}>
                      <img src={m.mark} alt="" />
                      {m.name}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section className="features" id="features">
          <div className="wrap">
            <Reveal className="section-head">
              <span className="section-kicker">FEATURES</span>
              <h2>一个 Codex，<br />用上所有好模型。</h2>
              <p>ChentoAI 是 Codex 的多模型入口：统一接入主流大模型，积分额度清晰可控，保留原有配置与习惯，把复杂留给工具，把专注还给你。</p>
            </Reveal>
            <div className="feature-grid">
              {features.map((f, i) => (
                <Reveal as="article" className="feature-card" delay={(i % 3) * 70} key={f.title}>
                  <div className="feature-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {f.icon}
                    </svg>
                  </div>
                  <h3>{f.title}</h3>
                  <p>{f.desc}</p>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* Models */}
        <section className="models" id="models">
          <div className="wrap">
            <Reveal className="section-head">
              <span className="section-kicker">SUPPORTED MODELS</span>
              <h2>一个 Codex，<br />连接所有好模型。</h2>
              <p>无需反复切换账号、订阅与工具。把你常用的大模型都接进同一个入口，让 Codex 按你的心意工作。</p>
            </Reveal>
            <div className="model-grid">
              {models.map((m, i) => (
                <Reveal as="article" className="model-card" delay={(i % 3) * 70} key={m.id}>
                  <div className="model-logo"><img src={m.mark} alt={m.vendor} /></div>
                  <h3>{m.name}</h3>
                  <p>{m.vendor}</p>
                </Reveal>
              ))}
            </div>
            <Reveal className="models-foot">
              <span className="dot" />
              启动后可在 Codex 中自由切换更多模型
            </Reveal>
          </div>
        </section>

        {/* Download */}
        <section className="download" id="download">
          <div className="wrap">
            <Reveal className="download-card">
              <div className="download-mark"><img src="/Assets/chentoai.svg" alt="ChentoAI" /></div>
              <h2>让 Codex，<br />用上你想用的模型。</h2>
              <p>下载 ChentoAI，登录并兑换积分额度，在几秒内连接任意大模型，开启你的专属 AI 工作空间。</p>
              <div className="download-actions">
                <a className="btn btn-primary btn-lg" href={dmgHref} download={dmgFile}>
                  <DownloadIcon />
                  下载 {dmgFile}
                </a>
                <button type="button" className="btn btn-disabled btn-lg" disabled>
                  <WindowsIcon />
                  ChentoAI for Windows
                  <span className="soon-badge">即将上线</span>
                </button>
                <span className="download-note">macOS · DMG · 1.4 MB · 版本 0.4.0</span>
              </div>
              <div className="steps">
                <div className="step">
                  <span className="step-num">1</span>
                  <h4>下载并打开 DMG</h4>
                  <p>点击上方按钮下载 ChentoAI-0.4.0.dmg，双击打开磁盘映像。</p>
                </div>
                <div className="step">
                  <span className="step-num">2</span>
                  <h4>拖入「应用程序」</h4>
                  <p>把 ChentoAI 拖到 Applications 文件夹，完成安装。</p>
                </div>
                <div className="step">
                  <span className="step-num">3</span>
                  <h4>启动并兑换积分</h4>
                  <p>打开客户端，登录账号并输入积分兑换码兑换积分额度，即刻进入工作台。</p>
                </div>
              </div>
              <div className="unsigned-tip">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></svg>
                <span>本应用使用本机临时签名，未做 Apple 公证。首次打开若提示「无法验证开发者」，请在访达中右键点击 ChentoAI 并选择「打开」即可。</span>
              </div>
            </Reveal>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="wrap footer-inner">
          <div className="footer-brand">
            <span className="brand-mark"><img src="/Assets/chentoai.svg" alt="ChentoAI" /></span>
            <span>ChentoAI</span>
            <span className="footer-meta">CODEX, ANY MODEL</span>
          </div>
          <div className="footer-meta">ChentoAI / 0.4.0 · 为 macOS 原生打造</div>
        </div>
      </footer>
    </>
  );
}
