// Passwords, sign-in codes and signatures. Uses only Node's built-in cryptography.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export const token = () => randomBytes(32).toString('base64url')
export const hmac = (secret: string, body: string) => createHmac('sha256', secret).update(body).digest('hex')
export const same = (a: string, b: string) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)))

const kdf = (pw: string, salt: Buffer) => new Promise<Buffer>((ok, no) =>
  scrypt(pw.normalize('NFKC'), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 1 << 26 }, (e, k) => (e ? no(e) : ok(k))))
export async function hashPassword(pw: string) {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('hex')}$${(await kdf(pw, salt)).toString('hex')}`
}
export async function checkPassword(pw: string, stored: string | null) {
  // Do the same work when there is no account, so timing does not reveal which emails exist.
  const [, salt, key] = (stored || `scrypt$${'00'.repeat(16)}$${'00'.repeat(32)}`).split('$')
  const ok = timingSafeEqual(await kdf(pw, Buffer.from(salt, 'hex')), Buffer.from(key, 'hex'))
  return ok && !!stored
}

function appSecret() {
  const s = process.env.APP_SECRET
  if (s) {
    if (s.length < 32) throw new Error('APP_SECRET must be at least 32 characters.')
    return s
  }
  if (process.env.DATABASE_URL) throw new Error('APP_SECRET is missing. Add it in the hosting settings (see docs/1-SETUP.md).')
  const f = path.join(process.cwd(), '.data', 'secret') // laptop trial only
  if (!existsSync(f)) { mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, token(), { mode: 0o600 }) }
  return readFileSync(f, 'utf8')
}
const aesKey = () => createHash('sha256').update('seal:' + appSecret()).digest()
export function seal(text: string) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', aesKey(), iv)
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url')
}
export function unseal(s: string) {
  const b = Buffer.from(s, 'base64url'), d = createDecipheriv('aes-256-gcm', aesKey(), b.subarray(0, 12))
  d.setAuthTag(b.subarray(12, 28))
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export const newTotpSecret = () => [...randomBytes(32)].map(b => B32[b & 31]).join('')
export function totpAt(secret: string, step: number) {
  let bits = ''
  for (const c of secret) bits += B32.indexOf(c).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g)!.map(b => parseInt(b, 2)))
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step))
  const h = createHmac('sha1', key).update(msg).digest(), o = h[19] & 15
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0')
}
/** Returns the time step the code belongs to, or 0. Codes at or before `last` are refused so none works twice. */
export function checkTotp(secret: string, code: string, last = 0, now = Date.now()) {
  const step = Math.floor(now / 30000)
  for (const s of [step, step - 1, step + 1]) if (s > last && same(totpAt(secret, s), code.replace(/\s/g, ''))) return s
  return 0
}
