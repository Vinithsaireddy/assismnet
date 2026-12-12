import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SentinelEval | Proctored Technical Assessment Platform",
  description:
    "Secure, authoritative-timed technical coding assessment platform with transparent integrity telemetry and reviewer audit controls.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-slate-950 text-slate-100 font-sans">
        {children}
      </body>
    </html>
  );
}
