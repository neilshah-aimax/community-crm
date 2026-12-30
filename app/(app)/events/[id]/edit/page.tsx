import { notFound } from 'next/navigation'
import { EventForm } from '@/components/event-form'
import { Say, type SP } from '@/components/ui'
import { requireStaff } from '@/lib/auth'
import { q } from '@/lib/db'
import { getSettings } from '@/lib/settings'
export default async function Edit({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) { await requireStaff(); const { id } = await params; if (!/^[0-9a-f-]{36}$/.test(id)) notFound(); const [e] = await q('select * from events where id = $1', [id]); if (!e) notFound(); return <><Say sp={await searchParams} /><h1>Edit {e.title}</h1><EventForm e={e} s={await getSettings()} back={`/events/${id}/edit`} /></> }
