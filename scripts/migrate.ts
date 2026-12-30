// Applies any new files in db/migrations. Runs by itself on every live deploy.
import { connect, migrate } from '../lib/db.ts'
if (process.env.VERCEL && process.env.VERCEL_ENV !== 'production') { console.log('Preview deploy: database left alone.'); process.exit(0) }
if (process.env.VERCEL && !process.env.DATABASE_URL) { console.log('No DATABASE_URL yet. Add it, then redeploy.'); process.exit(0) }
await migrate(await connect())
console.log('Database is up to date.')
process.exit(0)
