import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'LingoCore — Entrenador Personal de Inglés (SLA Local-First)',
  description:
    'Entrenador personal de inglés para hispanohablantes basado en los Cuatro Pilares de Paul Nation, FSRS, cobertura léxica NGSL 95–98% y diagnóstico contrastivo L1.',
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0b1120',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body className="min-h-screen bg-[#0b1120] text-slate-100 antialiased selection:bg-sky-500/30 selection:text-sky-100">
        {children}
      </body>
    </html>
  );
}
