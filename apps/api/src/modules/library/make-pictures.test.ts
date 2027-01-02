import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { loadConfig } from '../../platform/config.ts'
import { setImageFetch } from '../catalog/index.ts'
import { pictureStandIn } from '../catalog/infrastructure/image-stand-in.ts'
import {
  approveLibraryPicture,
  dishesToMake,
  makeLibraryPictures,
  proposals,
  refuseLibraryProposals,
} from './application/make-pictures.ts'
import { libraryImage } from './application/pictures.ts'
import { approvedPictures } from './application/shared.ts'

let dataDir: string
let small: Buffer
let fail = false
const service = pictureStandIn((asked) =>
  fail ? { status: 500 } : { pictures: Array(asked.count).fill(small) },
)

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), 'library-made-'))
  small = await sharp({ create: { width: 30, height: 30, channels: 3, background: '#654' } })
    .png()
    .toBuffer()
  setImageFetch(service.fetcher)
})
afterAll(async () => {
  setImageFetch(null)
  await rm(dataDir, { recursive: true, force: true })
})

const config = () => ({
  ...loadConfig({
    NODE_ENV: 'test',
    MF_DATABASE_URL: 'postgres://unused',
    MF_ADMIN_DATABASE_URL: 'postgres://unused',
    MF_AI_GEMINI_KEY: 'seller-key',
    MF_AI_IMAGE_MODELS: '{"gemini":"banana-test"}',
  }),
  dataDir,
})
const make = (keys: string[]) =>
  makeLibraryPictures(config(), {
    provider: 'gemini',
    style: 'daylight',
    perDish: 2,
    keys,
    now: () => new Date('2026-05-01T08:00:00Z'),
    say: () => {},
  })

it('makes proposals that nothing serves, and serves the one a person approves, with its origin', async () => {
  expect(await make(['hummus', 'falafel'])).toEqual({ made: 4, failed: [] })
  expect(Object.keys(await proposals(dataDir)).sort()).toEqual(['falafel', 'hummus'])
  expect(await libraryImage(dataDir, 'hummus')).toBeNull()
  expect((await dishesToMake(dataDir)).map((d) => d.key)).not.toContain('hummus')
  expect(await readFile(path.join(dataDir, 'library-pictures/proposals/index.html'), 'utf8')).toContain(
    'approve hummus 2',
  )

  await approveLibraryPicture(dataDir, 'hummus', 2, new Date('2026-05-02T08:00:00Z'))
  await refuseLibraryProposals(dataDir, 'falafel')
  expect((await libraryImage(dataDir, 'hummus'))?.mime).toBe('image/jpeg')
  expect(await libraryImage(dataDir, 'falafel')).toBeNull()
  expect(approvedPictures(dataDir).hummus).toMatchObject({
    provider: 'gemini',
    model: 'banana-test',
    style: 'daylight',
    styleVersion: 1,
    approvedAt: '2026-05-02T08:00:00.000Z',
  })
  expect(approvedPictures(dataDir).hummus?.prompt).toContain('Hummus')
  expect(await proposals(dataDir)).toEqual({})
  await expect(approveLibraryPicture(dataDir, 'falafel', 1, new Date())).rejects.toThrow('no proposal')
})

it('goes on past a dish that fails, and never writes the key down', async () => {
  fail = true
  expect(await make(['kunafa'])).toEqual({ made: 0, failed: ['kunafa'] })
  fail = false
  expect(await make(['kunafa'])).toMatchObject({ made: 2 })
  expect(
    await readFile(path.join(dataDir, 'library-pictures/proposals/proposals.json'), 'utf8'),
  ).not.toContain('seller-key')
})
