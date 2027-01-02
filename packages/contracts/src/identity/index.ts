import { z } from 'zod'
import { BUILTIN_ROLES, PERMISSION_KEYS } from '../permissions.ts'
import { endpoint } from '../shared/endpoint.ts'
import {
  Emirate,
  Id,
  IdParams,
  IsoDate,
  IsoDateTime,
  inEitherLanguage,
  Language,
  Name,
  NameInEitherLanguage,
  Ok,
  OptionalText,
  Page,
  paged,
  VenueType,
} from '../shared/fields.ts'

/** Public contract of the identity module: endpoints, schemas and types. */

export const PermissionKey = z.enum(PERMISSION_KEYS as [string, ...string[]])
export const Password = z.string().min(10, 'At least 10 characters').max(200)
export const Pin = z.string().regex(/^\d{4,6}$/, '4 to 6 digits')
/** Tax Registration Number: 15 digits, starts with 1 and ends with 3. */
export const Trn = z.string().regex(/^1\d{13}3$/, '15 digits, starting with 1 and ending with 3')

/** A company that sells, with its own tax number. The first one is the company itself. */
export const LegalEntity = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  trn: z.string().nullable(),
  vatRegisteredOn: IsoDate.nullable(),
  tradeLicenceNo: z.string().nullable(),
  address: z.string().nullable(),
  addressAr: z.string().nullable(),
  emirate: Emirate.nullable(),
  primary: z.boolean(),
})
export type LegalEntity = z.infer<typeof LegalEntity>

export const LegalEntityInput = z.object({
  name: Name,
  nameAr: OptionalText,
  trn: Trn.nullish(),
  vatRegisteredOn: IsoDate.nullish(),
  tradeLicenceNo: OptionalText,
  address: OptionalText,
  addressAr: OptionalText,
  emirate: Emirate,
})
export type LegalEntityInput = z.infer<typeof LegalEntityInput>

export const BranchEntity = z.object({ branchId: Id, entityId: Id, from: IsoDate })
export type BranchEntity = z.infer<typeof BranchEntity>
export const BranchEntityInput = z.object({ entityId: Id, from: IsoDate })
export type BranchEntityInput = z.infer<typeof BranchEntityInput>

export const Branch = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  emirate: Emirate,
  zone: z.string(),
  area: z.string().nullable(),
  address: z.string().nullable(),
  addressAr: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  tradeLicenceNo: z.string().nullable(),
  venueTypes: z.array(VenueType),
  insideHotel: z.boolean(),
  /** The day it opened to the public, where that matters: new outlets are let off some duties. */
  openedOn: IsoDate.nullable().optional(),
  alcoholLicensed: z.boolean(),
  shishaLicensed: z.boolean(),
  seats: z.number().nullable(),
  closingHour: z.number(),
  runMode: z.enum(['cloud', 'venue']),
  status: z.enum(['active', 'paused', 'closed']),
})
export type Branch = z.infer<typeof Branch>

export const BranchInput = inEitherLanguage(
  z
    .object({
      name: NameInEitherLanguage,
      nameAr: OptionalText,
      emirate: Emirate,
      zone: z.string().trim().min(1).max(40).default('mainland'),
      area: OptionalText,
      address: OptionalText,
      addressAr: OptionalText,
      phone: OptionalText,
      email: z.email().nullish(),
      tradeLicenceNo: OptionalText,
      venueTypes: z.array(VenueType).min(1),
      insideHotel: z.boolean().default(false),
      openedOn: IsoDate.nullish(),
      alcoholLicensed: z.boolean().default(false),
      shishaLicensed: z.boolean().default(false),
      seats: z.int().min(0).max(20_000).nullish(),
      closingHour: z.int().min(0).max(23).default(5),
      status: z.enum(['active', 'paused', 'closed']).default('active'),
    })
    .refine((b) => !(b.emirate === 'SHJ' && b.alcoholLicensed), {
      path: ['alcoholLicensed'],
      message: 'Alcohol cannot be sold in Sharjah',
    })
    .refine((b) => !(b.emirate === 'SHJ' && b.shishaLicensed), {
      path: ['shishaLicensed'],
      message: 'Shisha cannot be served in Sharjah',
    }),
)
export type BranchInput = z.infer<typeof BranchInput>

