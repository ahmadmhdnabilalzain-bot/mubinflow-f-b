import { describe, expect, it } from 'vitest'
import { cameraLink, patternProblem } from './camera-link.ts'

const at = new Date('2027-01-01T21:30:00Z')

describe('a link into the venue’s cameras', () => {
  it('fills in the minutes around the event, on the venue’s clock where asked', () => {
    expect(cameraLink('http://nvr.local/play?ch=1&from=[start]&to=[end]', at, 2, 3)).toBe(
      'http://nvr.local/play?ch=1&from=2027-01-01T21:28:00Z&to=2027-01-01T21:33:00Z',
    )
    expect(cameraLink('https://c.example/[date]/[time]?u=[start_unix]', at, 0, 1)).toBe(
      'https://c.example/2027-01-02/01:30:00?u=1798839000',
    )
  })

  it('refuses what is not a camera address', () => {
    expect(patternProblem('javascript:alert([time])')).toBe('scheme')
    expect(patternProblem('data:text/html,[time]')).toBe('scheme')
    expect(patternProblem('rtsp://admin:secret@cam/[time]')).toBe('password')
    expect(patternProblem('http://nvr.local/live')).toBe('no_time')
    expect(patternProblem('rtsp://cam.local/play?t=[start]')).toBeNull()
  })
})
