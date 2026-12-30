import { audit } from '@/lib/audit'
import { requireStaff } from '@/lib/auth'
import { exportPerson } from '@/lib/people'
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaff('admin'), { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response('Not found', { status: 404 })
  let data; try { data = await exportPerson(id) } catch { return new Response('Not found', { status: 404 }) }
  await audit(me, 'Downloaded one person’s data', 'person', id)
  return new Response(JSON.stringify(data, null, 2), { headers: { 'content-type': 'application/json', 'content-disposition': 'attachment; filename="person-data.json"' } })
}
