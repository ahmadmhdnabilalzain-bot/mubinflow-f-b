import { readdirSync } from 'node:fs'
import type { GatewayCompany } from './gateway.ts'

/** Every payment company there is: the files of gateways/. Adding a company is adding a file; there is no list. */
const folder = new URL('./gateways/', import.meta.url)
const files = readdirSync(folder)
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  .sort()
const modules = await Promise.all(
  files.map((name) => import(new URL(name, folder).href) as Promise<{ default: GatewayCompany }>),
)

export const companies: readonly GatewayCompany[] = modules.map((m) => m.default)

const byId = new Map(companies.map((company) => [company.id, company]))

export const companyNamed = (id: string): GatewayCompany | undefined => byId.get(id)
