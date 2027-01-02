/**
 * A proposed description of a dish, made by the company's language model from the dish's own recipe and nothing else.
 * It is only a proposal: it reaches the menu when a person puts it into the item and saves.
 */
import type { DishDescription, WritingStyle } from '@mubinflow/contracts'
import { z } from 'zod'
import { aiJobKind, aiJobState, queueAiJob } from '../../../platform/ai/ask.ts'
import { AiError } from '../../../platform/ai/types.ts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { getItem } from '../../catalog/index.ts'
import { getBranch } from '../../identity/index.ts'
import { recipeAsOrdered } from '../../stock/index.ts'
import { DESCRIBE_SCHEMA, describeInstructions, usualStyle } from '../domain/writing-styles.ts'

const KIND = 'menu.describe'
interface Wanted {
  style: WritingStyle
  name: string
  nameAr: string | null
  ingredients: { name: string; nameAr: string | null }[]
}

const Answer = z.object({ en: z.string().trim().min(3).max(300), ar: z.string().trim().min(3).max(300) })
/** A description has no address, markup or price in it. */
const ODD = /https?:|www\.|[<>{}]|AED|د\.إ/i

aiJobKind(KIND, {
  prepare: async (_ctx, wanted: Wanted) => ({
    instructions: describeInstructions(wanted.style),
    text: JSON.stringify({ dish: wanted.name, dishArabic: wanted.nameAr, ingredients: wanted.ingredients }),
    schema: DESCRIBE_SCHEMA,
    maxOutputTokens: 500,
    practice: () => ({
      en: wanted.ingredients.map((i) => i.name).join(', '),
      ar: wanted.ingredients.map((i) => i.nameAr ?? i.name).join('، '),
    }),
  }),
  finish: async (_ctx, _wanted, answer) => {
    const read = Answer.safeParse(answer)
    if (!read.success || ODD.test(read.data.en) || ODD.test(read.data.ar)) throw new AiError('no_answer')
    return read.data
  },
})

export async function askDescription(ctx: Ctx, itemId: string, style: WritingStyle | undefined) {
  const item = await getItem(ctx, itemId)
  const recipe = await recipeAsOrdered(ctx, { menuItemId: itemId, qty: 1_000, options: [] })
  if (recipe.ingredients.length === 0) {
    throw invalid('no_recipe', 'Write the recipe first: the description is made from it alone')
  }
  const wanted: Wanted = {
    style: style ?? usualStyle((await getBranch(ctx)).venueTypes[0]),
    name: item.name,
    nameAr: item.nameAr,
    ingredients: recipe.ingredients.map((i) => ({ name: i.name, nameAr: i.nameAr })),
  }
  const job = await queueAiJob(ctx, KIND, wanted)
  await ctx.audit('library.description_asked', {
    entity: 'item',
    entityId: itemId,
    details: { name: item.name },
  })
  return job
}

export async function description(ctx: Ctx, id: string): Promise<DishDescription> {
  const job = await aiJobState(ctx, id)
  if (!job || job.kind !== KIND) throw notFound('Description')
  const result = job.result as { en: string; ar: string } | null
  return {
    status: job.status as DishDescription['status'],
    problem: job.problem,
    style: (job.input as Wanted).style,
    description: result?.en ?? null,
    descriptionAr: result?.ar ?? null,
  }
}
