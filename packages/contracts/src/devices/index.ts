import { z } from 'zod'
import { Pin } from '../identity/index.ts'
import { TakenBasket } from '../ordering/index.ts'
import { endpoint } from '../shared/endpoint.ts'
import { Channel, Fils, Id, IdParams, IsoDate, IsoDateTime, Name, Ok } from '../shared/fields.ts'
import { PrepArea } from '../shared/food.ts'

/** Public contract of the devices module: printers, drawer, card terminal, scale, customer screen and the bridge. */

export const PeripheralKind = z.enum(['printer', 'terminal', 'scale', 'pager'])
export type PeripheralKind = z.infer<typeof PeripheralKind>

/**
 * network: "host:port", port 9100 by default. usb and serial: the path or port the bridge found. system: a printer the
 * computer knows by name. test: the built-in pretend terminal or scale.
 */
export const Connection = z.enum(['network', 'usb', 'serial', 'system', 'test'])
export type Connection = z.infer<typeof Connection>

export const PeripheralStatus = z.enum(['unknown', 'ok', 'paper_low', 'no_paper', 'cover_open', 'offline'])
export type PeripheralStatus = z.infer<typeof PeripheralStatus>

/** What a printer is used for. */
export const PrintUse = z.enum(['kitchen', 'receipt', 'report', 'label'])
export type PrintUse = z.infer<typeof PrintUse>

/** An empty list means "all". A dish or document goes to every route that matches, so one item can print twice. */
export const BuzzerNumber = z.int().min(1).max(999)

export const ReplaceableDevice = z.object({
  id: Id,
  name: z.string(),
  kind: z.string(),
  /** Names of the printers and other hardware set up for this device in particular. */
  hardware: z.array(z.string()),
})
export type ReplaceableDevice = z.infer<typeof ReplaceableDevice>

export const PrintRoute = z.object({
  use: PrintUse,
  stationIds: z.array(Id).default([]),
  areas: z.array(PrepArea).default([]),
  channels: z.array(Channel).default([]),
  tillIds: z.array(Id).default([]),
  copies: z.int().min(1).max(3).default(1),
})
export type PrintRoute = z.infer<typeof PrintRoute>

export const PeripheralInput = z.object({
  kind: PeripheralKind,
  name: Name,
  connection: Connection,
  address: z.string().trim().max(200).default(''),
  /** The bridge that reaches it. Empty: whichever bridge of the branch asks first. */
  bridgeId: Id.nullable().default(null),
  /** Dots across: 576 for 80 mm paper, 384 for 58 mm. */
  widthDots: z.union([z.literal(576), z.literal(384)]).default(576),
  cuts: z.boolean().default(true),
  /** A cash drawer is plugged into this printer. */
  drawer: z.boolean().default(false),
  /** Takes over when this one fails. */
  spareId: Id.nullable().default(null),
  /** The till that uses this terminal or scale. Empty: every till. */
  tillId: Id.nullable().default(null),
  /** Card terminals only. */
  /** A card machine's maker, such as "adyen". The server knows which ones there are. */
  provider: z
    .string()
    .regex(/^[a-z0-9_]{2,30}$/)
    .nullable()
    .default(null),
  /** By field key, for a card machine. An empty secret keeps the stored one. */
  fields: z.record(z.string().max(40), z.string().trim().max(5000)).default({}),
  /** The maker's own practice account. */
  testMode: z.boolean().default(false),
  routes: z.array(PrintRoute).max(20).default([]),
})
export type PeripheralInput = z.infer<typeof PeripheralInput>

const Words = z.object({ en: z.string(), ar: z.string() })

