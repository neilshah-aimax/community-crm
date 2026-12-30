// Runs before every page. Sets strict browser protections, so only this app's own code can run.
import { NextResponse, type NextRequest } from 'next/server'
export function proxy(req: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64'), dev = process.env.NODE_ENV !== 'production'
  const csp = `default-src 'self'; script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`
  const h = new Headers(req.headers)
  h.set('content-security-policy', csp); h.set('x-nonce', nonce); h.set('x-path', req.nextUrl.pathname + req.nextUrl.search)
  const r = NextResponse.next({ request: { headers: h } })
  r.headers.set('content-security-policy', csp)
  r.headers.set('x-content-type-options', 'nosniff'); r.headers.set('x-frame-options', 'DENY')
  r.headers.set('referrer-policy', 'same-origin'); r.headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=()')
  r.headers.set('strict-transport-security', 'max-age=31536000; includeSubDomains'); r.headers.set('x-robots-tag', 'noindex')
  r.headers.set('cache-control', 'no-store')
  return r
}
export const config = { matcher: ['/((?!_next/static|_next/image|icon.svg).*)'] }
