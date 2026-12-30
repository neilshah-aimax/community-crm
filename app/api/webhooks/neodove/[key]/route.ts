// NeoDove's guide describes no signature, so the address itself holds a long private key.
import { same } from '@/lib/crypto'
import { handle } from '@/lib/inbound'
export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const raw = await req.text(), k = process.env.NEODOVE_WEBHOOK_KEY
  if (!k || k.length < 24 || raw.length > 500_000 || !same((await params).key, k)) return Response.json({ error: 'Not allowed' }, { status: 401 })
  return handle('neodove', raw, null)
}
