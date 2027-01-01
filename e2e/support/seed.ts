import { execFileSync } from 'node:child_process'
import type { SignedUp } from './fixtures.ts'

/** Sales and a supplier bill in the running test server's database. */
export function seedSales({ companyId, branchId }: SignedUp): void {
  const db = process.env.MF_E2E_DB ?? 'mubinflow_e2e'
  const host = process.env.MF_TEST_PG_HOST ?? 'localhost:5432'
  const url = `postgres://mubinflow_app:mubinflow_app@${host}/${db}`
  execFileSync('node', ['e2e/support/sales.ts', companyId, branchId, url], { stdio: 'inherit' })
}
