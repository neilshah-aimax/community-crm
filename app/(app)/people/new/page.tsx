import { addPerson } from '@/app/actions'
import { Form, Go, Options, Say, type SP } from '@/components/ui'
import { requireStaff } from '@/lib/auth'
import { getSettings } from '@/lib/settings'
export default async function New({ searchParams }: { searchParams: SP }) {
  await requireStaff(); const s = await getSettings()
  return <><Say sp={await searchParams} /><h1>Add a person</h1><Form action={addPerson} className="card"><div className="form"><label>Name<input name="name" required /></label><label>Phone<small>Name and phone identify each person. A shared family number is fine.</small><input name="phone" type="tel" required /></label><label>Email<input name="email" type="email" /></label><label>Area<select name="area"><option value="">Not known</option><Options list={s.lists.areas} /></select></label><label>How they found us<select name="source"><Options list={s.lists.sources} /></select></label></div>
    <h2>Ask their permission</h2><label className="tick"><input type="checkbox" name="whatsapp" />They agree to get WhatsApp messages from the community</label><label className="tick"><input type="checkbox" name="profile" />They agree that we keep their birthday, family, work and interests to plan better events</label><div><Go>Add person</Go></div></Form></>
}
