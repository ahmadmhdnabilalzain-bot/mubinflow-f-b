import { z } from 'zod'

/**
 * A company a venue can bring its own account with, as its driver declares it. Screens build their forms from this, so
 * that adding a company is adding one file on the server.
 */
export const Words = z.object({ en: z.string(), ar: z.string() })
export type Words = z.infer<typeof Words>

export const ConnectorField = z.object({
  key: z.string(),
  label: Words,
  hint: Words.optional(),
  secret: z.boolean(),
  /** Nothing works without it. */
  required: z.boolean(),
  options: z.array(z.object({ value: z.string(), label: Words })).optional(),
})
export type ConnectorField = z.infer<typeof ConnectorField>

export const ConnectorInfo = z.object({
  id: z.string(),
  name: Words,
  fields: z.array(ConnectorField),
  abilities: z.array(z.string()),
  /** False: nobody has tried it with a real account yet, and the owner is told so. */
  confirmed: z.boolean(),
  /** Something to know before choosing it. */
  note: Words.optional(),
  /** The company gives its interface only to its partners, or publishes none: there is nothing to fill in. */
  partnerOnly: z.boolean().optional(),
})
export type ConnectorInfo = z.infer<typeof ConnectorInfo>

/** What was typed in, by field key. A secret left empty keeps the saved one. */
export const ConnectorValues = z.record(z.string().max(40), z.string().trim().max(5000))
export type ConnectorValues = z.infer<typeof ConnectorValues>
