import './globals.css';

export const metadata = {
  title: 'ChentoAI — 让 Codex 用上任意大模型。',
  description: 'ChentoAI 是原生 macOS 客户端，让 Codex 接入 GPT、Claude、DeepSeek、Kimi、Gemini 等任意大模型，按积分灵活使用。',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="zh-CN">
      <head>
        <noscript>
          <style>{`.reveal{opacity:1 !important;transform:none !important;}`}</style>
        </noscript>
      </head>
      <body>{children}</body>
    </html>
  );
}
