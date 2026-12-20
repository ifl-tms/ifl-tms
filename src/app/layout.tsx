import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "IFL-TMS", template: "%s · IFL-TMS" },
  description: "Intelligent Transportation Management System – I Freight Logistics Ltd",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#0b2545" };

// Applies the saved light/dark choice before paint to avoid a flash.
const themeScript = `try{if(localStorage.getItem('ifl-theme')==='dark')document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
