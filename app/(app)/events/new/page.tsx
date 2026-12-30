import { EventForm } from '@/components/event-form'
import { Say, type SP } from '@/components/ui'
import { requireStaff } from '@/lib/auth'
import { getSettings } from '@/lib/settings'
const T: Record<string, [string, string]> = { Morning: ['09:00', '11:00'], Afternoon: ['15:00', '17:00'], Evening: ['18:00', '20:00'] }
export default async function New({ searchParams }: { searchParams: SP }) { await requireStaff(); const sp = await searchParams, s = await getSettings(), [from, to] = T[sp.slot ?? ''] ?? []; return <><Say sp={sp} /><h1>Create an event</h1><EventForm s={s} back="/events/new" e={sp.type ? { type: sp.type, from, to } : undefined} /></> }
