import {
  catalogApi,
  type MadePicture,
  type MadePictureSettings,
  type MadePictures,
} from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { fileUrl, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  LinkButton,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [catalogApi.madePictures]
const STYLES = ['daylight', 'evening', 'overhead'] as const
const PROBLEMS = [
  'wrong_key',
  'provider_busy',
  'unreachable',
  'refused',
  'too_slow',
  'wrong_model',
  'no_answer',
  'picture_changed',
  'made_pictures_off',
  'ai_limit_reached',
  'ai_no_key',
]

export default function MadePicturesPage() {
  const t = useT('catalog')
  const data = useApi(catalogApi.madePictures, { live: ['catalog'] })
  return (
    <>
      <PageHeader title={t('made.title')} intro={t('made.intro')} />
      <QueryView query={data}>{(page) => <Pictures page={page} />}</QueryView>
    </>
  )
}

function Pictures({ page }: { page: MadePictures }) {
  const t = useT('catalog')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const onError = (e: unknown) => toast('error', errorText(e))
  const makeMany = useAction(catalogApi.makePictures, { refreshes: REFRESH })
  const { enabled, perDish } = page.settings
  const ready = enabled && page.problem === null
  const perDishFils = page.pricePerPictureFils === null ? null : Math.ceil(page.pricePerPictureFils * perDish)

  const waiting = page.items.filter((i) => i.drafts.length > 0)
  const bare = page.items.filter((i) => i.drafts.length === 0 && i.shows === 'nothing')
  const made = page.items.filter((i) => i.drafts.length === 0 && i.shows === 'made')
  const own = page.items.filter((i) => i.drafts.length === 0 && i.shows === 'own')
  const toMake = bare.filter((i) => !i.making)

  const group = (title: string, items: MadePicture[]) =>
    items.length > 0 && (
      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <Dishes items={items} page={page} />
      </section>
    )

  return (
    <div className="grid gap-6">
      <Settings page={page} />
      {ready && toMake.length > 0 && (
        <div>
          <Button
            busy={makeMany.isPending}
            onClick={() =>
              makeMany.mutate({ body: { itemIds: toMake.slice(0, 500).map((i) => i.itemId) } }, { onError })
            }
          >
            {t('made.make_all', {
              count: toMake.length,
              amount: format.money((perDishFils ?? 0) * toMake.length),
            })}
          </Button>
        </div>
      )}
      {group(t('made.group.waiting'), waiting)}
      {group(t('made.group.bare'), bare)}
      {group(t('made.group.made'), made)}
      {own.length > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer py-2.5 font-semibold">
            {t('made.group.own', { count: own.length })}
          </summary>
          <div className="pt-2">
            <Dishes items={own} page={page} />
          </div>
        </details>
      )}
      {page.items.length === 0 && (
        <EmptyState
          title={t('made.none')}
          body={t('made.none_body')}
          action={<LinkButton to="/menu/items">{t('nav.items')}</LinkButton>}
        />
      )}
    </div>
  )
}

