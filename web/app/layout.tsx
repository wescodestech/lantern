import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "Lantern After Hours",
  description: "Night operations board for transport and bed requests",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
