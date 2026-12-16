import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { UiCopy } from "@/components/UiCopy";
import "./globals.css";
import "./liquid-glass.css";
import "./pearl-theme.css";

export const metadata: Metadata = {
  title: "כתבי דעת — עמדת מסמכים",
  description:
    "כתבי דעת — עמדת מסמכים, איתור, תצוגה והדפסה מקבצים מקומיים ומ-Google Drive",
  icons: { icon: "/182b1da6-2942-43c4-8971-c140c46ee0b8.jfif", apple: "/182b1da6-2942-43c4-8971-c140c46ee0b8.jfif" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f9ece0",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Frank+Ruhl+Libre:wght@500;700;900&family=Heebo:wght@400;500;600;700;800;900&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="pearl-theme overflow-hidden antialiased">
        {children}
        <UiCopy />
      </body>
    </html>
  );
}
