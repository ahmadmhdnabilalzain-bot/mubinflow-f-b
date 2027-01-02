/** A calendar file (RFC 5545) for one booking, made on the guest's own device. */
export interface CalendarEntry {
  uid: string
  title: string
  start: string
  durationMinutes: number
  location?: string | undefined
  url?: string | undefined
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')

/** Commas, semicolons, backslashes and new lines have a meaning in the file and are written out. */
const text = (value: string) => value.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')

/** No line is longer than 75 bytes: the rest goes on the next one, after a space. */
function fold(line: string): string {
  const encoder = new TextEncoder()
  let out = ''
  let used = 0
  for (const char of line) {
    const bytes = encoder.encode(char).length
    if (used + bytes > 74) {
      out += '\r\n '
      used = 1
    }
    out += char
    used += bytes
  }
  return out
}

export function calendarFile(entry: CalendarEntry, now: number): string {
  const start = Date.parse(entry.start)
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MubinFlow//Booking//EN',
    'BEGIN:VEVENT',
    `UID:${entry.uid}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(start + entry.durationMinutes * 60_000)}`,
    `SUMMARY:${text(entry.title)}`,
    ...(entry.location ? [`LOCATION:${text(entry.location)}`] : []),
    ...(entry.url ? [`URL:${entry.url}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n')
}
