import Link from 'next/link'
import { saveLists } from '@/app/actions'
import { Form, Go, Say, type SP } from '@/components/ui'
import { requireStaff } from '@/lib/auth'
import { getSettings } from '@/lib/settings'
const N: Record<string, string> = { types: 'Types of event', sources: 'How people find us', areas: 'Areas', work: 'Work', languages: 'Languages' }
export default async function Lists({ searchParams }: { searchParams: SP }) { await requireStaff('admin'); const s = await getSettings(); return <><Say sp={await searchParams} /><Link href="/setup">Back to setup</Link><h1>Lists</h1><Form action={saveLists} className="card"><p className="dim">One choice on each line. Renaming a choice does not change people or events already saved.</p><div className="form">{Object.entries(s.lists).map(([k, v]) => <label key={k}>{N[k]}<textarea name={k} rows={9} defaultValue={v.join('\n')} /></label>)}</div><div><Go>Save lists</Go></div></Form></> }
