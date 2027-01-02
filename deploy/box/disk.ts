/** Whether BitLocker protects the drive that holds the records. Only Windows is asked; elsewhere nothing is claimed. */
import { run } from './database.ts'

/** What Windows answers: 1 protected, 2 not protected. Anything else, such as "still encrypting", claims nothing. */
export const protectionOf = (answer: string): 'yes' | 'no' | '' =>
  answer.trim() === '1' ? 'yes' : answer.trim() === '2' ? 'no' : ''

export async function diskEncrypted(home: string, platform = process.platform): Promise<'yes' | 'no' | ''> {
  const drive = /^[A-Za-z]:/.exec(home)?.[0]
  if (platform !== 'win32' || !drive) return ''
  // Needs no administrator: the property Explorer shows the padlock from.
  const ask = `(New-Object -ComObject Shell.Application).NameSpace('${drive}\\').Self.ExtendedProperty('System.Volume.BitLockerProtection')`
  const result = await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', ask]).catch(() => null)
  return result ? protectionOf(result.out) : ''
}
