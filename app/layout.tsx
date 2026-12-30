import '@fontsource-variable/inter'
import './theme.css'
import './globals.css'
import { headers } from 'next/headers'
export const metadata = { title: 'Community CRM', robots: 'noindex' }
export default async function Root({ children }: { children: React.ReactNode }) {
  await headers()
  return <html lang="en"><body>{children}</body></html>
}