/** What a maker of card machines is and can do, as its driver declares it. The hardware page is built from this. */
export const TerminalMakerInfo = z.object({
  id: z.string(),
  name: Words,
  fields: z.array(
    z.object({
      key: z.string(),
      label: Words,
      hint: Words.optional(),
      secret: z.boolean(),
      optional: z.boolean().optional(),
      options: z.array(z.object({ value: z.string(), label: Words })).optional(),
    }),
  ),
  /** address: a machine on the venue's network. cloud: reached through its maker's service. */
  reach: z.enum(['address', 'cloud']),
  can: z.object({
    sale: z.boolean(),
    cancel: z.boolean(),
    inquiry: z.boolean(),
    refund: z.boolean(),
    void: z.boolean(),
    tip: z.boolean(),
    preauth: z.boolean(),
  }),
  /** False: not yet tried with a real account or machine. */
  confirmed: z.boolean(),
})
export type TerminalMakerInfo = z.infer<typeof TerminalMakerInfo>

export const Peripheral = PeripheralInput.extend({
  /** Only the fields that are not secret. */
  fields: z.record(z.string(), z.string()),
  /** The secret fields that are stored. */
  saved: z.array(z.string()),
  id: Id,
  status: PeripheralStatus,
  statusAt: IsoDateTime.nullable(),
  lastPrintedAt: IsoDateTime.nullable(),
})
export type Peripheral = z.infer<typeof Peripheral>

/** A printer the bridge can see, offered when one is added. */
export const FoundPrinter = z.object({
  connection: Connection,
  address: z.string().max(200),
  name: z.string().max(200),
})
export type FoundPrinter = z.infer<typeof FoundPrinter>

export const Bridge = z.object({
  id: Id,
  /** The name given when it was connected, or the one given since. */
  name: z.string(),
  version: z.string().nullable(),
  host: z.string().nullable(),
  platform: z.string().nullable(),
  seenAt: IsoDateTime.nullable(),
  online: z.boolean(),
  found: z.array(FoundPrinter),
})
export type Bridge = z.infer<typeof Bridge>

export const Hardware = z.object({
  peripherals: z.array(Peripheral),
  bridges: z.array(Bridge),
  /** Every card machine maker that can be chosen. */
  makers: z.array(TerminalMakerInfo),
  /** The paired tills, to say which one a terminal, scale or printer stands at. */
  tills: z.array(z.object({ id: Id, name: z.string() })),
  /** Other paired tablets, such as a kiosk: a card machine may stand at one. */
  screens: z.array(z.object({ id: Id, name: z.string() })).default([]),
})
export type Hardware = z.infer<typeof Hardware>

export const JobKind = z.enum([
  'ticket',
  'receipt',
  'report',
  'label',
  'test',
  'drawer',
  'terminal_sale',
  'terminal_cancel',
  'terminal_inquiry',
  'weigh',
  'page',
])
export type JobKind = z.infer<typeof JobKind>

/** unsure: it may or may not have happened, for example when the computer stopped in the middle. */
export const JobState = z.enum(['waiting', 'sending', 'done', 'failed', 'unsure', 'cancelled'])
export type JobState = z.infer<typeof JobState>

export const PrintJob = z.object({
  id: Id,
  kind: JobKind,
  state: JobState,
  /** What it is, such as "Order 12, Grill". */
  title: z.string(),
  printerId: Id.nullable(),
  printerName: z.string().nullable(),
  copy: z.boolean(),
  error: z.string().nullable(),
  createdAt: IsoDateTime,
  finishedAt: IsoDateTime.nullable(),
  /** Nothing has taken it for a while: the bridge is probably off. */
  stuck: z.boolean(),
})
export type PrintJob = z.infer<typeof PrintJob>

export const PrintResult = z.object({
  /** Empty: no printer is set up for this, so the screen offers the browser's own printing. */
  jobIds: z.array(Id),
})
export type PrintResult = z.infer<typeof PrintResult>

/** A report another module wants on paper, such as a shift report. Both languages are printed. */
export const PaperReport = z.object({
  title: z.object({ en: z.string().max(80), ar: z.string().max(80) }),
  rows: z
    .array(
      z.discriminatedUnion('type', [
        z.object({
          type: z.literal('line'),
          en: z.string(),
          ar: z.string().nullish(),
          value: z.string().nullish(),
        }),
        z.object({ type: z.literal('heading'), en: z.string(), ar: z.string().nullish() }),
        z.object({ type: z.literal('rule') }),
      ]),
    )
    .max(300),
})
export type PaperReport = z.infer<typeof PaperReport>

