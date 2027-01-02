/** What goes on paper, as a list of rows. The same rows become printer bytes and the picture on a screen. */
export type Align = 'start' | 'center' | 'end'
/** 1 normal, 2 large, 3 very large (table numbers, quantities a cook reads from a step away). */
export type Size = 1 | 2 | 3

export type Row =
  | { type: 'text'; text: string; align?: Align; size?: Size; bold?: boolean }
  /** A label on the left and a figure on the right. The label may wrap, the figure never does. */
  | { type: 'pair'; left: string; right: string; size?: Size; bold?: boolean }
  /** White on black across the paper: what must not be missed. */
  | { type: 'banner'; text: string }
  | { type: 'barcode'; digits: string }
  | { type: 'qr'; data: string }
  | { type: 'rule' }
  | { type: 'space' }

export const text = (
  value: string,
  more: Omit<Extract<Row, { type: 'text' }>, 'type' | 'text'> = {},
): Row => ({
  type: 'text',
  text: value,
  ...more,
})
export const center = (value: string, more: { size?: Size; bold?: boolean } = {}): Row =>
  text(value, { align: 'center', ...more })
export const pair = (left: string, right: string, more: { size?: Size; bold?: boolean } = {}): Row => ({
  type: 'pair',
  left,
  right,
  ...more,
})
export const rule: Row = { type: 'rule' }
export const space: Row = { type: 'space' }
