import { z } from 'zod'
import { GuestCard } from '../guests/index.ts'
import { ConnectorInfo, ConnectorValues } from '../shared/connectors.ts'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDateTime, Language, Name, Ok } from '../shared/fields.ts'
import { Allergen } from '../shared/food.ts'

/** Public contract of the inbox module: endpoints, schemas and types. */

export const InboxChannel = z.enum(['whatsapp', 'sms', 'call', 'note'])
export type InboxChannel = z.infer<typeof InboxChannel>

/**
 * queued: waiting to be sent. sending: handed to the provider, answer not yet in. skipped: deliberately not sent.
 * expired: waited too long to still make sense. Calls: ringing, answered, missed, ended.
 */
export const MessageStatus = z.enum([
  'queued',
  'sending',
  'sent',
  'delivered',
  'read',
  'failed',
  'skipped',
  'expired',
  'received',
  'noted',
  'ringing',
  'answered',
  'missed',
  'ended',
])
export type MessageStatus = z.infer<typeof MessageStatus>

/** Texts the system sends by itself. Each can be reworded per company. */
export const TextKind = z.enum([
  'booking_confirmed',
  'booking_changed',
  'booking_cancelled',
  'booking_reminder',
  'table_ready',
  'table_free',
  'order_ready',
  'driver_on_way',
  'receipt',
  'payment_link',
  'missed_call',
  'sign_in_code',
  'campaign',
  'staff_alert',
  'quotation',
  'gift_card',
  'complaint_followup',
  'why_left',
])
export type TextKind = z.infer<typeof TextKind>

export const Message = z.object({
  id: Id,
  channel: InboxChannel,
  direction: z.enum(['in', 'out', 'note']),
  /** What it is: a plain text, a picture, a call, or one of the texts the system sends. */
  kind: z.string(),
  body: z.string(),
  at: IsoDateTime,
  status: MessageStatus,
  /** Why it was not sent, as a code with a text in the screens. */
  problem: z.string().nullable(),
  by: z.string().nullable(),
  fileId: Id.nullable(),
  fileMime: z.string().nullable(),
  durationSeconds: z.int().nullable(),
  recordingUrl: z.string().nullable(),
})
export type Message = z.infer<typeof Message>

export const ThreadSummary = z.object({
  id: Id,
  phone: z.string(),
  name: z.string().nullable(),
  guestId: Id.nullable(),
  unread: z.int(),
  missedCall: z.boolean(),
  needsPerson: z.boolean(),
  done: z.boolean(),
  snoozedUntil: IsoDateTime.nullable(),
  assigneeId: Id.nullable(),
  assigneeName: z.string().nullable(),
  lastAt: IsoDateTime.nullable(),
  lastText: z.string(),
  lastChannel: InboxChannel.nullable(),
  lastDirection: z.enum(['in', 'out', 'note']).nullable(),
})
export type ThreadSummary = z.infer<typeof ThreadSummary>

export const BookingBrief = z.object({
  reservationId: Id,
  at: IsoDateTime,
  businessDay: z.string(),
  partySize: z.int(),
  name: z.string(),
  status: z.enum(['booked', 'arrived', 'cancelled', 'no_show']),
  /** What the booked party must not eat. Empty for those who may not see health information. */
  allergies: z.array(Allergen).default([]),
})
export type BookingBrief = z.infer<typeof BookingBrief>

export const VisitBrief = z.object({
  at: IsoDateTime,
  items: z.array(z.object({ name: z.string(), nameAr: z.string().nullable() })),
})
export type VisitBrief = z.infer<typeof VisitBrief>

/** Who is on the other end: everything a host wants before saying hello. */
export const Caller = z.object({
  threadId: Id,
  phone: z.string(),
  name: z.string().nullable(),
  guest: GuestCard.nullable(),
  /** False when the person may not see allergies, so silence is not read as "none". */
  seesAllergies: z.boolean(),
  today: z.array(BookingBrief),
  next: z.array(BookingBrief),
  past: z.array(VisitBrief),
})
export type Caller = z.infer<typeof Caller>

