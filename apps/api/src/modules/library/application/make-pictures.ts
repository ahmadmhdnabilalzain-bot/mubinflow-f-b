/**
 * The seller fills the shared dish library with made pictures once, for every venue: proposals first, a person looks
 * and approves, and only approved ones are served. They lie in storage with where each came from, never in git.
 * scripts/library-make-pictures.ts is the way in.
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { DISHES, pictureOf } from '@mubinflow/dish-library'
import { z } from 'zod'
import { sellerImageGrant } from '../../../platform/ai/account.ts'
import type { Config } from '../../../platform/config.ts'
import {
  type HouseStyle,
  makePictures,
  type PictureProvider,
  picturePrompt,
  STYLE_VERSION,
} from '../../catalog/index.ts'
import { approvedPictures, MadeEntry, madeDir, manifestPath } from './shared.ts'

const Proposal = MadeEntry.omit({ file: true, approvedAt: true }).extend({ files: z.array(z.string()) })
const Proposals = z.record(z.string(), Proposal)

const proposalsDir = (dataDir: string) => path.join(madeDir(dataDir), 'proposals')
const proposalsFile = (dataDir: string) => path.join(proposalsDir(dataDir), 'proposals.json')

export async function proposals(dataDir: string): Promise<z.infer<typeof Proposals>> {
  const text = await readFile(proposalsFile(dataDir), 'utf8').catch(() => '{}')
  return Proposals.parse(JSON.parse(text))
}

const keep = async (file: string, value: unknown) => {
  await writeFile(`${file}.part`, `${JSON.stringify(value, null, 2)}\n`)
  await rename(`${file}.part`, file)
}

/** A page to look at the proposals on, each with the words that approve it. */
async function sheet(dataDir: string) {
  const rows = Object.entries(await proposals(dataDir)).map(
    ([key, p]) =>
      `<h2>${key}</h2><p>${p.files
        .map(
          (file, i) =>
            `<figure style="display:inline-block"><img src="${file}" width="320"><figcaption>approve ${key} ${i + 1}</figcaption></figure>`,
        )
        .join('')}</p>`,
  )
  await writeFile(
    path.join(proposalsDir(dataDir), 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Proposals</title>${rows.join('\n')}`,
  )
}

/** Dishes with no photo, no approved picture and nothing waiting; or the ones named. */
export async function dishesToMake(dataDir: string, named: string[] = []) {
  const approved = approvedPictures(dataDir)
  const waiting = await proposals(dataDir)
  return DISHES.filter((d) =>
    named.length > 0 ? named.includes(d.key) : !pictureOf(d) && !approved[d.key] && !waiting[d.key],
  )
}

export async function makeLibraryPictures(
  config: Pick<Config, 'ai' | 'dataDir'>,
  options: {
    provider: PictureProvider
    style: HouseStyle
    perDish: number
    keys: string[]
    now: () => Date
    say: (line: string) => void
  },
): Promise<{ made: number; failed: string[] }> {
  const grant = sellerImageGrant(config.ai, options.provider)
  if (!grant) throw new Error(`Set the seller's key and picture model for ${options.provider} first`)
  await mkdir(proposalsDir(config.dataDir), { recursive: true })
  const waiting = await proposals(config.dataDir)
  const failed: string[] = []
  let made = 0
  for (const dish of await dishesToMake(config.dataDir, options.keys)) {
    const prompt = picturePrompt(options.style, dish)
    try {
      const pictures = await makePictures(
        config.ai,
        options.provider,
        { prompt, count: options.perDish },
        grant,
      )
      const files = pictures.map((_, i) => `${dish.key}-${i + 1}.jpg`)
      for (const [i, data] of pictures.entries()) {
        await writeFile(path.join(proposalsDir(config.dataDir), files[i] as string), data)
      }
      waiting[dish.key] = {
        files,
        provider: options.provider,
        model: grant.model,
        style: options.style,
        styleVersion: STYLE_VERSION,
        prompt,
        madeAt: options.now().toISOString(),
      }
      // After every dish, so that a run that stops keeps what it paid for.
      await keep(proposalsFile(config.dataDir), waiting)
      made += pictures.length
      options.say(`${dish.key}: ${pictures.length} proposals`)
    } catch (error) {
      failed.push(dish.key)
      options.say(`${dish.key}: ${(error as Error).message}`)
    }
  }
  await sheet(config.dataDir)
  return { made, failed }
}

async function dropProposals(dataDir: string, key: string) {
  const waiting = await proposals(dataDir)
  for (const file of waiting[key]?.files ?? []) {
    await rm(path.join(proposalsDir(dataDir), path.basename(file)), { force: true })
  }
  delete waiting[key]
  await keep(proposalsFile(dataDir), waiting)
  await sheet(dataDir)
}

export async function approveLibraryPicture(dataDir: string, key: string, n: number, now: Date) {
  const proposal = (await proposals(dataDir))[key]
  const file = proposal?.files[n - 1]
  if (!proposal || !file) throw new Error(`There is no proposal ${n} for ${key}`)
  const { files: _, ...origin } = proposal
  await rename(
    path.join(proposalsDir(dataDir), path.basename(file)),
    path.join(madeDir(dataDir), `${key}.jpg`),
  )
  await keep(manifestPath(dataDir), {
    ...approvedPictures(dataDir),
    [key]: { ...origin, file: `${key}.jpg`, approvedAt: now.toISOString() },
  })
  await dropProposals(dataDir, key)
}

export const refuseLibraryProposals = dropProposals
