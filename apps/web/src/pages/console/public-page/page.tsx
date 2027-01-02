import {
  PAGE_PARTS,
  PageContent,
  type PagePart,
  type PageSettings,
  type PageSettingsView,
  type PageSource,
  publicPageApi,
} from '@mubinflow/contracts'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import {
  Button,
  Card,
  IconButton,
  ImageUpload,
  PageHeader,
  QueryView,
  TextArea,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { QrCode } from '@/shared/ui/qr-code'

export default function PublicPageSettings() {
  const t = useT('publicpage')
  const { branch } = useSession()
  const branchId = branch?.id ?? ''
  const view = useApi(publicPageApi.settings, { params: { branchId } })
  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} />
      <QueryView query={view}>
        {(data) => (
          // Another branch has another page: the form starts over.
          <div key={branchId} className="grid gap-6">
            <Editor branchId={branchId} view={data} />
            <Links view={data} />
            <Results sources={data.sources} />
          </div>
        )}
      </QueryView>
    </>
  )
}

function Editor({ branchId, view }: { branchId: string; view: PageSettingsView }) {
  const t = useT('publicpage')
  const toast = useToast()
  const errorText = useErrorText('publicpage')
  const [form, setForm] = useState<PageSettings>(
    view.settings ?? { slug: view.suggestedSlug, published: false, content: PageContent.parse({}) },
  )
  const set = (change: Partial<PageSettings['content']>) =>
    setForm((f) => ({ ...f, content: { ...f.content, ...change } }))
  const save = useAction(publicPageApi.save, {
    refreshes: [publicPageApi.settings],
    onDone: () => toast('done', t('common:saved')),
  })
  const text = (key: 'headlineEn' | 'headlineAr', label: string, dir: 'ltr' | 'rtl') => (
    <TextField
      label={label}
      dir={dir}
      maxLength={80}
      value={form.content[key]}
      onChange={(e) => set({ [key]: e.target.value })}
    />
  )
  const about = (key: 'aboutEn' | 'aboutAr', label: string, dir: 'ltr' | 'rtl') => (
    <TextArea
      label={label}
      dir={dir}
      maxLength={600}
      value={form.content[key]}
      onChange={(e) => set({ [key]: e.target.value })}
    />
  )
  const choices = [
    { key: 'dineIn', label: t('dine_in'), why: t('not_offered_dine_in') },
    { key: 'delivery', label: t('delivery'), why: t('not_offered_shop') },
    { key: 'pickup', label: t('pickup'), why: t('not_offered_shop') },
  ] as const
  return (
    <Card>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({ params: { branchId }, body: form })
        }}
      >
        <Toggle
          label={t('publish')}
          hint={t('publish_hint')}
          checked={form.published}
          onChange={(published) => setForm((f) => ({ ...f, published }))}
        />
        <TextField
          label={t('slug')}
          hint={t('slug_hint')}
          dir="ltr"
          required
          pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]"
          value={form.slug}
          onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value.toLowerCase() }))}
        />
        <div className="grid gap-4 md:grid-cols-2">
          {text('headlineEn', t('headline_en'), 'ltr')}
          {text('headlineAr', t('headline_ar'), 'rtl')}
          {about('aboutEn', t('about_en'), 'ltr')}
          {about('aboutAr', t('about_ar'), 'rtl')}
        </div>
        <ImageUpload
          label={t('cover')}
          value={form.content.coverFileId}
          onChange={(coverFileId) => set({ coverFileId })}
        />
        <fieldset className="grid gap-2">
          <legend className="mb-1 font-semibold">{t('pictures')}</legend>
          <p className="text-ink-soft">{t('pictures_hint')}</p>
          <div className="flex flex-wrap gap-3">
            {/* One empty place after the last picture, up to six. */}
            {[...form.content.pictureFileIds, null].slice(0, 6).map((id, at) => (
              <ImageUpload
                key={id ?? 'next'}
                label={t('picture', { number: at + 1 })}
                value={id}
                onChange={(next) => {
                  const all = [...form.content.pictureFileIds]
                  if (next) all[at] = next
                  else all.splice(at, 1)
                  set({ pictureFileIds: all })
                }}
              />
            ))}
          </div>
        </fieldset>
        <PartOrder order={form.content.order} onChange={(order) => set({ order })} />
        <fieldset className="grid gap-2">
          <legend className="mb-1 font-semibold">{t('choices')}</legend>
          {choices.map((c) => (
            <Toggle
              key={c.key}
              label={c.label}
              hint={view.offers[c.key] ? undefined : c.why}
              checked={form.content[c.key]}
              onChange={(on) => set({ [c.key]: on })}
            />
          ))}
        </fieldset>
        <TextField
          label={t('whatsapp')}
          type="tel"
          dir="ltr"
          value={form.content.whatsapp}
          onChange={(e) => set({ whatsapp: e.target.value })}
        />
        <Toggle label={t('call')} checked={form.content.call} onChange={(call) => set({ call })} />
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <Button type="submit" className="justify-self-start" busy={save.isPending}>
          {t('save')}
        </Button>
      </form>
    </Card>
  )
}

