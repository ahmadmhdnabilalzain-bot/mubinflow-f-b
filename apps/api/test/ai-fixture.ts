import { type AiSettings, aiApi } from '@mubinflow/contracts'
import type { Client } from './harness.ts'

/** What a seller would set on the server, with stand-in keys. Nothing is ever sent to a provider in tests. */
export const AI_ENV = {
  MF_AI_ANTHROPIC_KEY: 'stand-in-anthropic',
  MF_AI_GEMINI_KEY: 'stand-in-gemini',
  MF_AI_OPENAI_KEY: 'stand-in-openai',
  MF_AI_FAL_KEY: 'stand-in-fal',
  MF_AI_IMAGE_MODELS: JSON.stringify({ fal: 'fal-test' }),
  MF_AI_MODELS: JSON.stringify({ anthropic: 'claude-opus-5-6', gemini: 'gemini-test', openai: 'gpt-test' }),
  MF_AI_PRICES: JSON.stringify({
    'claude-opus-5-6': { input: 4, output: 20 },
    'gemini-test': { input: 1, output: 5 },
    'gpt-test': { input: 1, output: 5 },
    'fal-test': { input: 0, output: 0, image: 0.04 },
  }),
}

export const switchOn = (owner: Client, over: Partial<AiSettings> = {}) =>
  owner.call(aiApi.save, {
    body: { provider: 'anthropic', keySource: 'seller', models: {}, monthlyLimitFils: 5_000, ...over },
  })