export const LabelInput = z.object({
  menuItemId: Id.nullish(),
  name: Name,
  nameAr: z.string().trim().max(120).nullish(),
  /** Grams. With a price per kilo this gives the label's price and barcode. */
  grams: z.int().min(1).max(99_999),
  pricePerKgFils: z.int().min(0).max(10_000_000),
  /** Up to 5 digits. With it the label carries a barcode the till reads. */
  plu: z
    .string()
    .regex(/^\d{1,5}$/)
    .nullish(),
  useBy: IsoDate.nullish(),
  copies: z.int().min(1).max(20).default(1),
})
export type LabelInput = z.infer<typeof LabelInput>

/** What a scanned barcode means. grams: read from a scale label. */
export const Scanned = z.object({
  menuItemId: Id,
  grams: z.int().nullable(),
  /** Read from a scale label that carries the price rather than the weight. */
  priceFils: Fils.nullable(),
})
export type Scanned = z.infer<typeof Scanned>

/**
 * How the labels of the venue's scale are read. Scales differ, so nothing is guessed: a label carries the weight
 * unless its first two digits are listed here. 21 is the weight label MubinFlow prints itself.
 */
export const ScaleLabels = z.object({
  pricePrefixes: z.array(z.string().regex(/^2[02-9]$/, 'prefix')).max(9),
})
export type ScaleLabels = z.infer<typeof ScaleLabels>

export const DisplayLine = z.object({
  name: z.string().max(200),
  nameAr: z.string().max(200).nullable(),
  /** Thousandths of a portion, or grams x 1000 when sold by weight. */
  qty: z.int(),
  soldBy: z.enum(['portion', 'weight', 'open']),
  note: z.string().max(200).nullable(),
  amountFils: Fils,
})
export type DisplayLine = z.infer<typeof DisplayLine>

/** What the customer screen beside a till shows. */
export const DisplaySnapshot = z.object({
  /** tip: the guest is asked whether they would like to leave one. */
  mode: z.enum(['idle', 'order', 'pay', 'tip', 'thanks']),
  /** Set by the server while the cashier is practising: nothing on the screen is to be paid. */
  practice: z.boolean().optional(),
  lines: z.array(DisplayLine).max(200).default([]),
  totalFils: Fils.default(0),
  /** With mode pay: the address the guest scans to pay from their phone. */
  payUrl: z.string().max(500).optional(),
  /** With mode tip: which asking this is. An answer counts only for the asking it was given to. */
  ask: z.string().max(40).optional(),
  /** With mode tip: what the guest chose on their screen. */
  tipFils: Fils.optional(),
})
export type DisplaySnapshot = z.infer<typeof DisplaySnapshot>

export const Display = DisplaySnapshot.extend({
  venueName: z.string(),
  venueNameAr: z.string().nullable(),
})
export type Display = z.infer<typeof Display>

/* The bridge. It signs in as a paired device of kind "bridge". */

export const BridgeHello = z.object({
  version: z.string().max(40),
  host: z.string().max(100),
  platform: z.string().max(40),
  found: z.array(FoundPrinter).max(100).default([]),
})

export const BridgeJob = z.object({
  id: Id,
  /** Goes up when the server queues the same job again. */
  attempt: z.int(),
  kind: JobKind,
  connection: Connection,
  address: z.string(),
  provider: z.string().nullable(),
  /** Base64 of the bytes for the printer. */
  bytes: z.string().nullable(),
  /** Card terminal jobs. */
  attemptId: Id.nullable(),
  amountFils: z.int().nullable(),
  /** Which guest buzzer to ring. */
  buzzer: z.int().nullable(),
  /** What the venue typed in for its card machine, opened: sent only to its own bridge. */
  fields: z.record(z.string(), z.string()).optional(),
  testMode: z.boolean().optional(),
})
export type BridgeJob = z.infer<typeof BridgeJob>

