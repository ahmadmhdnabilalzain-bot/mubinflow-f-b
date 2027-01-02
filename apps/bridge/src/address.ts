/**
 * What a venue PC may be told to reach. The address comes from the server and ends up in a file that is opened or a
 * program that is started, so only a port or a printer name passes. The server holds the same rule.
 */
const PORT =
  /^(COM\d{1,3}|LPT\d|\/dev\/(usb\/lp\d+|lp\d+|rfcomm\d+|tty[A-Za-z0-9._-]+|cu\.[A-Za-z0-9._-]+|serial\/by-(id|path)\/[A-Za-z0-9_+-][A-Za-z0-9._:+-]*))$/i
const PRINTER_NAME = /^[^-\p{Cc}][^\p{Cc}]*$/u

export const isPortAddress = (address: string) => PORT.test(address)
export const isPrinterName = (name: string) => PRINTER_NAME.test(name)
