import { describe, expect, it } from 'vitest'
import { diskEncrypted, protectionOf } from './disk.ts'

describe('what is said about the drive', () => {
  it('claims protection only where Windows says so', () => {
    expect(protectionOf('1\r\n')).toBe('yes')
    expect(protectionOf('2')).toBe('no')
    expect(protectionOf('3')).toBe('')
    expect(protectionOf('')).toBe('')
  })

  it('asks nothing elsewhere than on a Windows drive', async () => {
    await expect(diskEncrypted('/var/lib/mubinflow', 'linux')).resolves.toBe('')
    await expect(diskEncrypted('/var/lib/mubinflow', 'win32')).resolves.toBe('')
  })
})