export const Brand = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  logoFileId: Id.nullable(),
  color: z.string().nullable(),
})
export type Brand = z.infer<typeof Brand>

export const Company = z.object({
  id: Id,
  name: z.string(),
  legalName: z.string(),
  legalNameAr: z.string().nullable(),
  trn: z.string().nullable(),
  tradeLicenceNo: z.string().nullable(),
  language: Language,
  largeTaxpayer: z.boolean(),
  status: z.enum(['trial', 'active', 'suspended', 'closed']),
  setupCompletedAt: IsoDateTime.nullable(),
  /** Made to show the product: every screen says so. */
  demo: z.boolean(),
  /** Owners, managers and others with office rights must use two-step sign-in. */
  twoStepRequired: z.boolean(),
})
export type Company = z.infer<typeof Company>

export const Me = z.object({
  user: z.object({ id: Id, name: z.string(), language: Language, email: z.string().nullable() }),
  company: Company,
  branches: z.array(Branch),
  brands: z.array(Brand),
  /** Permissions held in every branch. */
  permissions: z.array(z.string()),
  /** Those that also cover what all branches share: held everywhere, or in each branch there is. */
  wholeCompany: z.array(z.string()),
  /** Extra permissions per branch. */
  branchPermissions: z.record(Id, z.array(z.string())),
  device: z.object({ id: Id, name: z.string(), kind: z.string(), branchId: Id }).nullable(),
  node: z.enum(['cloud', 'venue']),
  /** For somebody with office rights who has no two-step sign-in: must set it up, or should. */
  twoStep: z.enum(['required', 'suggested']).nullable(),
})
export type Me = z.infer<typeof Me>

export const RoleRef = z.object({
  branchId: Id.nullable(),
  builtinRole: z.enum(BUILTIN_ROLES).nullable(),
  roleId: Id.nullable(),
})
export const User = z.object({
  id: Id,
  name: z.string(),
  nameAr: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  language: Language,
  status: z.enum(['active', 'disabled']),
  hasPassword: z.boolean(),
  hasPin: z.boolean(),
  hasTwoStep: z.boolean(),
  /** How far back this person may look. Null: no limit. */
  reportDays: z.int().nullable(),
  roles: z.array(RoleRef),
})
export type User = z.infer<typeof User>
export const UserInput = z.object({
  name: Name,
  nameAr: OptionalText,
  email: z.email().nullish(),
  phone: OptionalText,
  language: Language.default('en'),
  status: z.enum(['active', 'disabled']).default('active'),
  roles: z.array(RoleRef).min(1),
  /** Leave out to keep the current one. */
  password: Password.optional(),
  pin: Pin.optional(),
  /** Days back in dated lists and reports. Null: no limit. Left out: unchanged. */
  reportDays: z.int().min(1).max(3650).nullable().optional(),
})
export type UserInput = z.infer<typeof UserInput>

export const Role = z.object({ id: Id, name: z.string(), permissions: z.array(z.string()) })
export const RoleInput = z.object({ name: Name, permissions: z.array(PermissionKey) })

/** What a reader types, or the serial number a card answers with. */
export const CardCode = z.string().trim().min(4).max(64)
export const SignInCard = z.object({ id: Id, label: z.string(), addedAt: IsoDateTime })
export type SignInCard = z.infer<typeof SignInCard>

export const DeviceKind = z.enum([
  'till',
  'waiter',
  'kitchen',
  'customer_display',
  'door',
  'bridge',
  'menu_board',
])
export const Device = z.object({
  id: Id,
  branchId: Id,
  name: z.string(),
  kind: DeviceKind,
  config: z.record(z.string(), z.unknown()),
  pairedAt: IsoDateTime.nullable(),
  lastSeenAt: IsoDateTime.nullable(),
})
export type Device = z.infer<typeof Device>

export const AuditEntry = z.object({
  id: Id,
  at: IsoDateTime,
  branchId: Id.nullable(),
  actorKind: z.string(),
  actorName: z.string().nullable(),
  approvedByName: z.string().nullable(),
  action: z.string(),
  entity: z.string().nullable(),
  entityId: Id.nullable(),
  details: z.record(z.string(), z.unknown()),
})

