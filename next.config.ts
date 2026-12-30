import type { NextConfig } from 'next'

const config: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ['@electric-sql/pglite', 'pg', 'read-excel-file', 'write-excel-file'],
  outputFileTracingIncludes: { '/**': ['./db/migrations/*.sql', './node_modules/@electric-sql/pglite/dist/*.{js,wasm,data}'] }, // the built-in database, for the demo
  experimental: { serverActions: { bodySizeLimit: '4mb' } }, // spreadsheet imports
}
export default config
