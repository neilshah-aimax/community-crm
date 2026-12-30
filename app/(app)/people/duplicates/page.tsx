import Link from 'next/link'
import { merge, notSame } from '@/app/actions'
import { Form, Go, many, Say, type SP, Who } from '@/components/ui'
import { requireStaff } from '@/lib/auth'
import { duplicates } from '@/lib/people'
import { maskPhone, memberNo } from '@/lib/rules'
export default async function Duplicates({ searchParams }: { searchParams: SP }) {
  const me = await requireStaff(), l = await duplicates()
  return <><Say sp={await searchParams} /><Link href="/people">Back to people</Link><h1>{l.length ? `${many(l.length, 'pair')} to check` : 'No possible doubles'}</h1><p>Name and phone number together identify each person. {l.length > 0 ? 'These pairs share one of the two. Couples often share a phone, so check before joining them.' : 'If two entries ever look like the same person, they will be listed here.'}</p>
    {l.map(x => <section className="card" key={x.a + x.b}><h2>{x.same_phone ? 'Same phone, different names' : 'Same name, different phones'}</h2><div className="pair">{([['a', 'b'], ['b', 'a']] as const).map(([k, d]) => <div key={k}><Who p={{ id: x[k], name: x[k + 'n'] }} /><span className="dim">{memberNo(x[k + 'no'])}, {maskPhone(x[k + 'p'])}. {many(x[k + 'books'], 'booking')}.</span>{me.role === 'admin' && <details><summary>Same person: keep this one</summary><Form action={merge}><input type="hidden" name="keep" value={x[k]} /><input type="hidden" name="drop" value={x[d]} /><p>Everything from {x[d + 'n']} ({memberNo(x[d + 'no'])}) moves here. This cannot be undone.</p><Go>Join them</Go></Form></details>}</div>)}</div><Form action={notSame}><input type="hidden" name="a" value={x.a} /><input type="hidden" name="b" value={x.b} /><Go className="">They are different people</Go></Form></section>)}</>
}
