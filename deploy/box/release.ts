/**
 * A release is the program as it is shipped to a computer: one folder, never changed once written. The app's own packages
 * are linked by name when it is installed, because Node reads TypeScript only outside "node_modules", and an installer
 * would copy what a link points to into it.
 */
import { existsSync, mkdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'

export const OWN_PACKAGES = ['contracts', 'core', 'dish-library', 'uae-rules'] as const

export function linkPackages(release: string): void {
  const scope = path.join(release, 'node_modules', '@mubinflow')
  for (const name of OWN_PACKAGES) {
    const link = path.join(scope, name)
    const target = path.join(release, 'packages', name)
    if (existsSync(link) || !existsSync(target)) continue
    mkdirSync(scope, { recursive: true })
    // A junction needs no special rights on Windows. Elsewhere the kind is ignored and a symbolic link is made.
    symlinkSync(target, link, 'junction')
  }
}
