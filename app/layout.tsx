import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ComMan · 群像",
  description: "把每个 Agent 当作具体的人：透明配置人格、共同故事背景与工具。",
  openGraph: {
    title: "ComMan · 群像",
    description: "让每个 Agent 成为具体的人。",
    type: "website",
    images: [{ url: "/og.png", width: 1536, height: 1024, alt: "ComMan 多 Agent 工作室" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "ComMan · 群像",
    description: "透明配置人格、共同故事背景与工具的多 Agent 工作室。",
    images: ["/og.png"],
  },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

// Applying the stored appearance before first paint avoids a light flash on a
// dark desktop. It runs ahead of hydration, so React never renders the wrong one.
const themeBootstrap = `(function(){try{var s=localStorage.getItem("comman-theme");document.documentElement.dataset.theme=s||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");}catch(e){document.documentElement.dataset.theme="light";}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
