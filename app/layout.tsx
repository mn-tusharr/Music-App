import type { Metadata, Viewport } from "next";
import { Baloo_2, Mukta } from "next/font/google";
import "./globals.css";
import { Suspense } from "react";
import Sidebar from "./Shell";

const head = Baloo_2({ subsets: ["latin", "devanagari"], variable: "--head" });
const body = Mukta({ subsets: ["latin", "devanagari"], weight: ["400", "600"], variable: "--body" });

export const metadata: Metadata = { title: "Half Song" };
export const viewport: Viewport = { viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${head.variable} ${body.variable}`}>
      <body><Suspense><Sidebar /></Suspense><div className="content">{children}</div></body>
    </html>
  );
}