function Settings({ page }: { page: MadePictures }) {
  const t = useT('catalog')
  const ai = useT('ai')
  const format = useFormat()
  const { can } = useSession()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const save = useAction(catalogApi.saveMadePictures, { refreshes: REFRESH })
  const s = page.settings
  const [editModel, setEditModel] = useState(s.editModel ?? '')
  const change = (next: Partial<MadePictureSettings>) =>
    save.mutate({ body: { ...s, ...next } }, { onError: (e) => toast('error', errorText(e)) })
  return (
    <Card>
      <div className="grid gap-4">
        <Toggle label={t('made.on')} checked={s.enabled} onChange={(enabled) => change({ enabled })} />
        {s.enabled && (
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField
              label={t('made.provider')}
              value={s.provider}
              onChange={(e) => change({ provider: e.target.value as MadePictureSettings['provider'] })}
              options={[
                { value: 'gemini', label: t('made.provider.gemini') },
                { value: 'fal', label: t('made.provider.fal') },
              ]}
            />
            <SelectField
              label={t('made.style')}
              value={s.style}
              onChange={(e) => change({ style: e.target.value as MadePictureSettings['style'] })}
              options={STYLES.map((style) => ({ value: style, label: t(`made.style.${style}`) }))}
            />
            <SelectField
              label={t('made.per_dish')}
              value={String(s.perDish)}
              onChange={(e) => change({ perDish: Number(e.target.value) })}
              options={[2, 3, 4].map((n) => ({ value: String(n), label: String(n) }))}
            />
            {s.provider === 'fal' && (
              <TextField
                label={t('made.edit_model')}
                hint={t('made.edit_model_hint')}
                dir="ltr"
                value={editModel}
                onChange={(e) => setEditModel(e.target.value)}
                onBlur={() => {
                  const next = editModel.trim() || null
                  if (next !== s.editModel) change({ editModel: next })
                }}
              />
            )}
          </div>
        )}
        {s.enabled && page.pricePerPictureFils !== null && (
          <p className="text-ink-soft">
            {t('made.cost', {
              each: format.money(Math.ceil(page.pricePerPictureFils)),
              used: format.money(Math.ceil(page.usedFils)),
              limit: format.money(page.limitFils),
            })}
          </p>
        )}
        {s.enabled && page.problem && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-ink-soft">{ai(`errors.${page.problem}`)}</p>
            {can('ai.manage') && (
              <LinkButton to="/settings/ai" variant="secondary">
                {t('made.open_ai')}
              </LinkButton>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}

function Dishes({ items, page }: { items: MadePicture[]; page: MadePictures }) {
  return (
    <ul className="grid gap-3 lg:grid-cols-2">
      {items.map((item) => (
        <Dish key={item.itemId} item={item} page={page} />
      ))}
    </ul>
  )
}

function Dish({ item, page }: { item: MadePicture; page: MadePictures }) {
  const t = useT('catalog')
  const format = useFormat()
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const onError = (e: unknown) => toast('error', errorText(e))
  const make = useAction(catalogApi.makePictures, { refreshes: REFRESH })
  const improve = useAction(catalogApi.improvePicture, { refreshes: REFRESH })
  const approve = useAction(catalogApi.approvePicture, { refreshes: REFRESH })
  const refuse = useAction(catalogApi.refusePicture, { refreshes: REFRESH })
  const name = localName(item)
  const { enabled, perDish } = page.settings
  const ready = enabled && page.problem === null && !item.making
  const amount = format.money(Math.ceil((page.pricePerPictureFils ?? 0) * perDish))
  const problem = item.problem && (PROBLEMS.includes(item.problem) ? item.problem : 'failed')
  return (
    <li className="grid content-start gap-3 rounded-card border border-line bg-surface p-3">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold">{name}</h3>
        {item.making ? (
          <Badge tone="warn">{t('made.making')}</Badge>
        ) : item.drafts.length > 0 ? (
          <Badge tone="warn">{t('made.waiting')}</Badge>
        ) : (
          item.shows !== 'own' && (
            <Badge tone={item.shows === 'made' ? 'good' : 'neutral'}>{t(`made.shows.${item.shows}`)}</Badge>
          )
        )}
      </div>
      {item.fileId && (
        <img
          src={fileUrl(item.fileId, 320)}
          alt={t('made.picture_of', { name })}
          className="aspect-square w-40 rounded-control object-cover"
        />
      )}
      {item.drafts.length > 0 && (
        <ul className="grid grid-cols-2 gap-3">
          {item.drafts.map((fileId, i) => (
            <li key={fileId} className="grid content-start gap-2">
              <img
                src={fileUrl(fileId, 320)}
                alt={t('made.proposal_of', { n: i + 1, name })}
                className="aspect-square w-full rounded-control object-cover"
              />
              <Button
                busy={approve.isPending && approve.variables?.body?.fileId === fileId}
                onClick={() => approve.mutate({ params: { id: item.itemId }, body: { fileId } }, { onError })}
              >
                {t('made.approve', { n: i + 1 })}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {problem && <p className="text-ink-soft">{t(`made.problem.${problem}`)}</p>}
      <div className="flex flex-wrap gap-2">
        {(item.drafts.length > 0 || item.shows === 'made') && (
          <Button
            variant="secondary"
            busy={refuse.isPending}
            onClick={() => refuse.mutate({ params: { id: item.itemId } }, { onError })}
          >
            {item.drafts.length > 0 ? t('made.refuse') : t('made.remove')}
          </Button>
        )}
        {ready && item.shows !== 'own' && (
          <Button
            variant="secondary"
            busy={make.isPending}
            onClick={() => make.mutate({ body: { itemIds: [item.itemId] } }, { onError })}
          >
            {t(item.drafts.length > 0 || item.shows === 'made' ? 'made.again' : 'made.make', { amount })}
          </Button>
        )}
        {ready && item.shows === 'own' && page.canImprove && (
          <Button
            variant="secondary"
            busy={improve.isPending}
            onClick={() => improve.mutate({ params: { id: item.itemId } }, { onError })}
          >
            {t('made.improve', { amount })}
          </Button>
        )}
      </div>
    </li>
  )
}
