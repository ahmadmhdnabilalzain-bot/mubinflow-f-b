import type { GuestPicture } from '@mubinflow/contracts'
import { fileUrl } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'

/** Photos of the place and the table, each said in words, and said to be an illustration when it is one. */
export function PictureStrip({ pictures }: { pictures: GuestPicture[] }) {
  const t = useT('reservations')
  const { lang } = useI18n()
  if (pictures.length === 0) return null
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a row that scrolls must be reachable by keyboard
    <ul tabIndex={0} className="flex snap-x gap-2 overflow-x-auto" aria-label={t('plan.pictures')}>
      {pictures.map((p) => (
        <li key={p.id} className="w-56 shrink-0 snap-start">
          <figure className="grid gap-1">
            <img
              src={fileUrl(p.fileId, 640)}
              alt={lang === 'ar' ? p.altAr : p.altEn}
              loading="lazy"
              className="h-36 w-full rounded-card border border-line object-cover"
            />
            <figcaption className="text-xs text-ink-soft">
              {[p.source === 'made' && t('plan.illustration'), p.view && t('plan.view_from_table')]
                .filter(Boolean)
                .join(' · ')}
              {p.source !== 'made' && !p.view && <bdi>{lang === 'ar' ? p.altAr : p.altEn}</bdi>}
            </figcaption>
          </figure>
        </li>
      ))}
    </ul>
  )
}
