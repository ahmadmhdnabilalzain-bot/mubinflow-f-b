/**
 * A moment as PostgreSQL writes it, '2027-01-01 10:00:00.123456+00', in the form everything else here uses,
 * '2027-01-01T10:00:00.123Z'.
 *
 * Every row read carries two or three of these. For a database that keeps UTC, which ours do, the text only has to be
 * rearranged: parsing it into a date and writing it out again was a tenth of the server's work at a busy hour.
 */
export function isoMoment(text: string): string {
  if (text.length >= 22 && text.length <= 29 && text.endsWith('+00') && text[10] === ' ') {
    // Thousandths, cut off as a date would: none, or some of up to six digits.
    const fraction = text[19] === '.' ? text.slice(20, -3) : ''
    return `${text.slice(0, 10)}T${text.slice(11, 19)}.${`${fraction}000`.slice(0, 3)}Z`
  }
  return new Date(text).toISOString()
}
