import type { Allergen, Diet, OptionGroup } from '@mubinflow/contracts'
import { formatAed } from '@mubinflow/core'
import { useState } from 'react'
import { fileUrl } from '@/shared/api'
import { type Lang, useI18n, useT } from '@/shared/i18n'
import ar from '@/shared/i18n/locales/catalog/ar.json'
import en from '@/shared/i18n/locales/catalog/en.json'
import { cx } from '@/shared/lib/cx'

const TEXTS: Record<Lang, Record<string, string>> = { en, ar }

export interface PreviewItem {
  name: string
  nameAr?: string | null | undefined
  description?: string | null | undefined
  descriptionAr?: string | null | undefined
  priceFils: number | null
  soldBy: string
  imageFileId: string | null
  allergens: Allergen[]
  diets: Diet[]
  containsAlcohol: boolean
  containsPork: boolean
  calories: number | null
  groups: OptionGroup[]
}

/** How a guest sees the dish on a phone, in either language, whatever language the owner works in. */
export function PhonePreview({ item }: { item: PreviewItem }) {
  const t = useT('catalog')
  const { lang: own } = useI18n()
  const [lang, setLang] = useState<Lang>(own)
  const say = (key: string) => TEXTS[lang][key] ?? key
  const pick = (a: string | null | undefined, b: string | null | undefined) =>
    (lang === 'ar' ? b || a : a) || ''
  const price = (fils: number) => (lang === 'ar' ? `${formatAed(fils)} درهم` : `AED ${formatAed(fils)}`)
  return (
    <section aria-label={t('preview.title')} className="grid justify-items-center gap-3">
      <div className="flex gap-2">
        {(['en', 'ar'] as const).map((l) => (
          <button
            key={l}
            type="button"
            aria-pressed={lang === l}
            onClick={() => setLang(l)}
            className={cx(
              'min-h-10 rounded-full border px-4 text-sm font-medium',
              lang === l ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface',
            )}
          >
            {l === 'en' ? 'English' : 'العربية'}
          </button>
        ))}
      </div>
      <div
        data-testid="phone-preview"
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
        lang={lang}
        className="w-full max-w-72 overflow-hidden rounded-[2rem] border-8 border-nav bg-surface text-start"
      >
        <div className="aspect-[4/3] bg-sunken">
          {item.imageFileId && (
            <img
              src={fileUrl(item.imageFileId, 320)}
              srcSet={`${fileUrl(item.imageFileId, 320)} 320w, ${fileUrl(item.imageFileId, 640)} 640w`}
              sizes="18rem"
              alt=""
              className="size-full object-cover"
            />
          )}
        </div>
        <div className="grid gap-2 p-4">
          <div className="flex items-start justify-between gap-3">
            <p className="text-lg font-semibold">{pick(item.name, item.nameAr) || say('preview.noName')}</p>
            {item.soldBy !== 'open' && item.priceFils !== null && (
              <p className="shrink-0 font-semibold num">
                {price(item.priceFils)}
                {item.soldBy === 'weight' && <span className="text-sm"> / {say('preview.kg')}</span>}
              </p>
            )}
          </div>
          <p className="text-sm text-ink-soft">{pick(item.description, item.descriptionAr)}</p>
          {(item.containsPork || item.containsAlcohol) && (
            <p className="text-sm font-bold">
              {[item.containsPork && say('mark.pork'), item.containsAlcohol && say('mark.alcohol')]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          {item.diets.length > 0 && (
            <p className="text-sm">{item.diets.map((d) => say(`diet.${d}`)).join(' · ')}</p>
          )}
          {item.allergens.length > 0 && (
            <p className="text-sm">
              {say('preview.contains')}{' '}
              <strong>
                {item.allergens.map((a) => say(`allergen.${a}`)).join(lang === 'ar' ? '، ' : ', ')}
              </strong>
            </p>
          )}
          {item.calories !== null && (
            <p className="text-sm text-ink-soft">
              {item.calories} {say('preview.kcal')}
            </p>
          )}
          {item.groups.map((g) => (
            <div key={g.id} className="border-t border-line pt-2">
              <p className="text-sm font-semibold">{pick(g.name, g.nameAr)}</p>
              <ul className="text-sm">
                {g.options.map((o) => (
                  <li key={o.id} className="flex justify-between gap-3 py-0.5">
                    <span>{pick(o.name, o.nameAr)}</span>
                    {o.priceFils > 0 && <span className="num text-ink-soft">+ {price(o.priceFils)}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
