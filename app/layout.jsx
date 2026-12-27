import { Suspense } from 'react'
import '@fontsource-variable/inter'
import '../client/src/styles.css'
import '../client/src/mobile.css'
import Workspace from '../client/src/main'

export const metadata = {
  description:
    'Staff workspace for PS5 and pool sessions, customer bills, payments, Cups and daily reports.',
  robots: { index: false, follow: false },
  icons: { icon: '/mark.svg' },
}
export const viewport = { themeColor: '#245bfa' }

export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>
        <div id="root">
          <Workspace>
            <Suspense fallback={<p role="status">Loading…</p>}>{children}</Suspense>
          </Workspace>
        </div>
      </body>
    </html>
  )
}
