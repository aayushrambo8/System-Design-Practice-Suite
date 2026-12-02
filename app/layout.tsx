import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "System Design Practice Suite",
  description: "Hands-on system design practice, powered by deterministic Rust simulations.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
