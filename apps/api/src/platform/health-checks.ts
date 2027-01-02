import type { HealthCheck } from '@mubinflow/contracts'
import type { Ctx } from './context.ts'

export type ExtraCheck = (ctx: Ctx) => Promise<HealthCheck[]>

const checks: ExtraCheck[] = []

// In the platform, not in upkeep: modules register as they load, and upkeep may still be loading then.

/**
 * Lets another module put lines on the health page, such as one for each printer. The texts "health.<key>.<code>" and
 * "advice.<key>.<code>" and the title "check.<key>" go into the upkeep locale files.
 */
export function addHealthCheck(check: ExtraCheck): void {
  checks.push(check)
}

export const extraChecks = (): readonly ExtraCheck[] => checks

/** Rows a module adds to the file for support. Codes, states and counts only: never a name or a number of a person. */
export type BundleSection = (ctx: Ctx) => Promise<Record<string, string | number | null>[]>

const sections = new Map<string, BundleSection>()

export const addBundleSection = (name: string, section: BundleSection): void => {
  sections.set(name, section)
}
export const bundleSections = (): ReadonlyMap<string, BundleSection> => sections