export const BridgeResult = z.object({
  result: z.enum(['done', 'failed', 'unsure', 'approved', 'declined', 'cancelled']),
  error: z.string().max(300).nullish(),
  status: PeripheralStatus.nullish(),
  slip: z.string().max(80).nullish(),
  /** The card as the terminal named it: its brand, and the country that issued it. */
  card: z.object({ brand: z.string().max(40).nullish(), country: z.string().max(40).nullish() }).nullish(),
  grams: z.int().min(0).max(1_000_000).nullish(),
})
export type BridgeResult = z.infer<typeof BridgeResult>

const JobIds = z.object({ jobIds: z.array(Id) })

/** Whether a receipt comes out by itself when a bill is paid at a till. */
export const ReceiptChoice = z.enum(['always', 'ask', 'never'])
export type ReceiptChoice = z.infer<typeof ReceiptChoice>

export const ReceiptChoices = z.object({
  /** For the till asking. */
  mine: ReceiptChoice,
  /** For screens that are not a paired till. */
  others: ReceiptChoice,
  tills: z.array(z.object({ id: Id, name: z.string(), choice: ReceiptChoice })),
})
export type ReceiptChoices = z.infer<typeof ReceiptChoices>

export const MenuBoardLanguage = z.enum(['en', 'ar', 'side', 'turns'])

export const MenuBoardInput = z.object({
  name: z.string().trim().min(1).max(60),
  /** Whose prices are shown: eating in, as a waiter would take it, or takeaway. */
  channel: z.enum(['waiter', 'takeaway']),
  /** Empty: everything on sale. */
  sectionIds: z.array(Id).max(100),
  orientation: z.enum(['landscape', 'portrait']),
  /** side: both at once. turns: one page in English, the same page in Arabic, and on. */
  language: MenuBoardLanguage,
  pageSeconds: z.int().min(5).max(120),
  pictures: z.boolean(),
  /** The paired screens that show it, left to right. */
  screens: z.array(Id).max(8),
})
export type MenuBoardInput = z.infer<typeof MenuBoardInput>

export const MenuBoard = MenuBoardInput.extend({ id: Id })
export type MenuBoard = z.infer<typeof MenuBoard>

export const MenuBoardItem = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  priceFils: z.int(),
  /** The usual price, while a timed price such as happy hour is on. */
  usualPriceFils: z.int().nullable(),
  /** Per kilogram when true. */
  byWeight: z.boolean(),
  soldOut: z.boolean(),
  calories: z.int().nullable(),
  pictureFileId: Id.nullable(),
})
export type MenuBoardItem = z.infer<typeof MenuBoardItem>

export const MenuBoardView = z.object({
  /** Null: this screen has no board yet. */
  board: MenuBoard.nullable(),
  /** Which screen of the board this is, counted from 0. */
  position: z.int(),
  venueName: z.string(),
  venueNameAr: z.string().nullable(),
  /** True where the law asks for calories on menus. */
  calories: z.boolean(),
  sections: z.array(
    z.object({
      id: Id,
      name: z.string(),
      nameAr: z.string().nullable(),
      items: z.array(MenuBoardItem),
    }),
  ),
})
export type MenuBoardView = z.infer<typeof MenuBoardView>

export const Spare = z.object({
  id: Id,
  /** The screen standing in. */
  name: z.string(),
  /** The till it stands in for. */
  for: z.string().nullable(),
  /** What it has of that till's. */
  hardware: z.array(z.string()),
  /** It is the screen asking. */
  here: z.boolean(),
})
export type Spare = z.infer<typeof Spare>