/** Moving a part up or down: works by touch and keyboard, without dragging. */
function PartOrder({ order, onChange }: { order: PagePart[]; onChange: (next: PagePart[]) => void }) {
  const t = useT('publicpage')
  const parts = [...new Set([...order, ...PAGE_PARTS])]
  const move = (at: number, by: 1 | -1) => {
    const next = [...parts]
    const [part] = next.splice(at, 1)
    if (part) next.splice(at + by, 0, part)
    onChange(next)
  }
  return (
    <fieldset>
      <legend className="mb-1 font-semibold">{t('order')}</legend>
      <ol className="grid gap-1">
        {parts.map((part, at) => (
          <li key={part} className="flex items-center justify-between gap-2 border-b border-line py-1">
            <span>{t(`part.${part}`)}</span>
            <span className="flex gap-1">
              <IconButton
                label={t('up', { part: t(`part.${part}`) })}
                disabled={at === 0}
                onClick={() => move(at, -1)}
              >
                <ArrowUp className="size-4" aria-hidden />
              </IconButton>
              <IconButton
                label={t('down', { part: t(`part.${part}`) })}
                disabled={at === parts.length - 1}
                onClick={() => move(at, 1)}
              >
                <ArrowDown className="size-4" aria-hidden />
              </IconButton>
            </span>
          </li>
        ))}
      </ol>
    </fieldset>
  )
}

const LINKS: PageSource[] = ['instagram', 'google', 'print', 'direct']

function Links({ view }: { view: PageSettingsView }) {
  const t = useT('publicpage')
  const toast = useToast()
  if (!view.settings?.published) {
    return (
      <Card title={t('links')}>
        <p className="text-ink-soft">{t('save_first')}</p>
      </Card>
    )
  }
  const link = (source: PageSource) => (source === 'direct' ? view.url : `${view.url}?from=${source}`)
  return (
    <Card title={t('links')}>
      <p className="mb-3 text-ink-soft">{t('links_hint')}</p>
      <ul className="grid gap-3">
        {LINKS.map((source) => (
          <li key={source} className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-medium">{t(`source.${source}`)}</p>
              <p className="break-all text-ink-soft" dir="ltr">
                {link(source)}
              </p>
            </div>
            <Button
              variant="secondary"
              aria-label={`${t('copy')} ${t(`source.${source}`)}`}
              onClick={() =>
                navigator.clipboard?.writeText(link(source)).then(() => toast('done', t('copied')))
              }
            >
              {t('copy')}
            </Button>
          </li>
        ))}
      </ul>
      <div className="mt-4">
        <p className="mb-2 font-medium">{t('qr')}</p>
        <QrCode value={link('print')} label={t('qr')} />
      </div>
    </Card>
  )
}

function Results({ sources }: { sources: PageSettingsView['sources'] }) {
  const t = useT('publicpage')
  return (
    <Card title={t('results')}>
      {sources.length === 0 ? (
        <p className="text-ink-soft">{t('no_visits')}</p>
      ) : (
        <table className="w-full text-start">
          <thead>
            <tr className="text-ink-soft">
              {['source', 'views', 'chosen', 'booked'].map((h) => (
                <th key={h} className="py-1 text-start font-medium">
                  {t(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sources.map((s) => (
              <tr key={s.source} className="border-t border-line">
                <td className="py-1">{t(`source.${s.source}`)}</td>
                <td className="num py-1">{s.views}</td>
                <td className="num py-1">{s.choices}</td>
                <td className="num py-1">{s.bookings}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  )
}
