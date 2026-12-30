import { validSignature } from '@/lib/connectors/razorpay'
import { handle } from '@/lib/inbound'
export async function POST(req: Request) {
  const raw = await req.text()
  if (raw.length > 500_000 || !validSignature(raw, req.headers.get('x-razorpay-signature'))) return Response.json({ error: 'Not allowed' }, { status: 401 })
  return handle('razorpay', raw, req.headers.get('x-razorpay-event-id'))
}