export const Call = z.object({
  id: Id,
  phone: z.string(),
  at: IsoDateTime,
  status: z.enum(['ringing', 'answered', 'missed', 'ended']),
  line: z.string().nullable(),
  caller: Caller,
})
export type Call = z.infer<typeof Call>

export const ThreadDetail = z.object({
  thread: ThreadSummary,
  messages: z.array(Message),
  caller: Caller,
  language: Language,
  /** Until when a WhatsApp message may be written freely. Null: only approved texts. */
  freeUntil: IsoDateTime.nullable(),
  /** The channel a reply goes by, or null when nothing is connected. */
  replyBy: z.enum(['whatsapp', 'sms']).nullable(),
  menuUrl: z.string().nullable(),
})
export type ThreadDetail = z.infer<typeof ThreadDetail>

export const ThreadFilter = z.enum(['open', 'missed', 'mine', 'snoozed', 'all'])
export type ThreadFilter = z.infer<typeof ThreadFilter>

export const QuickReply = z.object({
  id: Id,
  title: Name,
  titleAr: z.string().trim().max(120).default(''),
  bodyEn: z.string().trim().min(1).max(1000),
  bodyAr: z.string().trim().min(1).max(1000),
})
export type QuickReply = z.infer<typeof QuickReply>

export const MessageText = z.object({
  kind: TextKind,
  bodyEn: z.string().trim().min(1).max(1000),
  bodyAr: z.string().trim().min(1).max(1000),
  /** The name under which Meta approved this text, needed more than 24 hours after the guest last wrote. */
  whatsappTemplate: z
    .string()
    .trim()
    .max(512)
    .regex(/^[a-z0-9_]*$/, 'Small letters, numbers and underscores')
    .default(''),
  /** Off: this text is never sent. */
  enabled: z.boolean().default(true),
})
export type MessageText = z.infer<typeof MessageText>

/** A text with the places it may use, such as {name}. */
export const EditableText = MessageText.extend({ places: z.array(z.string()) })
export type EditableText = z.infer<typeof EditableText>

export const PhoneSystem = z.enum(['generic', '3cx', 'yeastar', 'box'])
export type PhoneSystem = z.infer<typeof PhoneSystem>

export const PhoneLine = z.object({
  id: Id,
  name: z.string(),
  system: PhoneSystem,
  /** The address the phone system calls. */
  url: z.string(),
  lastHeardAt: IsoDateTime.nullable(),
})
export type PhoneLine = z.infer<typeof PhoneLine>

export const MessagingChannel = z.enum(['whatsapp', 'sms'])
export type MessagingChannel = z.infer<typeof MessagingChannel>

export const MessagingAccountInput = z.discriminatedUnion('channel', [
  z.object({
    channel: z.literal('whatsapp'),
    /** test keeps messages on the server, for trying things out. */
    provider: z.enum(['meta', 'test']),
    phoneNumberId: z.string().trim().max(40).default(''),
    /** Left empty keeps the saved one. */
    accessToken: z.string().trim().max(1000).default(''),
    appSecret: z.string().trim().max(200).default(''),
  }),
  z.object({
    channel: z.literal('sms'),
    /** One of the companies the server lists, or test. */
    provider: z.string().max(40),
    url: z.union([z.url({ protocol: /^https$/ }), z.literal('')]).default(''),
    /** What that company asks for, by field name. A secret left empty keeps the saved one. */
    fields: ConnectorValues.default({}),
    senderId: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9 ]{0,8}$/, 'At most 8 letters or numbers')
      .default(''),
    accessToken: z.string().trim().max(1000).default(''),
  }),
])
export type MessagingAccountInput = z.infer<typeof MessagingAccountInput>

export const MessagingAccount = z.object({
  channel: MessagingChannel,
  provider: z.string(),
  /** What was typed in and is not secret, and which secrets are saved. */
  values: z.record(z.string(), z.string()),
  saved: z.array(z.string()),
  phoneNumberId: z.string(),
  url: z.string(),
  senderId: z.string(),
  hasAccessToken: z.boolean(),
  hasAppSecret: z.boolean(),
  /** What still has to be filled in before it works. */
  missing: z.array(z.string()),
  webhookUrl: z.string().nullable(),
  verifyToken: z.string().nullable(),
})
export type MessagingAccount = z.infer<typeof MessagingAccount>

