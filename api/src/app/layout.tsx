import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ChooLink API",
  description: "REST API for the ChooLink food marketplace",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
