import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plus-jakarta',
  display: 'swap',
});

const jetBrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Relay: Live Dual-Model Dialogue Studio',
  description:
    'Watch two language models converse automatically in real time, steer them mid-dialogue, and save sessions to the cloud.',
  openGraph: {
    title: 'Relay: Live Dual-Model Dialogue Studio',
    description:
      'Watch two language models converse automatically in real time, steer them mid-dialogue, and save sessions to the cloud.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Relay: Live Dual-Model Dialogue Studio',
    description:
      'Watch two language models converse automatically in real time, steer them mid-dialogue, and save sessions to the cloud.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`dark ${plusJakarta.variable} ${jetBrainsMono.variable}`}
    >
      <body
        suppressHydrationWarning
        className="bg-[#141413] text-[#F5F5F7] font-sans antialiased selection:bg-[#8AB4F8]/25 selection:text-[#F5F5F7]"
      >
        {children}
      </body>
    </html>
  );
}