export const Notification = z.object({
  id: Id,
  branchId: Id.nullable(),
  kind: z.string(),
  severity: z.enum(['info', 'warning', 'critical']),
  params: z.record(z.string(), z.unknown()),
  link: z.string().nullable(),
  createdAt: IsoDateTime,
  read: z.boolean(),
})
export type Notification = z.infer<typeof Notification>

const SignedIn = z.object({ token: z.string(), expiresAt: IsoDateTime })

export const SignUpInput = z.object({
  companyName: Name,
  ownerName: Name,
  email: z.email(),
  password: Password,
  language: Language.default('en'),
  /** The owner's own number, so that we can reach a new customer. Printed nowhere. */
  phone: z.string().trim().max(30).optional(),
  branch: BranchInput,
})
export type SignUpInput = z.infer<typeof SignUpInput>
export const CompanyInput = z.object({
  name: Name,
  legalName: Name,
  legalNameAr: OptionalText,
  trn: Trn.nullish(),
  tradeLicenceNo: OptionalText,
  language: Language,
  largeTaxpayer: z.boolean().default(false),
})
export type CompanyInput = z.infer<typeof CompanyInput>
export const BrandInput = z.object({
  name: Name,
  nameAr: OptionalText,
  logoFileId: Id.nullish(),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .nullish(),
})
export type BrandInput = z.infer<typeof BrandInput>

export const ApprovalRequestRow = z.object({
  id: Id,
  permission: z.string(),
  what: z.string().nullable(),
  requestedName: z.string(),
  /** The dish or order it is about, where there is one. */
  subject: z
    .object({
      name: z.string(),
      nameAr: z.string().nullable(),
      amountFils: z.int().nullable(),
      /** What it costs now and what it will cost after a yes. */
      fromFils: z.int().nullable(),
      toFils: z.int().nullable(),
    })
    .nullable(),
  /** The reason typed with the request. Money is never read from the request: see subject. */
  figures: z.object({ reason: z.string().optional() }),
  askedAt: IsoDateTime,
})
export type ApprovalRequestRow = z.infer<typeof ApprovalRequestRow>

export const SettingChange = z.object({
  id: Id,
  /** Which setting, such as "ordering.settings". */
  key: z.string(),
  branchId: Id.nullable(),
  byName: z.string(),
  at: IsoDateTime,
  takenBackBy: z.string().nullable(),
  takenBackAt: IsoDateTime.nullable(),
  /** Only the newest standing change of a setting can be taken back. */
  canTakeBack: z.boolean(),
})
export type SettingChange = z.infer<typeof SettingChange>

