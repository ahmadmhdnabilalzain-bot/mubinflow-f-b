import type { Config } from './platform/config.ts'

/** Fills an empty database with demo companies, one branch of each venue type. Modules add to this as they arrive. */
export async function seedDemo(_config: Config, say: (text: string) => void): Promise<void> {
  say('Nothing to seed yet')
}