export const devicesApi = {
  receiptChoices: endpoint({
    method: 'GET',
    path: '/devices/receipt-choices',
    summary: 'Whether each till prints the receipt by itself',
    access: 'devices.print',
    scope: 'branch',
    response: ReceiptChoices,
  }),
  saveReceiptChoice: endpoint({
    method: 'PUT',
    path: '/devices/receipt-choices',
    summary: 'Set whether a till prints the receipt by itself',
    access: 'devices.manage',
    scope: 'branch',
    body: z.object({ tillId: Id.nullable(), choice: ReceiptChoice }),
    response: Ok,
  }),

  hardware: endpoint({
    method: 'GET',
    path: '/devices/hardware',
    summary: 'Printers, terminals, scales and bridges of this branch',
    access: 'devices.manage',
    scope: 'branch',
    response: Hardware,
  }),
  addPeripheral: endpoint({
    method: 'POST',
    path: '/devices/peripherals',
    summary: 'Add a printer, card terminal or scale',
    access: 'devices.manage',
    scope: 'branch',
    body: PeripheralInput,
    response: Peripheral,
  }),
  updatePeripheral: endpoint({
    method: 'PUT',
    path: '/devices/peripherals/:id',
    summary: 'Change or rename a printer, card terminal or scale',
    access: 'devices.manage',
    scope: 'branch',
    params: IdParams,
    body: PeripheralInput,
    response: Peripheral,
  }),
  removePeripheral: endpoint({
    method: 'DELETE',
    path: '/devices/peripherals/:id',
    summary: 'Take a printer, card terminal or scale away',
    access: 'devices.manage',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  testPeripheral: endpoint({
    method: 'POST',
    path: '/devices/peripherals/:id/test',
    summary: 'Print a test page, or ask a terminal or scale to answer',
    access: 'devices.manage',
    scope: 'branch',
    params: IdParams,
    response: JobIds,
  }),
  openDrawerTest: endpoint({
    method: 'POST',
    path: '/devices/peripherals/:id/drawer',
    summary: 'Open the cash drawer on this printer',
    access: 'devices.manage',
    scope: 'branch',
    params: IdParams,
    body: z.object({ reason: z.string().trim().min(2).max(200) }),
    response: JobIds,
  }),
  renameBridge: endpoint({
    method: 'PUT',
    path: '/devices/bridges/:id',
    summary: 'Rename a bridge',
    access: 'devices.manage',
    scope: 'branch',
    params: IdParams,
    body: z.object({ name: Name }),
    response: Ok,
  }),

  printReceipt: endpoint({
    method: 'POST',
    path: '/devices/print/receipt',
    summary: 'Print an invoice or credit note on the receipt printer',
    access: 'devices.print',
    scope: 'branch',
    // A receipt of an earlier day needs tax.view: a manager may approve it.
    approval: true,
    body: z.object({ invoiceId: Id.nullish(), creditNoteId: Id.nullish() }),
    response: PrintResult,
  }),
  printLabel: endpoint({
    method: 'POST',
    path: '/devices/print/label',
    summary: 'Print a label with weight, price and barcode',
    access: 'devices.print',
    scope: 'branch',
    body: LabelInput,
    response: PrintResult,
  }),
  jobs: endpoint({
    method: 'GET',
    path: '/devices/jobs',
    summary: 'Recent printing, problems first',
    access: 'devices.print',
    scope: 'branch',
    query: z.object({ show: z.enum(['problems', 'recent']).default('problems') }),
    response: z.array(PrintJob),
  }),
  job: endpoint({
    method: 'GET',
    path: '/devices/jobs/:id',
    summary: 'How one job went',
    access: 'devices.print',
    scope: 'branch',
    params: IdParams,
    response: PrintJob.extend({ grams: z.int().nullable() }),
  }),
  jobPicture: endpoint({
    method: 'GET',
    path: '/devices/jobs/:id/picture',
    summary: 'A job as it looks on paper, for screens and the browser printer',
    access: 'devices.print',
    scope: 'branch',
    params: IdParams,
    response: z.object({ title: z.string(), widthDots: z.int(), png: z.string() }),
  }),
  retryJob: endpoint({
    method: 'POST',
    path: '/devices/jobs/:id/retry',
    summary: 'Try again, or print again as a copy',
    access: 'devices.print',
    scope: 'branch',
    params: IdParams,
    body: z.object({ printerId: Id.nullish() }),
    response: PrintResult,
  }),
  dismissJob: endpoint({
    method: 'POST',
    path: '/devices/jobs/:id/dismiss',
    summary: 'Forget a failed job, because it was dealt with',
    access: 'devices.print',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  weigh: endpoint({
    method: 'POST',
    path: '/devices/weigh',
    summary: 'Ask the scale for the weight on it',
    access: 'devices.print',
    scope: 'branch',
    body: z.object({ tillId: Id.nullish() }),
    response: PrintResult,
  }),
  scaleLabels: endpoint({
    method: 'GET',
    path: '/devices/scale-labels',
    summary: 'Which scale labels carry a price',
    access: 'devices.manage',
    scope: 'branch',
    response: ScaleLabels,
  }),
  saveScaleLabels: endpoint({
    method: 'PUT',
    path: '/devices/scale-labels',
    summary: 'Say which scale labels carry a price',
    access: 'devices.manage',
    scope: 'branch',
    body: ScaleLabels,
    response: ScaleLabels,
  }),
  scanned: endpoint({
    method: 'GET',
    path: '/devices/barcodes/:code',
    summary: 'The menu item a barcode stands for',
    access: 'ordering.take_orders',
    scope: 'branch',
    params: z.object({ code: z.string().regex(/^[0-9A-Za-z-]{1,40}$/) }),
    response: Scanned,
  }),

  showOnDisplay: endpoint({
    method: 'PUT',
    path: '/devices/display/:till',
    summary: 'Change what the customer screen of a till shows',
    access: 'ordering.take_orders',
    scope: 'branch',
    params: z.object({ till: Id }),
    body: DisplaySnapshot,
    response: Ok,
  }),
  chooseTip: endpoint({
    method: 'POST',
    path: '/devices/display/:till/tip',
    summary: 'The guest answers the tip question on their screen',
    access: 'device',
    scope: 'branch',
    params: z.object({ till: Id }),
    body: z.object({ tipFils: Fils }),
    response: Ok,
  }),
  display: endpoint({
    method: 'GET',
    path: '/devices/display/:till',
    summary: 'What the customer screen shows',
    access: 'device',
    scope: 'branch',
    params: z.object({ till: Id }),
    response: Display,
  }),
  displayTills: endpoint({
    method: 'GET',
    path: '/devices/tills',
    summary: 'Tills a customer screen can follow',
    access: 'device',
    scope: 'branch',
    response: z.array(z.object({ id: Id, name: z.string() })),
  }),

  menuBoards: endpoint({
    method: 'GET',
    path: '/devices/menu-boards',
    summary: 'Menu boards, the screens paired for them and the sections to choose from',
    access: 'devices.manage',
    scope: 'branch',
    response: z.object({
      boards: z.array(MenuBoard),
      screens: z.array(z.object({ id: Id, name: z.string(), paired: z.boolean() })),
      sections: z.array(z.object({ id: Id, name: z.string(), nameAr: z.string().nullable() })),
    }),
  }),
  saveMenuBoard: endpoint({
    method: 'PUT',
    path: '/devices/menu-boards/:id',
    summary: 'Set up a menu board',
    access: 'devices.manage',
    scope: 'branch',
    params: z.object({ id: Id }),
    body: MenuBoardInput,
    response: Ok,
  }),
  removeMenuBoard: endpoint({
    method: 'DELETE',
    path: '/devices/menu-boards/:id',
    summary: 'Remove a menu board',
    access: 'devices.manage',
    scope: 'branch',
    params: z.object({ id: Id }),
    response: Ok,
  }),
  menuBoard: endpoint({
    method: 'GET',
    path: '/devices/menu-board',
    summary: 'What this menu board screen shows now',
    access: 'device',
    scope: 'branch',
    response: MenuBoardView,
  }),

  replaceable: endpoint({
    method: 'GET',
    path: '/devices/replaceable',
    summary: 'Tills and tablets this one can take the place of, and the hardware each has',
    access: 'ordering.take_orders',
    scope: 'branch',
    response: z.array(ReplaceableDevice),
  }),
  takeOverDevice: endpoint({
    method: 'POST',
    path: '/devices/take-over',
    summary: 'Disconnect a till or tablet that broke, and move its printers, drawer and terminal here',
    access: 'ordering.take_orders',
    scope: 'branch',
    secret: true,
    body: z.object({
      deviceId: Id,
      /** This browser's name for the baskets it holds. */
      holder: Id,
      /** Of somebody who may take money, or of a manager when it is asked for. Not needed for a waiter tablet. */
      pin: Pin.optional(),
    }),
    response: z.object({ moved: z.array(z.string()), baskets: z.array(TakenBasket) }),
  }),
  /** Screens that stand in for a till right now. */
  spares: endpoint({
    method: 'GET',
    path: '/devices/spares',
    summary: 'Phones and tablets standing in for a till',
    access: 'ordering.take_orders',
    scope: 'branch',
    response: z.array(Spare),
  }),
  becomeSpare: endpoint({
    method: 'POST',
    path: '/devices/spare',
    summary: 'Make this phone or tablet a till, in place of one that broke',
    access: 'ordering.take_orders',
    scope: 'branch',
    secret: true,
    body: z.object({
      /** The till it stands in for. Left out: one more till. */
      deviceId: Id.optional(),
      /** This browser's name for the baskets it holds. */
      holder: Id,
      /** A manager's. */
      pin: Pin,
    }),
    response: z.object({
      /** For a phone that was set up as nothing: its person signed in on the new till. Else empty. */
      token: z.string(),
      deviceToken: z.string(),
      moved: z.array(z.string()),
      baskets: z.array(TakenBasket),
    }),
  }),
  endSpare: endpoint({
    method: 'POST',
    path: '/devices/spare/:id/end',
    summary: 'The till is back: give it its printers and drawer again',
    access: 'ordering.take_orders',
    scope: 'branch',
    secret: true,
    params: IdParams,
    body: z.object({ pin: Pin }),
    response: z.object({ moved: z.array(z.string()) }),
  }),
  buzzers: endpoint({
    method: 'GET',
    path: '/devices/buzzers',
    summary: 'Whether guest buzzers can be rung from this branch',
    access: 'ordering.take_orders',
    scope: 'branch',
    response: z.object({ available: z.boolean() }),
  }),
  giveBuzzer: endpoint({
    method: 'PUT',
    path: '/devices/orders/:id/buzzer',
    summary: 'Hand a guest buzzer out with an order. It rings when food or drinks are ready',
    access: 'ordering.take_orders',
    scope: 'branch',
    params: IdParams,
    body: z.object({ number: BuzzerNumber }),
    response: Ok,
  }),
  ringBuzzer: endpoint({
    method: 'POST',
    path: '/devices/buzzers/ring',
    summary: 'Ring a guest buzzer again',
    access: 'ordering.take_orders',
    scope: 'branch',
    body: z.object({ number: BuzzerNumber }),
    response: Ok,
  }),
  bridgeHello: endpoint({
    method: 'POST',
    path: '/devices/bridge/hello',
    summary: 'The bridge says it is there and what it can see',
    access: 'device',
    scope: 'branch',
    body: BridgeHello,
    response: Ok,
  }),
  bridgeJobs: endpoint({
    method: 'POST',
    path: '/devices/bridge/jobs',
    summary: 'The bridge takes what is waiting for it',
    access: 'device',
    scope: 'branch',
    response: z.object({ jobs: z.array(BridgeJob) }),
  }),
  bridgeResult: endpoint({
    method: 'POST',
    path: '/devices/bridge/jobs/:id/result',
    summary: 'The bridge says how a job went',
    access: 'device',
    scope: 'branch',
    params: IdParams,
    body: BridgeResult,
    response: Ok,
  }),
}
