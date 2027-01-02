import { type AnnouncementText, type MyAnnouncement, peopleApi } from '@mubinflow/contracts'
import { Check, Megaphone } from 'lucide-react'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Badge, Button, Card, QueryView, useErrorText, useToast } from '@/shared/ui'

const RIGHT_TO_LEFT = new Set(['ar', 'ur'])

/** The version in the screen's language, else English, else whatever there is. */
export function textFor(texts: readonly AnnouncementText[], lang: string): AnnouncementText {
  return (
    texts.find((t) => t.lang === lang) ?? texts.find((t) => t.lang === 'en') ?? (texts[0] as AnnouncementText)
  )
}

/** One message in the reader's language, with the other languages a touch away. */
export function AnnouncementBody({ texts }: { texts: readonly AnnouncementText[] }) {
  const t = useT('people')
  const { lang } = useI18n()
  const [chosen, setChosen] = useState<string | null>(null)
  const text = (chosen && texts.find((x) => x.lang === chosen)) || textFor(texts, lang)
  return (
    <div className="grid gap-2">
      <div lang={text.lang} dir={RIGHT_TO_LEFT.has(text.lang) ? 'rtl' : 'ltr'} className="text-start">
        <h3 className="font-semibold">{text.title}</h3>
        <p className="mt-1 whitespace-pre-wrap">{text.body}</p>
      </div>
      {texts.length > 1 && (
        <fieldset className="flex flex-wrap gap-2 border-0 p-0">
          <legend className="sr-only">{t('news.language')}</legend>
          {texts.map((x) => (
            <button
              key={x.lang}
              type="button"
              aria-pressed={x.lang === text.lang}
              onClick={() => setChosen(x.lang)}
              className={cx(
                'min-h-11 rounded-full border px-4 text-sm',
                x.lang === text.lang ? 'border-brand bg-brand-soft font-medium' : 'border-line',
              )}
            >
              <span lang={x.lang}>{t(`news.lang.${x.lang}`)}</span>
            </button>
          ))}
        </fieldset>
      )}
    </div>
  )
}

/** Messages from the manager: unread first, each confirmed with one touch. */
export function MyAnnouncements({ unreadOnly = false }: { unreadOnly?: boolean }) {
  const mine = useApi(peopleApi.myAnnouncements, { live: ['people.announcements'] })
  return (
    <QueryView query={mine}>
      {(items) => {
        const shown = unreadOnly ? items.filter((a) => !a.readAt) : items
        const ordered = [...shown].sort((a, b) => Number(!!a.readAt) - Number(!!b.readAt)).slice(0, 5)
        return ordered.length === 0 ? null : <List items={ordered} />
      }}
    </QueryView>
  )
}

function List({ items }: { items: MyAnnouncement[] }) {
  const t = useT('people')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('people')
  const read = useAction(peopleApi.readAnnouncement, { refreshes: [peopleApi.myAnnouncements] })
  return (
    <section aria-label={t('news.title')} className="grid gap-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Megaphone className="size-5" aria-hidden />
        {t('news.title')}
      </h2>
      {items.map((a) => (
        <Card key={a.id}>
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink-soft">
              <span>
                {a.by} · {format.date(a.at)}
              </span>
              {a.readAt ? (
                <span>{t('news.readOn', { date: format.date(a.readAt) })}</span>
              ) : (
                <Badge tone="warn">{t('news.new')}</Badge>
              )}
            </div>
            <AnnouncementBody texts={a.texts} />
            {!a.readAt && (
              <Button
                size="lg"
                icon={<Check className="size-5" aria-hidden />}
                busy={read.isPending}
                onClick={() =>
                  read.mutate({ params: { id: a.id } }, { onError: (e) => toast('error', errorText(e)) })
                }
              >
                {t('news.gotIt')}
              </Button>
            )}
          </div>
        </Card>
      ))}
    </section>
  )
}
