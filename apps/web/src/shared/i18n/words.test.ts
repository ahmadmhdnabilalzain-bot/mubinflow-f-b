import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * How the Arabic reads across the whole product. The words come from the Arabic table in GLOSSARY.md, so that the
 * list a translator reads and the list that is checked are one.
 */
const root = path.resolve(import.meta.dirname, '../../../../..')
const locales = 'apps/web/src/shared/i18n/locales'

const all = globSync(`${locales}/*/ar.json`, { cwd: root }).flatMap((file) => {
  const module = path.basename(path.dirname(file))
  const ar: Record<string, string> = JSON.parse(readFileSync(path.join(root, file), 'utf8'))
  const en: Record<string, string> = JSON.parse(
    readFileSync(path.join(root, file.replace(/ar\.json$/, 'en.json')), 'utf8'),
  )
  return Object.entries(ar).map(([key, text]) => ({
    at: `${module}:${key}`,
    text,
    // A form that only Arabic has takes the English of the general one.
    english: en[key] ?? en[key.replace(/_(zero|one|two|few|many)$/, '_other')] ?? '',
  }))
})

/** Vowel marks. The shadda is one of them. */
const marks = /[ً-ْٰ]/g
const plain = (text: string) => text.replace(marks, '')

const glossary = readFileSync(path.join(root, 'GLOSSARY.md'), 'utf8')
const table = glossary.split('\n## Arabic\n')[1]?.split('\n## ')[0] ?? ''
const rows = table
  .split('\n')
  .filter((line) => line.startsWith('|'))
  .slice(2)
  .map((line) => {
    const [english = '', write = '', not = '', unless = ''] = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim())
    return {
      english,
      write,
      not: not
        .split('،')
        .map((w) => w.trim())
        .filter(Boolean),
      unless: unless
        .split(',')
        .map((w) => w.trim())
        .filter(Boolean),
    }
  })

/** A word with what Arabic joins to it: "and", "with the", plural and possessive endings. */
const joined = (word: string) =>
  new RegExp(`(?<![ء-ي])[وف]?[بلك]?(ال|لل)?${word}(ة|ات|ين|ون|ان|تان|ه|ها|هم|ك|كم|ي|نا|ا|اً)?(?![ء-ي])`)

describe('the Arabic words', () => {
  it('are listed in the glossary', () => expect(rows.length).toBeGreaterThan(20))

  it.each(rows.filter((row) => row.not.length > 0))('say $write for $english', ({ not, unless }) => {
    const modules = unless.filter((word) => word.endsWith(':'))
    const words = unless.filter((word) => !word.endsWith(':'))
    const excused = words.length > 0 ? new RegExp(`\\b(${words.join('|')})`, 'i') : null
    const found = all
      .filter(({ at }) => !modules.some((module) => at.startsWith(module)))
      .filter(
        ({ text, english }) => not.some((word) => joined(word).test(plain(text))) && !excused?.test(english),
      )
      .map(({ at, text }) => `${at}: ${text}`)
    expect(found).toEqual([])
  })

  it('carry their shadda', () => {
    const doubled = rows.flatMap((row) => row.write.split(' ')).filter((word) => word.includes('ّ'))
    const found = doubled.flatMap((word) => {
      const bare = plain(word).replace(/^ال/, '')
      const right = word.replace(/^ال/, '')
      return all
        .filter(({ text }) => {
          // Other vowel marks may stay or go. Only the shadda is looked at.
          const kept = text.replace(/[ً-ِْٰ]/g, '')
          return kept.split(/[^ء-يّ]+/).some((token) => plain(token).includes(bare) && !token.includes(right))
        })
        .map(({ at, text }) => `${at}: ${text}`)
    })
    expect(found).toEqual([])
  })
})

/** Brands, which keep their own spelling, each with why it stands on an Arabic screen. */
const brands: Record<string, string> = {
  MubinFlow: 'this product',
  Excel: 'the program a person opens the file in',
  WhatsApp: 'the messaging service',
  'WhatsApp Manager': 'the page of Meta’s own site, named as it is found there',
  Meta: 'the company behind WhatsApp',
  Developers: 'part of the name “Meta for Developers”',
  Windows: 'the operating system',
  Linux: 'the operating system',
  Docker: 'the program the server runs in',
  Chrome: 'the browser',
  Apple: 'the company',
  Google: 'the company',
  Wallet: 'part of the product names “Apple Wallet” and “Google Wallet”, as the phone shows them',
  Gemini: 'Google’s model',
  Nano: 'part of Google’s name “Nano Banana”',
  Banana: 'part of Google’s name “Nano Banana”',
  fal: 'the picture service “fal.ai”',
  Fal: 'the same, as the model settings name it',
  ai: 'the picture service “fal.ai”',
  OpenAI: 'the model provider',
  Anthropic: 'the model provider',
  Claude: 'Anthropic’s model',
  PAX: 'a maker of card machines',
  Nomod: 'a payment company',
  Worldline: 'a payment company',
  Yeastar: 'a maker of phone systems',
  Genius: 'part of the payment service “N-Genius”',
  'N-Genius': 'the payment service',
  Xero: 'accounting software',
  QuickBooks: 'accounting software',
  Zoho: 'accounting software',
  Books: 'part of the name “Zoho Books”',
  Tally: 'accounting software',
  Odoo: 'accounting software',
  BitLocker: 'the Windows disk encryption, named as it is found in settings',
}

