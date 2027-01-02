import { catalogApi, type MadePicture } from '@mubinflow/contracts'
import { fileUrl, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  QueryView,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [catalogApi.madePictures]

export default function MadePicturesPage() {
  const t = useT('catalog')
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const data = useApi(catalogApi.madePictures, { live: ['catalog'] })
  const save = useAction(catalogApi.saveMadePictures, { refreshes: REFRESH })
  const onError = (e: unknown) => toast('error', errorText(e))
  return (
    <>
      <PageHeader title={t('made.title')} intro={t('made.intro')} />
      <QueryView query={data}>
        {(page) => (
          <div className="grid gap-6">
            <Card>
              <Toggle
                label={t('made.on')}
                checked={page.enabled}
                onChange={(enabled) => save.mutate({ body: { enabled } }, { onError })}
              />
              {!page.canMake && <p className="mt-2 text-ink-soft">{t('made.no_service')}</p>}
            </Card>
            {page.items.length === 0 ? (
              <EmptyState title={t('made.none')} body={t('made.none_body')} />
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {page.items.map((item) => (
                  <Dish key={item.itemId} item={item} canMake={page.enabled && page.canMake} />
                ))}
              </ul>
            )}
          </div>
        )}
      </QueryView>
    </>
  )
}

function Dish({ item, canMake }: { item: MadePicture; canMake: boolean }) {
  const t = useT('catalog')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const onError = (e: unknown) => toast('error', errorText(e))
  const make = useAction(catalogApi.makePicture, { refreshes: REFRESH })
  const approve = useAction(catalogApi.approvePicture, { refreshes: REFRESH })
  const refuse = useAction(catalogApi.refusePicture, { refreshes: REFRESH })
  const name = localName(item)
  const shown = item.draftFileId ?? item.fileId
  return (
    <li className="grid content-start gap-3 rounded-card border border-line bg-surface p-3">
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-semibold">{name}</h2>
        <Badge tone={item.draftFileId ? 'warn' : item.shows === 'made' ? 'good' : 'neutral'}>
          {item.draftFileId ? t('made.waiting') : t(`made.shows.${item.shows}`)}
        </Badge>
      </div>
      {shown && (
        <img
          src={fileUrl(shown, 320)}
          alt={t('made.picture_of', { name })}
          className="aspect-square w-full rounded-control object-cover"
        />
      )}
      <div className="flex flex-wrap gap-2">
        {item.draftFileId && (
          <Button
            busy={approve.isPending}
            onClick={() =>
              approve.mutate(
                { params: { id: item.itemId }, body: { fileId: item.draftFileId as string } },
                { onError },
              )
            }
          >
            {t('made.approve')}
          </Button>
        )}
        {(item.draftFileId || item.shows === 'made') && (
          <Button
            variant="secondary"
            busy={refuse.isPending}
            onClick={() => refuse.mutate({ params: { id: item.itemId } }, { onError })}
          >
            {item.draftFileId ? t('made.refuse') : t('made.remove')}
          </Button>
        )}
        {canMake && (
          <Button
            variant="secondary"
            busy={make.isPending}
            onClick={() => make.mutate({ params: { id: item.itemId } }, { onError })}
          >
            {item.draftFileId || item.shows === 'made' ? t('made.again') : t('made.make')}
          </Button>
        )}
      </div>
    </li>
  )
}
