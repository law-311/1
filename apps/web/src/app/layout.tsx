import type { Metadata } from "next";
import "./globals.css";
import { InternalHeader } from "@/components/internal-header";

export const metadata: Metadata = {
  title: "منصة إدارة الخدمات المتكاملة",
  description: "نظام موحد لإدارة الخدمات القانونية والمحاسبية والضريبية وبوابة العملاء",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar" dir="rtl">
      <body><InternalHeader />{children}</body>
    </html>
  );
}