export const InboxSettings = z.object({
  /** Answer simple booking requests on WhatsApp with buttons. */
  chatBooking: z.boolean().default(false),
  /** Answer "order" with the shop's link and "the same again" with the last order to confirm. */
  chatOrdering: z.boolean().default(false),
  /** Keep the address of a call recording when the phone system sends one. Callers must be told. */
  keepRecordings: z.boolean().default(false),
  menuUrl: z.union([z.url(), z.literal('')]).default(''),
})
export type InboxSettings = z.infer<typeof InboxSettings>

export const ConnectedChannels = z.object({ whatsapp: z.boolean(), sms: z.boolean() })
export type ConnectedChannels = z.infer<typeof ConnectedChannels>

export const DoNotCall = z.object({
  number: z.string(),
  source: z.enum(['asked', 'list', 'staff']),
  addedAt: IsoDateTime,
})
export type DoNotCall = z.infer<typeof DoNotCall>

const Typed = z.string().trim().min(1).max(30)
const ReplyText = z.string().trim().min(1).max(1000)

export const AssistantSettings = z.object({
  provider: z.string().nullable(),
  /** Where a caller is passed when a person is wanted. */
  handoverPhone: z.string(),
  /** The secrets already saved, by name. */
  saved: z.array(z.string()),
  companies: z.array(ConnectorInfo),
  /** Where the telephone service sends the calls. */
  address: z.string().nullable(),
  lastCalledAt: IsoDateTime.nullable(),
})
export type AssistantSettings = z.infer<typeof AssistantSettings>

export const MyAssistant = z.object({
  /** The person's own linked WhatsApp number. */
  phone: z.string().nullable(),
  pairedAt: IsoDateTime.nullable(),
  /** False while no WhatsApp number of the company is connected. */
  available: z.boolean(),
})
export type MyAssistant = z.infer<typeof MyAssistant>

