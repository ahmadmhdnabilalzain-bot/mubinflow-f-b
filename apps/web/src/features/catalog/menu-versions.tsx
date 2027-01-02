import { catalogApi, type MenuChange, type MenuDetail } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, ConfirmDialog, Dialog, QueryView, useErrorText, useToast } from '@/shared/ui'

const refreshes = [
  catalogApi.getMenu,
  catalogApi.checkMenu,
  catalogApi.listMenus,
  catalogApi.menuChanges,
  catalogApi.menuVersions,
]

function ChangeList({ changes }: { changes: readonly MenuChange[] }) {
  const t = useT('catalog')
  const localName = useLocalName()
  const format = useFormat()
  if (changes.length === 0) return <p>{t('versions.no_changes')}</p>
  return (
    <ul className="grid max-h-72 gap-1 overflow-y-auto">
      {changes.map((c) => (
        <li
          key={`${c.kind}:${c.name}`}
          className="flex flex-wrap justify-between gap-2 border-b border-line py-1"
        >
          <span>
            <span className="font-medium">{localName(c)}</span>
            <span className="ms-2 text-ink-soft">{t(`versions.kind.${c.kind}`)}</span>
            {c.was && <s className="ms-2 text-ink-soft">{c.was}</s>}
          </span>
          <span className="num">
            {c.oldFils != null && <s className="text-ink-soft">{format.money(c.oldFils)}</s>}{' '}
            {c.newFils != null && format.money(c.newFils)}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** What guests will see differently, before it is published. */
export function PublishDialog({ menu, onClose }: { menu: MenuDetail; onClose: () => void }) {
  const t = useT('catalog')
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const changes = useApi(catalogApi.menuChanges, { params: { id: menu.id } })
  const publish = useAction(catalogApi.publishMenu, {
    refreshes,
    onDone: () => {
      toast('done', t('menus.published'))
      onClose()
    },
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={menu.status === 'live' ? t('versions.since_title') : t('versions.publish_title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button busy={publish.isPending} onClick={() => publish.mutate({ params: { id: menu.id } })}>
            {menu.status === 'live' ? t('versions.keep') : t('menus.publish')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <p className="text-sm text-ink-soft">
          {menu.status === 'live' ? t('versions.live_hint') : t('versions.draft_hint')}
        </p>
        <QueryView query={changes}>{(data) => <ChangeList changes={data.changes} />}</QueryView>
        {publish.error && (
          <p role="alert" className="text-danger">
            {errorText(publish.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

/** Every time the menu was published, with the way back to it. */
export function HistoryDialog({ menu, onClose }: { menu: MenuDetail; onClose: () => void }) {
  const t = useT('catalog')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const { can } = useSession()
  const versions = useApi(catalogApi.menuVersions, { params: { id: menu.id } })
  const [asked, setAsked] = useState<string | null>(null)
  const restore = useAction(catalogApi.restoreVersion, {
    refreshes,
    onDone: () => {
      toast('done', t('versions.restored'))
      onClose()
    },
  })
  return (
    <Dialog open onClose={onClose} title={t('versions.history')}>
      <QueryView query={versions}>
        {(rows) =>
          rows.length === 0 ? (
            <p>{t('versions.none')}</p>
          ) : (
            <ul className="grid gap-2">
              {rows.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-medium">{format.dateTime(v.at)}</span>
                    <span className="block text-sm text-ink-soft">
                      {v.byName} · {t('menus.items', { count: v.itemCount })}
                    </span>
                  </span>
                  {can('catalog.manage_menu') && (
                    <Button variant="secondary" onClick={() => setAsked(v.id)}>
                      {t('versions.restore')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
      {restore.error && (
        <p role="alert" className="text-danger">
          {errorText(restore.error)}
        </p>
      )}
      {asked && (
        <ConfirmDialog
          open
          title={t('versions.restore')}
          body={t('versions.restore_body')}
          action={t('versions.restore')}
          busy={restore.isPending}
          onConfirm={() => restore.mutate({ params: { id: menu.id, versionId: asked } })}
          onClose={() => setAsked(null)}
        />
      )}
    </Dialog>
  )
}
