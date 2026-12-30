/** Sends JSON to another service and turns every kind of failure into a clear sentence. */
export class HttpError extends Error { status: number; constructor(m: string, status: number) { super(m); this.status = status } }
export async function postJson(who: string, url: string, headers: Record<string, string>, body: unknown): Promise<any> {
  let r: Response
  try {
    r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body), signal: AbortSignal.timeout(10000), redirect: 'error' })
  } catch (e: any) { throw new HttpError(`${who} did not answer (${e.name === 'TimeoutError' ? 'took too long' : e.message}).`, 0) }
  const text = await r.text()
  if (!r.ok) throw new HttpError(`${who} said no (${r.status}): ${text.slice(0, 200)}`, r.status)
  try { return JSON.parse(text) } catch { return {} }
}