export const inboxApi = {
  myAssistant: endpoint({
    method: 'GET',
    path: '/inbox/my-assistant',
    summary: 'Whether my own WhatsApp number is linked to the assistant',
    access: 'session',
    only: 'cloud',
    response: MyAssistant,
  }),
  linkMyAssistant: endpoint({
    method: 'POST',
    path: '/inbox/my-assistant/code',
    summary: 'A code to send from my WhatsApp, to link it',
    access: 'session',
    only: 'cloud',
    secret: true,
    response: z.object({ code: z.string() }),
  }),
  unlinkMyAssistant: endpoint({
    method: 'DELETE',
    path: '/inbox/my-assistant',
    summary: 'End the link with my WhatsApp',
    access: 'session',
    only: 'cloud',
    response: Ok,
  }),
  assistant: endpoint({
    method: 'GET',
    path: '/inbox/assistant',
    summary: 'The assistant that answers the telephone',
    access: 'inbox.settings',
    scope: 'branch',
    only: 'cloud',
    response: AssistantSettings,
  }),
  saveAssistant: endpoint({
    method: 'PUT',
    path: '/inbox/assistant',
    summary: 'Connect or remove the telephone assistant',
    access: 'inbox.settings',
    scope: 'branch',
    only: 'cloud',
    secret: true,
    body: z.object({
      provider: z.string().max(40).nullable(),
      handoverPhone: z.string().max(40).default(''),
      fields: ConnectorValues.default({}),
    }),
    response: Ok,
  }),
  threads: endpoint({
    method: 'GET',
    path: '/inbox/threads',
    summary: 'Conversations of a branch, the ones that need someone first',
    access: 'inbox.view',
    scope: 'branch',
    query: z.object({ show: ThreadFilter.default('open'), q: z.string().trim().max(60).optional() }),
    response: z.object({
      items: z.array(ThreadSummary),
      open: z.int(),
      missed: z.int(),
      channels: ConnectedChannels,
    }),
  }),
  unread: endpoint({
    method: 'GET',
    path: '/inbox/unread',
    summary: 'How many conversations have something nobody has read',
    access: 'inbox.view',
    scope: 'branch',
    response: z.object({ count: z.int() }),
  }),
  thread: endpoint({
    method: 'GET',
    path: '/inbox/threads/:id',
    summary: 'One conversation and who it is with',
    access: 'inbox.view',
    scope: 'branch',
    params: IdParams,
    response: ThreadDetail,
  }),
  start: endpoint({
    method: 'POST',
    path: '/inbox/threads',
    summary: 'Open the conversation of a phone number',
    access: 'inbox.reply',
    scope: 'branch',
    body: z.object({ phone: Typed, name: Name.optional() }),
    response: z.object({ id: Id }),
  }),
  markRead: endpoint({
    method: 'POST',
    path: '/inbox/threads/:id/read',
    summary: 'Somebody has read the conversation',
    access: 'inbox.view',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  reply: endpoint({
    method: 'POST',
    path: '/inbox/threads/:id/messages',
    summary: 'Write to the guest',
    access: 'inbox.reply',
    scope: 'branch',
    params: IdParams,
    body: z.union([
      z.object({ text: ReplyText }),
      /** One of the system texts, such as "sorry we missed your call". */
      z.object({ template: z.literal('missed_call') }),
    ]),
    response: z.object({ id: Id }),
  }),
  retry: endpoint({
    method: 'POST',
    path: '/inbox/messages/:id/retry',
    summary: 'Try again to send a message that failed',
    access: 'inbox.reply',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  note: endpoint({
    method: 'POST',
    path: '/inbox/threads/:id/notes',
    summary: 'A note for colleagues, never sent to the guest',
    access: 'inbox.reply',
    scope: 'branch',
    params: IdParams,
    body: z.object({ text: ReplyText }),
    response: Ok,
  }),
  handle: endpoint({
    method: 'POST',
    path: '/inbox/threads/:id/handle',
    summary: 'Take care of it, let it go, finish, reopen or put off',
    access: 'inbox.reply',
    scope: 'branch',
    params: IdParams,
    body: z.discriminatedUnion('action', [
      z.object({ action: z.literal('assign'), userId: Id.nullable() }),
      z.object({ action: z.literal('done') }),
      z.object({ action: z.literal('reopen') }),
      z.object({ action: z.literal('snooze'), until: IsoDateTime }),
    ]),
    response: Ok,
  }),
  colleagues: endpoint({
    method: 'GET',
    path: '/inbox/colleagues',
    summary: 'People a conversation can be given to',
    access: 'inbox.reply',
    scope: 'branch',
    response: z.array(z.object({ id: Id, name: z.string(), nameAr: z.string().nullable() })),
  }),

  ringing: endpoint({
    method: 'GET',
    path: '/inbox/calls/ringing',
    summary: 'Calls that are ringing or just came in, with who is calling',
    access: 'inbox.calls',
    scope: 'branch',
    response: z.array(Call),
  }),
  incomingCall: endpoint({
    method: 'POST',
    path: '/inbox/calls',
    summary: 'Type in a call that just came, when the phone system does not tell',
    access: 'inbox.calls',
    scope: 'branch',
    body: z.object({ phone: Typed, missed: z.boolean().default(false) }),
    response: z.object({ id: Id, threadId: Id }),
  }),
  setCall: endpoint({
    method: 'POST',
    path: '/inbox/calls/:id',
    summary: 'A call was picked up, or was missed',
    access: 'inbox.calls',
    scope: 'branch',
    params: IdParams,
    body: z.object({ status: z.enum(['answered', 'missed', 'ended']) }),
    response: Ok,
  }),

  replies: endpoint({
    method: 'GET',
    path: '/inbox/replies',
    summary: 'Ready replies',
    access: 'inbox.view',
    response: z.array(QuickReply),
  }),
  saveReply: endpoint({
    method: 'PUT',
    path: '/inbox/replies/:id',
    summary: 'Add or change a ready reply',
    access: 'inbox.settings',
    wholeCompany: true,
    params: IdParams,
    body: QuickReply.omit({ id: true }),
    response: Ok,
  }),
  deleteReply: endpoint({
    method: 'DELETE',
    path: '/inbox/replies/:id',
    summary: 'Remove a ready reply',
    access: 'inbox.settings',
    wholeCompany: true,
    params: IdParams,
    response: Ok,
  }),

  texts: endpoint({
    method: 'GET',
    path: '/inbox/texts',
    summary: 'The texts the system sends, as this company words them',
    access: 'inbox.settings',
    response: z.array(EditableText),
  }),
  saveText: endpoint({
    method: 'PUT',
    path: '/inbox/texts/:kind',
    summary: 'Reword a text',
    access: 'inbox.settings',
    wholeCompany: true,
    params: z.object({ kind: TextKind }),
    body: MessageText.omit({ kind: true }),
    response: Ok,
  }),
  resetText: endpoint({
    method: 'DELETE',
    path: '/inbox/texts/:kind',
    summary: 'Go back to the wording that came with the system',
    access: 'inbox.settings',
    wholeCompany: true,
    params: z.object({ kind: TextKind }),
    response: Ok,
  }),

  settings: endpoint({
    method: 'GET',
    path: '/inbox/settings',
    summary: 'How this branch handles calls and messages',
    access: 'inbox.settings',
    scope: 'branch',
    response: z.object({
      settings: InboxSettings,
      channels: ConnectedChannels,
      lines: z.array(PhoneLine),
    }),
  }),
  saveSettings: endpoint({
    method: 'PUT',
    path: '/inbox/settings',
    summary: 'Change how this branch handles calls and messages',
    access: 'inbox.settings',
    scope: 'branch',
    body: InboxSettings,
    response: Ok,
  }),
  addLine: endpoint({
    method: 'POST',
    path: '/inbox/lines',
    summary: 'Connect a phone system. The secret is shown once.',
    access: 'inbox.settings',
    scope: 'branch',
    secret: true,
    body: z.object({ name: Name, system: PhoneSystem }),
    response: PhoneLine.extend({ secret: z.string() }),
  }),
  removeLine: endpoint({
    method: 'DELETE',
    path: '/inbox/lines/:id',
    summary: 'Disconnect a phone system',
    access: 'inbox.settings',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  accounts: endpoint({
    method: 'GET',
    path: '/inbox/accounts/:branchId',
    summary: 'The WhatsApp number and SMS sender of a branch',
    access: 'inbox.settings',
    only: 'cloud',
    params: z.object({ branchId: Id }),
    response: z.object({
      items: z.array(MessagingAccount),
      smsCompanies: z.array(ConnectorInfo),
      testAvailable: z.boolean(),
    }),
  }),
  saveAccount: endpoint({
    method: 'PUT',
    path: '/inbox/accounts/:branchId',
    summary: 'Connect or change a WhatsApp number or SMS sender',
    access: 'inbox.settings',
    only: 'cloud',
    params: z.object({ branchId: Id }),
    body: MessagingAccountInput,
    response: Ok,
  }),
  removeAccount: endpoint({
    method: 'DELETE',
    path: '/inbox/accounts/:branchId/:channel',
    summary: 'Disconnect a channel',
    access: 'inbox.settings',
    only: 'cloud',
    params: z.object({ branchId: Id, channel: MessagingChannel }),
    response: Ok,
  }),
  doNotCall: endpoint({
    method: 'GET',
    path: '/inbox/do-not-call',
    summary: 'Numbers that get no marketing',
    access: 'inbox.settings',
    response: z.object({ total: z.int(), items: z.array(DoNotCall) }),
  }),
  addDoNotCall: endpoint({
    method: 'POST',
    path: '/inbox/do-not-call',
    summary: 'Add numbers that may get no marketing, such as from the Do Not Call Register',
    access: 'inbox.settings',
    wholeCompany: true,
    body: z.object({ numbers: z.array(Typed).min(1).max(5000), source: z.enum(['list', 'staff']) }),
    response: z.object({ added: z.int(), unreadable: z.int() }),
  }),
  removeDoNotCall: endpoint({
    method: 'DELETE',
    path: '/inbox/do-not-call/:number',
    summary: 'Take a number off the list',
    access: 'inbox.settings',
    wholeCompany: true,
    params: z.object({ number: z.string().min(5).max(20) }),
    response: Ok,
  }),
}