/** File kinds, short technical names, units and keys that are typed exactly so. */
const asTyped = (
  'PDF CSV TXT USB PIN QR POS TRN Ethernet ESC HMAC sha kcal UPS COM CX CRM AC API POST ' + 'kg ml pc dozen'
).split(' ')

const asWritten = new Set([...Object.keys(brands).flatMap((name) => name.split(' ')), ...asTyped])

/** Texts that show an English word on purpose, and why. */
const onPurpose: Record<string, string> = {
  'common:wallet.apple': 'the words Apple requires on its button',
  'common:wallet.google': 'the words Google requires on its button',
  'common:language': 'the button that switches to English',
  'guest:language': 'the button that switches to English',
  'catalog:groups.removes_tag_hint': 'the word is typed in English',
  'catalog:import.problem.yes_or_no': 'what a spreadsheet cell may say',
  'inbox:account.url_hint': 'names of the fields a technician sends',
  'equipment:power.restart': 'the name of the setting in the computer',
  'floor:plan_help': 'the name of the key',
  'tax:einvoice.tin': 'the official short name of the number',
  'ordering:guests.review_happy_hint': 'a company named as itself',
  'ordering:web.intro': 'an example web address',
  'ordering:web.cname': 'the kind of DNS record',
  'segments:hotel.no_packages': 'the hotel package code',
  'people:validation.iban': 'the letters an IBAN starts with',
  'people:news.lang.en': 'a language named as itself',
  'people:news.lang.tl': 'a language named as itself',
  'people:rota.holding': 'the names of the keys',
  'inbox:account.sms_intro': 'the sender prefix, written exactly so',
  'guests:form.other_avoid_hint': 'the field takes an English word',
  'integrations:assistant.intro': 'the name of the standard an assistant must speak',
  'integrations:assistant.step_address': 'what the assistant’s own screen calls the field',
}

describe('the Arabic screens', () => {
  it('write numbers with 0-9, as the figures on the same screen are written', () => {
    expect(all.filter(({ text }) => /[٠-٩]/.test(text)).map(({ at, text }) => `${at}: ${text}`)).toEqual([])
  })

  it('leave no English word behind', () => {
    const found = all.flatMap(({ at, text, english }) => {
      // Papers printed in both languages, and examples of what to type into an English field.
      if (/[ء-ي]/.test(english) || /(_en\b|_en\.|example$)/.test(at) || at in onPurpose) return []
      // Addresses, file names and code are shown as they are.
      const words = text
        .replace(/\{\w+\}/g, ' ')
        .replace(
          /https?:\/\/\S*|\S+\.com\S*|\S*[\\/_@]\S*|\S+\.(jpg|png|csv|xlsx)\S*|x-mf-\S+|--[a-z-]+|caller-\w+/g,
          ' ',
        )
        .match(/[A-Za-z][A-Za-z-]*[A-Za-z]/g)
      const odd = (words ?? []).filter((word) => !asWritten.has(word))
      return odd.length > 0 ? [`${at}: ${odd.join(' ')} — ${text}`] : []
    })
    expect(found).toEqual([])
  })

  it('give every counted word its Arabic forms', () => {
    const forms = new Map<string, { has: Set<string>; counted: boolean }>()
    for (const { at, text, english } of all) {
      // The end of an error code, such as "too_many", is not a form.
      if (at.includes(':errors.')) continue
      const [, base = at, form = ''] = at.match(/^(.*)_(zero|one|two|few|many|other)$/) ?? []
      const seen = forms.get(base) ?? { has: new Set<string>(), counted: false }
      seen.has.add(form)
      seen.counted ||= `${text} ${english}`.includes('{count}')
      forms.set(base, seen)
    }
    // "one", "two", 3 to 10, 11 to 99 and the rest each read differently. A single key that only ends like a form,
    // such as "paid from cash_other", counts nothing.
    const short = [...forms]
      .filter(
        ([, { has, counted }]) => (has.size > 1 || counted) && !(has.has('') && (has.size === 1 || !counted)),
      )
      .filter(([, { has }]) => !['one', 'two', 'few', 'many', 'other'].every((form) => has.has(form)))
      .map(([base]) => base)
    // A number straight before a word is counted by it, and needs the forms.
    const counted = all
      .filter(
        ({ at, text }) => /\{count\} (?!من )[ء-ي]/.test(text) && !/_(zero|one|two|few|many|other)$/.test(at),
      )
      .map(({ at, text }) => `${at}: ${text}`)
    expect([...short, ...counted]).toEqual([])
  })
})
