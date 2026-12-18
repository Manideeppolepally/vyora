import './style.css'
export const metadata = {
  title: 'vyora · Workout planner',
  description: 'Plan your week, train and follow your progress.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/logo.svg', apple: '/icon-192.png' },
  robots: 'noindex,nofollow',
}
export const viewport = {
  themeColor: '#0b0b0e',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <script src="/dawn.js" defer />
      </head>
      <body>{children}</body>
    </html>
  )
}
