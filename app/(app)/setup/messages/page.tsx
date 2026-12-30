import Link from 'next/link'
import { saveTemplate } from '@/app/actions'
import { Form, Go, Say, type SP } from '@/components/ui'
import { requireStaff } from '@/lib/auth'
import { getSettings } from '@/lib/settings'
export default async function Messages({ searchParams }: { searchParams: SP }) { await requireStaff('admin'); const s = await getSettings(); return <><Say sp={await searchParams} /><Link href="/setup">Back to setup</Link><h1>Message wording</h1><p>WhatsApp only allows approved wording. Create the same message in Interakt, wait for approval, then paste its code name here. In Interakt the blanks become {'{{1}}'}, {'{{2}}'} in the same order.</p>{s.templates.map(t => <Form key={t.key} action={saveTemplate} className="card"><h2>{t.label}</h2><input type="hidden" name="key" value={t.key} /><label>Wording<textarea name="body" defaultValue={t.body} required /></label><label>Code name in Interakt<input name="interakt" defaultValue={t.interakt} /></label><div><Go className="">Save</Go></div></Form>)}<p className="dim">Blanks you can use: first_name, last_event, next_event, payment_link, membership_end. Write each inside double curly brackets.</p></> }
