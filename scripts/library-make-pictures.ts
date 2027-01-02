/**
 * The seller fills the shared dish library with pictures made by an image model, once, for every venue.
 *
 *   node scripts/library-make-pictures.ts make                      says how many dishes and what it would cost
 *   node scripts/library-make-pictures.ts make --yes                makes the proposals
 *   node scripts/library-make-pictures.ts make --yes hummus kunafa  for these dishes only
 *        --provider gemini|fal   --style daylight|evening|overhead   --per 2   --max 20 (dishes in one run)
 *   node scripts/library-make-pictures.ts approve hummus 2          the second proposal becomes the library's picture
 *   node scripts/library-make-pictures.ts refuse hummus
 *
 * Needs MF_AI_FAL_KEY or MF_AI_GEMINI_KEY, MF_AI_IMAGE_MODELS and MF_AI_PRICES in the environment or .env.
 * Everything is written under <MF_DATA_DIR>/library-pictures; look at proposals/index.html before approving.
 */
import { parseArgs } from 'node:util'
import {
  approveLibraryPicture,
  dishesToMake,
  makeLibraryPictures,
  refuseLibraryProposals,
} from '../apps/api/src/modules/library/application/make-pictures.ts'
import { loadConfig } from '../apps/api/src/platform/config.ts'
import { loadEnv } from './load-env.ts'

loadEnv()
const config = loadConfig()
const say = (line: string) => process.stdout.write(`${line}\n`)
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    provider: { type: 'string', default: 'gemini' },
    style: { type: 'string', default: 'daylight' },
    per: { type: 'string', default: '2' },
    max: { type: 'string', default: '20' },
    yes: { type: 'boolean', default: false },
  },
})
const [command, ...rest] = positionals

if (command === 'approve' && rest.length === 2) {
  await approveLibraryPicture(config.dataDir, rest[0] as string, Number(rest[1]), new Date())
  say(`${rest[0]}: approved`)
} else if (command === 'refuse' && rest.length === 1) {
  await refuseLibraryProposals(config.dataDir, rest[0] as string)
  say(`${rest[0]}: thrown away`)
} else if (command === 'make') {
  const provider = values.provider === 'fal' ? 'fal' : 'gemini'
  const style = values.style === 'evening' || values.style === 'overhead' ? values.style : 'daylight'
  const perDish = Math.min(4, Math.max(1, Number(values.per) || 2))
  const dishes = (await dishesToMake(config.dataDir, rest)).slice(0, Number(values.max) || 20)
  const model = config.ai.imageModels[provider] ?? (provider === 'fal' ? config.ai.models.fal : undefined)
  const price = model ? config.ai.prices[model]?.image : undefined
  const cost =
    price === undefined ? 'an unknown cost' : `about US$${(price * perDish * dishes.length).toFixed(2)}`
  say(`${dishes.length} dishes, ${perDish} proposals each, ${provider} ${model ?? '(no model set)'}: ${cost}`)
  if (!values.yes) say('Nothing was made. Add --yes to make them.')
  else {
    const done = await makeLibraryPictures(config, {
      provider,
      style,
      perDish,
      keys: dishes.map((d) => d.key),
      now: () => new Date(),
      say,
    })
    say(`${done.made} pictures made, ${done.failed.length} dishes failed`)
    say(`Look at ${config.dataDir}/library-pictures/proposals/index.html`)
  }
} else {
  say('Use: make, approve <dish> <number>, or refuse <dish>. The top of this file says more.')
  process.exitCode = 1
}
