/** Help for staff: the venue's own procedures, guided checks, and questions answered from the procedures. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, Ok } from '../shared/fields.ts'
import { NoteLanguage } from './notes.ts'

export const Procedure = z.object({ id: Id, title: z.string(), body: z.string() })
export type Procedure = z.infer<typeof Procedure>

export const ProcedureInput = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(4_000),
  archived: z.boolean().default(false),
})

export const PrinterCheck = z.object({
  printers: z.array(z.object({ id: Id, name: z.string() })),
  /** The computer in the venue that the printers hang on. */
  venueComputer: z.enum(['online', 'offline', 'none']),
})
export type PrinterCheck = z.infer<typeof PrinterCheck>

export const HelpAnswer = z.object({
  status: z.enum(['waiting', 'working', 'done', 'failed']),
  problem: z.string().nullable(),
  /** Empty when the procedures do not answer the question. */
  answer: z.string().nullable(),
  sources: z.array(z.string()),
})
export type HelpAnswer = z.infer<typeof HelpAnswer>

export const helpApi = {
  procedures: endpoint({
    method: 'GET',
    path: '/people/procedures',
    summary: 'The venue’s procedures',
    access: 'people.manage_tasks',
    response: z.array(Procedure),
  }),
  saveProcedure: endpoint({
    method: 'PUT',
    path: '/people/procedures/:id',
    summary: 'Write or change a procedure',
    access: 'people.manage_tasks',
    wholeCompany: true,
    params: IdParams,
    body: ProcedureInput,
    response: Ok,
  }),
  findHelp: endpoint({
    method: 'GET',
    path: '/people/me/help',
    summary: 'The procedures a question is about',
    access: 'people.self',
    query: z.object({ q: z.string().max(300) }),
    response: z.object({ found: z.array(Procedure), canAsk: z.boolean() }),
  }),
  printerCheck: endpoint({
    method: 'GET',
    path: '/people/me/help/printers',
    summary: 'What the system knows of this branch’s printers',
    access: 'people.self',
    scope: 'branch',
    response: PrinterCheck,
  }),
  askHelp: endpoint({
    method: 'POST',
    path: '/people/me/help/ask',
    summary: 'Ask a question, answered from the procedures',
    access: 'people.self',
    scope: 'branch',
    body: z.object({ question: z.string().trim().min(3).max(300), lang: NoteLanguage }),
    response: z.object({ id: Id }),
  }),
  helpAnswer: endpoint({
    method: 'GET',
    path: '/people/me/help/ask/:id',
    summary: 'The answer to my question',
    access: 'people.self',
    params: IdParams,
    response: HelpAnswer,
  }),
}
