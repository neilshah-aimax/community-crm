import Link from 'next/link'
import { headers } from 'next/headers'
import { DAYS, SLOTS, TZ } from '@/lib/rules'
import { ERR, OK } from '@/lib/messages'
export { Copy, Go } from './client'

export type SP = Promise<Record<string, string | undefined>>
/** A form that remembers which page it was on. */
export async function Form({ action, children, back, className }: { action: (f: FormData) => Promise<void>; children: React.ReactNode; back?: string; className?: string }) {
  const here = back ?? (await headers()).get('x-path') ?? '/'
  return <form action={action} className={className}><input type="hidden" name="_back" value={here} />{children}</form>
}
export function Say({ sp }: { sp: Record<string, string | undefined> }) {
  if (sp.err && ERR[sp.err]) return <p className="msg bad" role="alert">{ERR[sp.err]}{sp.ref && /^[0-9A-F]{6}$/.test(sp.ref) ? ` Reference ${sp.ref}.` : ''}</p>
  return sp.ok && OK[sp.ok] ? <p className="msg" role="status">{OK[sp.ok]}</p> : null
}
export const rs = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })
const f = (o: Intl.DateTimeFormatOptions) => { const x = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, ...o }); return (d: any) => x.format(new Date(d)) }
export const date = f({ day: 'numeric', month: 'short', year: 'numeric' }), short = f({ day: 'numeric', month: 'short' })
export const dayDate = f({ weekday: 'short', day: 'numeric', month: 'short' }), time = f({ hour: 'numeric', minute: '2-digit' })
export const iso = (d: any) => new Date(+new Date(d) + 5.5 * 36e5).toISOString()
export const ago = (n: number) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago')
export const many = (n: number, one: string, more = one + 's') => `${n} ${n === 1 ? one : more}`
export const Health = ({ h }: { h: string }) => (h ? <span className={'tag ' + (h === 'At risk' ? 'risk' : h === 'Going quiet' ? 'quiet' : '')}>{h}</span> : null)
export const Who = ({ p }: { p: { id: string; name: string } }) => <Link className="name" href={'/people/' + p.id}>{p.name}</Link>
export const Options = ({ list, now }: { list: string[]; now?: string | null }) => <>{(now && !list.includes(now) ? [now, ...list] : list).map(x => <option key={x}>{x}</option>)}</>
export function Bars({ data }: { data: [string, number][] }) {
  const m = Math.max(1, ...data.map(d => d[1]))
  return <div>{data.map(([k, v]) => <div className="bar" key={k}><span>{k}</span><i style={{ width: (v / m) * 100 + '%' }} /><b>{v}</b></div>)}</div>
}
export function Heat({ spots }: { spots: { day: number; slot: string; n?: number }[] }) {
  const c: Record<string, number> = {}
  for (const s of spots) c[s.day + s.slot] = (c[s.day + s.slot] || 0) + (s.n ?? 1)
  const m = Math.max(1, ...Object.values(c))
  return <div className="heat"><span />{DAYS.map(d => <span key={d}>{d.slice(0, 3)}</span>)}{SLOTS.flatMap(s => [<span key={s}>{s}</span>, ...DAYS.map((d, i) => { const v = c[i + s] || 0; return <span className="cell" key={s + d} style={{ background: `color-mix(in srgb, var(--coral) ${(v / m) * 100}%, var(--ground))` }}>{v || '\u00a0'}</span> })])}</div>
}