export const identityApi = {
  signUp: endpoint({
    method: 'POST',
    path: '/identity/sign-up',
    summary: 'Create a company with its first branch and owner',
    access: 'public',
    limit: { max: 100, minutes: 60 },
    body: SignUpInput,
    response: SignedIn,
  }),
  login: endpoint({
    method: 'POST',
    path: '/identity/login',
    summary: 'Sign in with email and password',
    access: 'public',
    limit: { max: 300, minutes: 10 },
    body: z.object({
      email: z.email(),
      password: z.string().min(1).max(200),
      /** When two-step sign-in is on: the six digits from the phone, or a recovery code. */
      code: z.string().max(40).optional(),
      /** When the same email belongs to several companies. */
      companyId: Id.optional(),
    }),
    response: z.union([
      SignedIn.extend({ next: z.literal('done') }),
      z.object({
        next: z.literal('choose_company'),
        companies: z.array(z.object({ id: Id, name: z.string() })),
      }),
      z.object({ next: z.literal('code') }),
    ]),
  }),
  logout: endpoint({
    method: 'POST',
    path: '/identity/logout',
    summary: 'Sign out',
    access: 'session',
    response: Ok,
  }),
  me: endpoint({
    method: 'GET',
    path: '/identity/me',
    summary: 'Who is signed in',
    access: 'session',
    response: Me,
  }),
  setLanguage: endpoint({
    method: 'PUT',
    path: '/identity/me/language',
    summary: 'Change my language',
    access: 'session',
    body: z.object({ language: Language }),
    response: Ok,
  }),
  startTwoStep: endpoint({
    method: 'POST',
    path: '/identity/me/two-step',
    summary: 'Begin two-step sign-in',
    access: 'session',
    secret: true,
    response: z.object({ secret: z.string(), uri: z.string() }),
  }),
  confirmTwoStep: endpoint({
    method: 'PUT',
    path: '/identity/me/two-step',
    summary: 'Turn on two-step sign-in',
    access: 'session',
    secret: true,
    body: z.object({
      secret: z.string(),
      code: z.string().regex(/^\d{6}$/),
      /** From the phone in use now, when two-step sign-in is already on. */
      currentCode: z
        .string()
        .regex(/^\d{6}$/)
        .optional(),
    }),
    response: Ok.extend({ recoveryCodes: z.array(z.string()) }),
  }),
  recoveryStatus: endpoint({
    method: 'GET',
    path: '/identity/me/recovery-codes',
    summary: 'How many recovery codes I have left',
    access: 'session',
    response: z.object({ left: z.int() }),
  }),
  newRecoveryCodes: endpoint({
    method: 'POST',
    path: '/identity/me/recovery-codes',
    summary: 'Make new recovery codes. The old ones stop working',
    access: 'session',
    secret: true,
    body: z.object({ password: z.string().min(1).max(200) }),
    response: z.object({ codes: z.array(z.string()) }),
  }),
  requestPasswordReset: endpoint({
    method: 'POST',
    path: '/identity/password-reset',
    summary: 'Ask for a link to set a new password',
    access: 'public',
    secret: true,
    limit: { max: 30, minutes: 15 },
    body: z.object({ email: z.email() }),
    /** none: this server cannot send email. Never says whether the address is known. */
    response: Ok.extend({ channel: z.enum(['email', 'none']) }),
  }),
  resetPassword: endpoint({
    method: 'PUT',
    path: '/identity/password-reset',
    summary: 'Set a new password with the link that was sent',
    access: 'public',
    secret: true,
    limit: { max: 30, minutes: 15 },
    body: z.object({ token: z.string().max(100), password: Password }),
    response: Ok,
  }),
  recover: endpoint({
    method: 'POST',
    path: '/identity/recover',
    summary: 'Set a new password with a recovery code, without email',
    access: 'public',
    secret: true,
    limit: { max: 30, minutes: 15 },
    body: z.object({ email: z.email(), recoveryCode: z.string().max(40), password: Password }),
    response: Ok,
  }),

  pairDevice: endpoint({
    method: 'POST',
    path: '/identity/devices/pair',
    summary: 'Connect this screen using a pairing code',
    access: 'public',
    limit: { max: 60, minutes: 10 },
    body: z.object({ code: z.string().regex(/^\d{8}$/) }),
    response: z.object({ deviceToken: z.string(), device: Device }),
  }),
  deviceStaff: endpoint({
    method: 'GET',
    path: '/identity/device/staff',
    summary: 'People who can sign in on this device',
    access: 'device',
    response: z.array(z.object({ id: Id, name: z.string(), nameAr: z.string().nullable() })),
  }),
  pinLogin: endpoint({
    method: 'POST',
    path: '/identity/device/login',
    summary: 'Sign in on a paired device with a PIN',
    access: 'device',
    secret: true,
    body: z.object({ userId: Id, pin: Pin }),
    response: SignedIn,
  }),
  cardLogin: endpoint({
    method: 'POST',
    path: '/identity/device/card',
    summary: 'Sign in on a paired device with a card or wristband',
    access: 'device',
    secret: true,
    body: z.object({ code: CardCode }),
    response: SignedIn,
  }),
  approve: endpoint({
    method: 'POST',
    path: '/identity/approvals',
    summary: 'A manager approves one action with their PIN',
    access: 'session',
    secret: true,
    body: z.object({ pin: Pin, permission: PermissionKey, branchId: Id.nullish() }),
    response: z.object({ approvalToken: z.string(), approverName: z.string() }),
  }),

  askApproval: endpoint({
    method: 'POST',
    path: '/identity/approval-requests',
    summary: 'Ask a manager to approve one action from their own phone',
    access: 'session',
    limit: { max: 30, minutes: 10 },
    body: z.object({
      permission: PermissionKey,
      branchId: Id.nullish(),
      what: z.string().trim().max(120).nullish(),
      /** The request that was refused. The yes is for exactly this, and its figures are what the manager sees. */
      action: z.object({
        method: z.enum(['POST', 'PUT', 'PATCH', 'DELETE']),
        path: z.string().max(300),
        body: z.unknown().optional(),
      }),
    }),
    response: z.object({ id: Id, expiresAt: IsoDateTime }),
  }),
  waitingApprovals: endpoint({
    method: 'GET',
    path: '/identity/approval-requests',
    summary: 'Questions waiting that this person can answer',
    access: 'session',
    response: z.array(ApprovalRequestRow),
  }),
  decideApproval: endpoint({
    method: 'POST',
    path: '/identity/approval-requests/:id/decide',
    summary: 'Approve or refuse what somebody asked',
    access: 'session',
    params: IdParams,
    body: z.object({ approve: z.boolean() }),
    response: Ok,
  }),
  collectApproval: endpoint({
    method: 'POST',
    path: '/identity/approval-requests/:id/collect',
    summary: 'The answer to a question, and the approval when it is yes',
    access: 'session',
    secret: true,
    params: IdParams,
    response: z.object({
      state: z.enum(['waiting', 'approved', 'refused', 'gone']),
      approvalToken: z.string().nullable(),
      approverName: z.string().nullable(),
    }),
  }),

  legalEntities: endpoint({
    method: 'GET',
    path: '/identity/legal-entities',
    summary: 'The companies that sell, and which branch belongs to which',
    access: 'session',
    response: z.object({ entities: z.array(LegalEntity), moves: z.array(BranchEntity) }),
  }),
  saveLegalEntity: endpoint({
    method: 'PUT',
    path: '/identity/legal-entities/:id',
    summary: 'Add or change a company that sells',
    access: 'identity.manage_company',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    body: LegalEntityInput,
    response: z.array(LegalEntity),
  }),
  moveBranch: endpoint({
    method: 'PUT',
    path: '/identity/branches/:id/legal-entity',
    summary: 'Put a branch under another company, from a day on',
    access: 'identity.manage_company',
    wholeCompany: true,
    only: 'cloud',
    params: IdParams,
    body: BranchEntityInput,
    response: Ok,
  }),
  updateCompany: endpoint({
    method: 'PUT',
    path: '/identity/company',
    summary: 'Change company details',
    access: 'identity.manage_company',
    wholeCompany: true,
    body: CompanyInput,
    response: Company,
  }),
  saveSecurity: endpoint({
    method: 'PUT',
    path: '/identity/company/security',
    summary: 'Require two-step sign-in for those who run the company',
    access: 'identity.manage_company',
    wholeCompany: true,
    body: z.object({ twoStepRequired: z.boolean() }),
    response: Ok,
  }),
  createBranch: endpoint({
    method: 'POST',
    path: '/identity/branches',
    summary: 'Add a branch',
    access: 'identity.manage_company',
    wholeCompany: true,
    only: 'cloud',
    body: BranchInput,
    response: Branch,
  }),
  updateBranch: endpoint({
    method: 'PUT',
    path: '/identity/branches/:id',
    summary: 'Change a branch',
    access: 'identity.manage_company',
    wholeCompany: true,
    params: IdParams,
    body: BranchInput,
    response: Branch,
  }),
  saveBrand: endpoint({
    method: 'PUT',
    path: '/identity/brands/:id',
    summary: 'Add or change a brand',
    access: 'identity.manage_company',
    wholeCompany: true,
    params: IdParams,
    body: BrandInput,
    response: Brand,
  }),

  listUsers: endpoint({
    method: 'GET',
    path: '/identity/users',
    summary: 'People who can sign in',
    access: 'identity.manage_users',
    response: z.array(User),
  }),
  createUser: endpoint({
    method: 'POST',
    path: '/identity/users',
    summary: 'Add a person',
    access: 'identity.manage_users',
    body: UserInput,
    response: User,
  }),
  updateUser: endpoint({
    method: 'PUT',
    path: '/identity/users/:id',
    summary: 'Change a person',
    access: 'identity.manage_users',
    params: IdParams,
    body: UserInput,
    response: User,
  }),
  restartScreen: endpoint({
    method: 'POST',
    path: '/identity/devices/:id/restart',
    summary: 'Have a screen load itself afresh',
    access: 'identity.manage_devices',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),
  listCards: endpoint({
    method: 'GET',
    path: '/identity/users/:id/cards',
    summary: 'The cards and wristbands of a person',
    access: 'identity.manage_users',
    params: IdParams,
    response: z.array(SignInCard),
  }),
  addCard: endpoint({
    method: 'POST',
    path: '/identity/users/:id/cards',
    summary: 'Give a person a card or wristband to sign in with',
    access: 'identity.manage_users',
    secret: true,
    params: IdParams,
    body: z.object({ code: CardCode, label: Name }),
    response: SignInCard,
  }),
  removeCard: endpoint({
    method: 'DELETE',
    path: '/identity/cards/:id',
    summary: 'Take a card or wristband away',
    access: 'identity.manage_users',
    params: IdParams,
    response: Ok,
  }),
  resetTwoStep: endpoint({
    method: 'POST',
    path: '/identity/users/:id/reset-two-step',
    summary: 'Take the second step off somebody who lost their phone, and sign them out everywhere',
    access: 'identity.manage_users',
    params: IdParams,
    response: Ok,
  }),
  listRoles: endpoint({
    method: 'GET',
    path: '/identity/roles',
    summary: 'Roles made by this company',
    access: 'identity.manage_users',
    response: z.array(Role),
  }),
  saveRole: endpoint({
    method: 'PUT',
    path: '/identity/roles/:id',
    summary: 'Add or change a role',
    access: 'identity.manage_users',
    params: IdParams,
    body: RoleInput,
    response: Role,
  }),

  listDevices: endpoint({
    method: 'GET',
    path: '/identity/devices',
    summary: 'Tills and screens of this branch',
    access: 'identity.manage_devices',
    scope: 'branch',
    response: z.array(Device),
  }),
  createDevice: endpoint({
    method: 'POST',
    path: '/identity/devices',
    summary: 'Add a till or screen and get its pairing code',
    access: 'identity.manage_devices',
    secret: true,
    scope: 'branch',
    body: z.object({ name: Name, kind: DeviceKind }),
    response: z.object({ device: Device, pairingCode: z.string(), expiresAt: IsoDateTime }),
  }),
  revokeDevice: endpoint({
    method: 'DELETE',
    path: '/identity/devices/:id',
    summary: 'Disconnect a till or screen',
    access: 'identity.manage_devices',
    scope: 'branch',
    params: IdParams,
    response: Ok,
  }),

  settingChanges: endpoint({
    method: 'GET',
    path: '/identity/setting-changes',
    summary: 'Settings changed in the last day that I could have changed',
    access: 'session',
    response: z.array(SettingChange),
  }),
  takeBackSetting: endpoint({
    method: 'POST',
    path: '/identity/setting-changes/:id/take-back',
    summary: 'Put a setting back as it was before that change',
    access: 'session',
    params: IdParams,
    response: Ok,
  }),
  listAudit: endpoint({
    method: 'GET',
    path: '/identity/audit',
    summary: 'Activity log',
    access: 'identity.view_audit',
    query: Page.extend({ action: z.string().optional(), entityId: Id.optional(), branchId: Id.optional() }),
    response: paged(AuditEntry),
  }),
  listNotifications: endpoint({
    method: 'GET',
    path: '/identity/notifications',
    summary: 'My alerts',
    access: 'session',
    query: Page,
    response: paged(Notification).extend({ unread: z.number() }),
  }),
  readNotifications: endpoint({
    method: 'POST',
    path: '/identity/notifications/read',
    summary: 'Mark alerts as read',
    access: 'session',
    body: z.object({ ids: z.array(Id).min(1).max(200) }),
    response: Ok,
  }),
}
