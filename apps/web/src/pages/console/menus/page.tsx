import { catalogApi, type MenuSummary } from '@mubinflow/contracts'
import { Archive, ArrowRight, Copy, Plus, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Can, useSession } from '@/entities/session'
import { MenuDialog } from '@/features/catalog/menu-dialog'
import { MenuStyleCard } from '@/features/catalog/menu-style-card'
import { useScheduleText } from '@/features/catalog/schedule-fields'
import { Sortable } from '@/features/catalog/sortable'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { Badge, Button, ConfirmDialog, EmptyState, PageHeader, QueryView } from '@/shared/ui'

const TONE = { live: 'good', draft: 'warn', archived: 'neutral' } as const

export default function MenusPage() {
  const t = useT('catalog')
  const [creating, setCreating] = useState(false)
  const navigate = useNavigate()
  const menus = useApi(catalogApi.listMenus, { live: ['catalog'] })
  const plus = <Plus className="size-4" aria-hidden />
  return (
    <>
      <PageHeader
        title={t('menus.title')}
        intro={t('menus.intro')}
        actions={
          <Can permission="catalog.manage_menu">
            <Button icon={plus} onClick={() => setCreating(true)}>
              {t('menus.new')}
            </Button>
          </Can>
        }
      />
      <QueryView query={menus}>
        {(all) =>
          all.length === 0 ? (
            <EmptyState
              title={t('menus.empty')}
              body={t('menus.empty_body')}
              action={
                <Can permission="catalog.manage_menu">
                  <Button icon={plus} onClick={() => setCreating(true)}>
                    {t('menus.new')}
                  </Button>
                </Can>
              }
            />
          ) : (
            <MenuList menus={all} />
          )
        }
      </QueryView>
      <Can permission="catalog.manage_menu">
        <div className="mt-6">
          <MenuStyleCard />
        </div>
      </Can>
      {creating && (
        <MenuDialog
          menu={null}
          onClose={() => setCreating(false)}
          onCreated={(id) => navigate(`/menu/menus/${id}`)}
        />
      )}
    </>
  )
}

function MenuList({ menus }: { menus: MenuSummary[] }) {
  const t = useT('catalog')
  const localName = useLocalName()
  const scheduleText = useScheduleText()
  const comma = useI18n().lang === 'ar' ? '، ' : ', '
  const { me, can } = useSession()
  const [archiving, setArchiving] = useState<MenuSummary | null>(null)
  const navigate = useNavigate()
  const refreshes = [catalogApi.listMenus]
  const copy = useAction(catalogApi.copyMenu, {
    refreshes,
    onDone: ({ id }) => navigate(`/menu/menus/${id}`),
  })
  const archive = useAction(catalogApi.archiveMenu, { refreshes, onDone: () => setArchiving(null) })
  const restore = useAction(catalogApi.unpublishMenu, { refreshes })
  const reorder = useAction(catalogApi.reorderMenus, { refreshes })
  const editable = can('catalog.manage_menu')
  const active = menus.filter((m) => m.status !== 'archived')
  const archived = menus.filter((m) => m.status === 'archived')

  const where = (m: MenuSummary) =>
    [
      me.brands.length > 1 ? localName(me.brands.find((b) => b.id === m.brandId) ?? m) : '',
      m.branchIds
        ? me.branches
            .filter((b) => m.branchIds?.includes(b.id))
            .map(localName)
            .join(comma)
        : t('menus.all_branches'),
      m.channels.length ? m.channels.map((c) => t(`channel.${c}`)).join(comma) : t('menus.all_channels'),
      scheduleText(m.schedule),
    ]
      .filter(Boolean)
      .join(' · ')

  return (
    <div className="grid gap-8">
      <Sortable
        items={active}
        nameOf={localName}
        onReorder={(ids) => reorder.mutate({ body: { ids } })}
        disabled={!editable || active.length < 2}
        className="grid gap-3"
        itemClassName="rounded-card border border-line bg-surface"
      >
        {(menu, controls) => (
          <div className="flex flex-wrap items-center gap-3 p-4">
            {controls}
            <div className="min-w-48 flex-1">
              <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
                <Link to={`/menu/menus/${menu.id}`} className="hover:underline">
                  {localName(menu)}
                </Link>
                <Badge tone={TONE[menu.status]}>{t(`status.${menu.status}`)}</Badge>
              </h2>
              <p className="text-sm text-ink-soft">{t('menus.items', { count: menu.itemCount })}</p>
              <p className="text-sm text-ink-soft">{where(menu)}</p>
            </div>
            <div className="flex flex-wrap gap-1">
              {editable && (
                <>
                  <Button
                    variant="quiet"
                    size="sm"
                    icon={<Copy className="size-4" aria-hidden />}
                    onClick={() => copy.mutate({ params: { id: menu.id } })}
                  >
                    {t('menus.copy')}
                  </Button>
                  <Button
                    variant="quiet"
                    size="sm"
                    icon={<Archive className="size-4" aria-hidden />}
                    onClick={() => setArchiving(menu)}
                  >
                    {t('menus.archive')}
                  </Button>
                </>
              )}
              <Button
                variant="secondary"
                size="sm"
                icon={<ArrowRight className="size-4 rtl:-scale-x-100" aria-hidden />}
                onClick={() => navigate(`/menu/menus/${menu.id}`)}
              >
                {t('menus.open')}
              </Button>
            </div>
          </div>
        )}
      </Sortable>
      {archived.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-semibold text-ink-soft">{t('menus.archived')}</h2>
          <ul className="grid gap-2">
            {archived.map((m) => (
              <li
                key={m.id}
                className="flex items-center justify-between gap-3 rounded-card border border-line px-4 py-2"
              >
                <span>{localName(m)}</span>
                {editable && (
                  <Button
                    variant="quiet"
                    size="sm"
                    icon={<RotateCcw className="size-4" aria-hidden />}
                    onClick={() => restore.mutate({ params: { id: m.id } })}
                  >
                    {t('menus.restore')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <ConfirmDialog
        open={archiving !== null}
        onClose={() => setArchiving(null)}
        onConfirm={() => archiving && archive.mutate({ params: { id: archiving.id } })}
        title={t('menus.archive_title', { name: archiving ? localName(archiving) : '' })}
        body={t('menus.archive_body')}
        action={t('menus.archive')}
        busy={archive.isPending}
      />
    </div>
  )
}
