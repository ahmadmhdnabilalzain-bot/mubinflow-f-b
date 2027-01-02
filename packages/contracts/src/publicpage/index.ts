/** Public contract of the public page: one address per venue, opened from social media, search and print. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { GuestBrand, Id } from '../shared/fields.ts'

/** Where a visitor came from. Each has its own link, so the owner sees what brings guests. */
export const PageSource = z.enum(['direct', 'instagram', 'google', 'print'])
export type PageSource = z.infer<typeof PageSource>
export const PageStep = z.enum(['view', 'dine_in', 'delivery', 'pickup', 'booked'])
export type PageStep = z.infer<typeof PageStep>

/** The name in the address: /v/<name>. */
export const PageSlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/)

const Text = (max: number) => z.string().trim().max(max)
const WhatsApp = z
  .string()
  .trim()
  .max(30)
  .regex(/^\+?[0-9 ()-]*$/)

/** The parts of the page the venue can put in its own order. */
export const PagePart = z.enum(['choices', 'more', 'about', 'pictures', 'hours', 'contact'])
export type PagePart = z.infer<typeof PagePart>
export const PAGE_PARTS: readonly PagePart[] = PagePart.options

/** What else a venue may offer. Each shows where the venue switched that feature on. */
export const PageExtra = z.enum(['waitlist', 'tickets', 'gift_card', 'private_event', 'leftovers'])
export type PageExtra = z.infer<typeof PageExtra>

export const PageContent = z.object({
  headlineEn: Text(80).default(''),
  headlineAr: Text(80).default(''),
  aboutEn: Text(600).default(''),
  aboutAr: Text(600).default(''),
  coverFileId: Id.nullable().default(null),
  /** Off hides the choice even where the venue offers it. */
  dineIn: z.boolean().default(true),
  delivery: z.boolean().default(true),
  pickup: z.boolean().default(true),
  /** "Chat with us". Empty: no button. */
  whatsapp: WhatsApp.default(''),
  call: z.boolean().default(true),
  pictureFileIds: z.array(Id).max(6).default([]),
  /** Parts left out of this list follow in the usual order. */
  order: z.array(PagePart).max(12).default([]),
})
export type PageContent = z.infer<typeof PageContent>

export const PageSettings = z.object({
  slug: PageSlug,
  published: z.boolean(),
  content: PageContent,
})
export type PageSettings = z.infer<typeof PageSettings>

export const PageSettingsView = z.object({
  /** Null until the first save. */
  settings: PageSettings.nullable(),
  suggestedSlug: z.string(),
  /** Where the page is, without a source. */
  url: z.string(),
  /** What the venue offers today. A switch for something not offered changes nothing. */
  offers: z.object({ dineIn: z.boolean(), delivery: z.boolean(), pickup: z.boolean() }),
  /** The last 30 days. */
  sources: z.array(z.object({ source: PageSource, views: z.int(), choices: z.int(), bookings: z.int() })),
})
export type PageSettingsView = z.infer<typeof PageSettingsView>

export const PublicPage = z.object({
  branchId: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  branchName: z.string(),
  branchNameAr: z.string().nullable(),
  address: z.string().nullable(),
  addressAr: z.string().nullable(),
  brand: GuestBrand,
  coverFileId: Id.nullable(),
  headlineEn: z.string(),
  headlineAr: z.string(),
  aboutEn: z.string(),
  aboutAr: z.string(),
  /** Only what the venue offers now is here. */
  dineIn: z.boolean(),
  delivery: z.boolean(),
  pickup: z.boolean(),
  whatsapp: z.string().nullable(),
  phone: z.string().nullable(),
  extras: z.array(PageExtra),
  pictureFileIds: z.array(Id),
  /** Every part once, in the venue's order. */
  order: z.array(PagePart),
  /** The sittings guests can book. Empty where tables cannot be booked online. */
  hours: z.array(
    z.object({
      name: z.string(),
      nameAr: z.string(),
      /** 0 is Sunday. Empty: every day. */
      days: z.array(z.int()),
      from: z.string(),
      to: z.string(),
    }),
  ),
})
export type PublicPage = z.infer<typeof PublicPage>

const LOOK = { max: 600, minutes: 5 }
const SlugParams = z.object({ slug: PageSlug })
const BranchParams = z.object({ branchId: Id })
// Whole-company scope: the name in the address is claimed in the cloud, also for a branch with its own server.
const setup = { access: 'publicpage.manage', only: 'cloud' } as const

export const publicPageApi = {
  show: endpoint({
    method: 'GET',
    path: '/public-page/:slug',
    summary: "A venue's public page",
    access: 'public',
    limit: LOOK,
    params: SlugParams,
    response: PublicPage,
  }),
  visit: endpoint({
    method: 'POST',
    path: '/public-page/:slug/visit',
    summary: 'Count a step on the public page',
    access: 'public',
    limit: LOOK,
    params: SlugParams,
    body: z.object({ source: PageSource, step: PageStep }),
    response: z.object({ ok: z.literal(true) }),
  }),
  settings: endpoint({
    method: 'GET',
    path: '/public-page-settings/:branchId',
    summary: 'The public page of a branch and what brings its visitors',
    ...setup,
    params: BranchParams,
    response: PageSettingsView,
  }),
  save: endpoint({
    method: 'PUT',
    path: '/public-page-settings/:branchId',
    summary: 'Save the public page of a branch',
    ...setup,
    params: BranchParams,
    body: PageSettings,
    response: PageSettingsView,
  }),
}
