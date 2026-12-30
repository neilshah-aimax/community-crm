import { audit } from '@/lib/audit'
import { requireStaff } from '@/lib/auth'
import { exportFile, template } from '@/lib/export'
export const maxDuration = 120
export async function GET(req: Request, { params }: { params: Promise<{ what: string }> }) {
  const me = await requireStaff('admin'), { what } = await params, blank = what === 'template'
  const file = blank ? await template() : await exportFile(what, Object.fromEntries(new URL(req.url).searchParams)); if (!file) return new Response('Not found', { status: 404 })
  if (!blank) await audit(me, 'Downloaded Excel: ' + what.replace('-', ' '), 'export')
  const day = new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10)
  return new Response(new Uint8Array(file), { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="community-${blank ? 'upload-template' : what + '-' + day}.xlsx"` } })
}
