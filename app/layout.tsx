import type { Metadata, Viewport } from "next";
import "./globals.css";
import "leaflet/dist/leaflet.css";
import "./mobile-polish.css";
import "./wheel-screen.css";
import "./refresh.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f0e5e0" },
    { media: "(prefers-color-scheme: dark)", color: "#201a1d" },
  ],
};

export const metadata: Metadata = {
  title: "饭桶北大",
  description: "想吃什么，查饭桶北大。查询北大菜品、食堂和开餐时间，查看地图，记录美食并用转盘决定吃什么。",
  icons: {
    icon: { url: "/favicon.svg", type: "image/svg+xml" },
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
