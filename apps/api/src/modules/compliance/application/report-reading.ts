/**
 * Reading a photo or PDF of an inspection report, behind the company's AI account. The file is sent from the queue, what
 * comes back is shown in the form, and a person checks it and saves. Typing the report works without any of this.
 */
import type { ReportRead } from '@mubinflow/contracts'
import { aiJobKind, aiJobState, queueAiJob } from '../../../platform/ai/ask.ts'
import { AiError } from '../../../platform/ai/types.ts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { protectFile } from '../../../platform/files.ts'
import {
  practiceReport,
  REPORT_INSTRUCTIONS,
  REPORT_SCHEMA,
  ReportAnswer,
  readReportAnswer,
} from '../domain/report-reading.ts'

const KIND = 'compliance.read_report'
const READABLE = /^(application\/pdf|image\/(webp|jpeg|png))$/
type Input = { fileId: string }

const mimeOf = (ctx: Ctx, fileId: string) =>
  ctx.tx.selectFrom('platform.file').select('mime').where('id', '=', fileId).executeTakeFirst()

aiJobKind(KIND, {
  prepare: async (ctx, { fileId }: Input) => {
    const file = await mimeOf(ctx, fileId)
    if (!file) throw new AiError('file_type')
    return {
      instructions: REPORT_INSTRUCTIONS,
      text: 'Copy the attached inspection report.',
      files: [{ data: await ctx.services.files.read(fileId), mime: file.mime }],
      schema: REPORT_SCHEMA,
      maxOutputTokens: 12_000,
      practice: practiceReport,
    }
  },
  finish: async (_ctx, _input, answer) => {
    const read = ReportAnswer.safeParse(answer)
    if (!read.success) throw new AiError('no_answer')
    const report = readReportAnswer(read.data)
    if (!report.text && report.remarks.length === 0) throw new AiError('nothing_read')
    return report
  },
})

export async function readReport(ctx: Ctx, fileId: string): Promise<{ id: string }> {
  const file = await mimeOf(ctx, fileId)
  if (!file) throw notFound('File')
  if (!READABLE.test(file.mime)) throw invalid('report_file_type', 'Choose a photo or a PDF of the report')
  // Also refuses somebody else's private file, which must not be sent anywhere.
  await protectFile(ctx, fileId, 'compliance.view')
  const job = await queueAiJob(ctx, KIND, { fileId })
  await ctx.audit('compliance.report_read_asked', { details: {} })
  return job
}

export async function reportReading(ctx: Ctx, id: string) {
  const job = await aiJobState(ctx, id)
  if (!job || job.kind !== KIND) throw notFound('Reading')
  return {
    id,
    status: job.status as 'waiting' | 'working' | 'done' | 'failed',
    problem: job.problem,
    result: job.status === 'done' ? (job.result as ReportRead) : null,
  }
}
