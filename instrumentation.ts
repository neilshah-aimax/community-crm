// Records any screen that fails to load on the Health page.
export async function onRequestError(e: unknown, req: { path: string }) {
  if (process.env.NEXT_RUNTIME === 'edge') return
  const { logError } = await import('./lib/errors')
  await logError('Opening ' + req.path.split('?')[0].replace(/^\/invite\/.*/, '/invite'), e)
}
