'use client'
export default function Problem({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <div className="door"><div className="card"><h1>This page did not load</h1><p>Your data is safe. The problem has been recorded on the Health page.</p><div className="row"><button className="go" onClick={reset}>Try again</button><a className="btn" href="/">Go to Today</a></div>{error.digest && <p className="dim small">Reference {error.digest}</p>}</div></div>
}
