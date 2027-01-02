import { catalogApi, englishName, type MenuDetail, type SectionItem } from '@mubinflow/contracts'
import { BookImage, ChevronLeft, Pencil, Plus, Printer, Settings, Trash2, X } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useSession } from '@/entities/session'
import { CheckList } from '@/features/catalog/check-list'
import { MenuDialog } from '@/features/catalog/menu-dialog'
import { HistoryDialog, PublishDialog } from '@/features/catalog/menu-versions'
import { Sortable } from '@/features/catalog/sortable'
import { fileUrl, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  CheckboxField,
  ConfirmDialog,
  Dialog,
  EmptyState,
  IconButton,
  QueryView,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

type Section = MenuDetail['sections'][number]
const refreshes = [catalogApi.getMenu, catalogApi.checkMenu, catalogApi.listMenus]

export default function MenuBuilderPage() {
  const { id = '' } = useParams()
  const menu = useApi(catalogApi.getMenu, { params: { id }, live: ['catalog'] })
  return <QueryView query={menu}>{(data) => <Builder menu={data} />}</QueryView>
}

function Builder({ menu }: { menu: MenuDetail }) {
  const t = useT('catalog')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const { can } = useSession()
  const editable = can('catalog.manage_menu') && menu.status !== 'archived'
  const [settings, setSettings] = useState(false)
  const [section, setSection] = useState<Section | 'new' | null>(null)
  const checks = useApi(catalogApi.checkMenu, { params: { id: menu.id }, live: ['catalog'] })
  const onError = { onError: (e: unknown) => toast('error', errorText(e)) }
  const [dialog, setDialog] = useState<'publish' | 'history' | null>(null)
  const versions = useApi(catalogApi.menuVersions, { params: { id: menu.id } })
  const publish = useAction(catalogApi.publishMenu, {
    refreshes: [...refreshes, catalogApi.menuChanges, catalogApi.menuVersions],
    onDone: () => toast('done', t('menus.published')),
  })
  const unpublish = useAction(catalogApi.unpublishMenu, { refreshes })
  const reorder = useAction(catalogApi.reorderSections, { refreshes })
  const blocked = checks.data?.some((p) => p.severity === 'error') ?? true

  return (
    <>
      <Link
        to="/menu/menus"
        className="mb-3 inline-flex items-center gap-1 text-sm text-ink-soft hover:underline"
      >
        <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden />
        {t('menus.title')}
      </Link>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
          {localName(menu)}
          <Badge tone={menu.status === 'live' ? 'good' : menu.status === 'draft' ? 'warn' : 'neutral'}>
            {t(`status.${menu.status}`)}
          </Badge>
        </h1>
        <div className="flex flex-wrap gap-2">
          {can('catalog.manage_menu') && (
            <Button
              variant="secondary"
              icon={<Settings className="size-4" aria-hidden />}
              onClick={() => setSettings(true)}
            >
              {t('menus.settings')}
            </Button>
          )}
          <Link
            to={`/print/menu/${menu.id}`}
            target="_blank"
            className="inline-flex h-11 items-center gap-2 rounded-control border border-line bg-surface px-4 font-medium hover:bg-sunken"
          >
            <Printer className="size-4" aria-hidden />
            {t('menus.print')}
          </Link>
          <Button variant="secondary" onClick={() => setDialog('history')}>
            {t('versions.history')}
          </Button>
          {can('catalog.manage_menu') && menu.status === 'live' && (
            <Button variant="secondary" onClick={() => setDialog('publish')}>
              {t('versions.since')}
            </Button>
          )}
          {can('catalog.manage_menu') &&
            (menu.status === 'draft' ? (
              // The first time there is nothing to compare with, so it is published at once.
              <Button
                disabled={blocked || !versions.data}
                busy={publish.isPending}
                onClick={() =>
                  versions.data?.length
                    ? setDialog('publish')
                    : publish.mutate({ params: { id: menu.id } }, onError)
                }
              >
                {t('menus.publish')}
              </Button>
            ) : (
              <Button
                variant="secondary"
                busy={unpublish.isPending}
                onClick={() => unpublish.mutate({ params: { id: menu.id } }, onError)}
              >
                {menu.status === 'live' ? t('menus.unpublish') : t('menus.restore')}
              </Button>
            ))}
        </div>
      </header>
      <div className="grid gap-5">
        {checks.data && (
          <CheckList problems={checks.data} live={menu.status === 'live'} onMenu={() => setSettings(true)} />
        )}
        {menu.sections.length === 0 && (
          <EmptyState title={t('sections.empty')} body={t('sections.empty_body')} />
        )}
        <Sortable
          items={menu.sections}
          nameOf={localName}
          onReorder={(ids) => reorder.mutate({ params: { id: menu.id }, body: { ids } }, onError)}
          disabled={!editable}
          className="grid gap-5"
          itemClassName="rounded-card border border-line bg-surface"
        >
          {(s, controls) => (
            <SectionCard
              section={s}
              brandId={menu.brandId}
              menuId={menu.id}
              editable={editable}
              controls={controls}
              onRename={() => setSection(s)}
            />
          )}
        </Sortable>
        {editable && (
          <Button
            variant="secondary"
            className="justify-self-start"
            icon={<Plus className="size-4" aria-hidden />}
            onClick={() => setSection('new')}
          >
            {t('sections.add')}
          </Button>
        )}
      </div>
      {dialog === 'publish' && <PublishDialog menu={menu} onClose={() => setDialog(null)} />}
      {dialog === 'history' && <HistoryDialog menu={menu} onClose={() => setDialog(null)} />}
      {settings && <MenuDialog menu={menu} onClose={() => setSettings(false)} />}
      {section && (
        <SectionDialog
          menuId={menu.id}
          section={section === 'new' ? null : section}
          onClose={() => setSection(null)}
        />
      )}
    </>
  )
}

function SectionCard({
  section,
  brandId,
  menuId,
  editable,
  controls,
  onRename,
}: {
  section: Section
  brandId: string
  menuId: string
  editable: boolean
  controls: React.ReactNode
  onRename: () => void
}) {
  const t = useT('catalog')
  const localName = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState(false)
  const onError = { onError: (e: unknown) => toast('error', errorText(e)) }
  const reorder = useAction(catalogApi.reorderItems, { refreshes })
  const take = useAction(catalogApi.removeFromSection, { refreshes })
  const remove = useAction(catalogApi.deleteSection, { refreshes })
  const params = { id: section.id }
  const price = (i: SectionItem) =>
    i.soldBy === 'open'
      ? t('soldBy.open')
      : `${format.money(i.priceFils)}${i.soldBy === 'weight' ? ` / ${t('preview.kg')}` : ''}`

  return (
    <section id={`section-${section.id}`} aria-label={localName(section)}>
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        {controls}
        <h2 className="flex-1 text-lg font-semibold">{localName(section)}</h2>
        {editable && (
          <>
            <IconButton
              label={t('sections.rename', { name: localName(section) })}
              size="sm"
              onClick={onRename}
            >
              <Pencil className="size-4" aria-hidden />
            </IconButton>
            <IconButton
              label={t('sections.remove', { name: localName(section) })}
              size="sm"
              onClick={() => setRemoving(true)}
            >
              <Trash2 className="size-4" aria-hidden />
            </IconButton>
          </>
        )}
      </header>
      {section.items.length === 0 && <p className="px-4 py-4 text-ink-soft">{t('sections.no_items')}</p>}
      <Sortable
        items={section.items}
        nameOf={localName}
        onReorder={(ids) => reorder.mutate({ params, body: { ids } }, onError)}
        disabled={!editable}
        itemClassName="border-b border-line last:border-0"
      >
        {(item, itemControls) => (
          <div className="flex items-center gap-3 px-4 py-2.5">
            {itemControls}
            <span className="hidden size-12 shrink-0 overflow-hidden rounded-control bg-sunken sm:block">
              {item.imageFileId && (
                <img
                  src={fileUrl(item.imageFileId, 160)}
                  alt=""
                  loading="lazy"
                  className="size-full object-cover"
                />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <Link to={`/menu/items/${item.id}`} className="font-medium hover:underline">
                {localName(item)}
              </Link>
              <span className="block text-sm text-ink-soft num">{price(item)}</span>
            </span>
            {editable && (
              <IconButton
                label={t('sections.take_out', { name: localName(item) })}
                size="sm"
                onClick={() => take.mutate({ params, body: { itemId: item.id } }, onError)}
              >
                <X className="size-4" aria-hidden />
              </IconButton>
            )}
          </div>
        )}
      </Sortable>
      {editable && (
        <footer className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
          <Button
            size="sm"
            icon={<Plus className="size-4" aria-hidden />}
            onClick={() => navigate(`/menu/items/new?section=${section.id}&brand=${brandId}`)}
          >
            {t('sections.new_item')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={<BookImage className="size-4" aria-hidden />}
            onClick={() => navigate(`/menu/library?menu=${menuId}&section=${section.id}&brand=${brandId}`)}
          >
            {t('sections.from_library')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            {t('sections.existing_item')}
          </Button>
        </footer>
      )}
      {adding && <AddExisting section={section} brandId={brandId} onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={removing}
        onClose={() => setRemoving(false)}
        onConfirm={() => remove.mutate({ params }, onError)}
        title={t('sections.remove', { name: localName(section) })}
        body={t('sections.remove_body')}
        action={t('sections.remove_action')}
        busy={remove.isPending}
      />
    </section>
  )
}

function SectionDialog({
  menuId,
  section,
  onClose,
}: {
  menuId: string
  section: Section | null
  onClose: () => void
}) {
  const t = useT('catalog')
  const errorText = useErrorText('catalog')
  const [name, setName] = useState(section ? englishName(section) : '')
  const [nameAr, setNameAr] = useState(section?.nameAr ?? '')
  const create = useAction(catalogApi.createSection, { refreshes, onDone: onClose })
  const update = useAction(catalogApi.updateSection, { refreshes, onDone: onClose })
  const error = create.error ?? update.error
  const named = Boolean(name.trim() || nameAr.trim())
  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    if (!named) return
    const body = { name, nameAr }
    if (section) update.mutate({ params: { id: section.id }, body })
    else create.mutate({ params: { id: menuId }, body })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={section ? t('sections.edit') : t('sections.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button disabled={!named} busy={create.isPending || update.isPending} onClick={() => submit()}>
            {t('sections.save')}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid gap-3">
        <TextField
          label={t('field.name')}
          dir="ltr"
          placeholder={t('sections.example')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <TextField
          label={t('field.nameAr')}
          dir="rtl"
          lang="ar"
          value={nameAr}
          onChange={(e) => setNameAr(e.target.value)}
        />
        <button type="submit" hidden>
          {t('sections.save')}
        </button>
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}

/** Dishes already made can be on several menus. The item is shared, so a change shows on all of them. */
function AddExisting({
  section,
  brandId,
  onClose,
}: {
  section: Section
  brandId: string
  onClose: () => void
}) {
  const t = useT('catalog')
  const localName = useLocalName()
  const errorText = useErrorText('catalog')
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const items = useApi(catalogApi.listItems)
  const add = useAction(catalogApi.addToSection, { refreshes, onDone: onClose })
  const here = new Set(section.items.map((i) => i.id))
  const query = search.trim().toLowerCase()
  const choices = (items.data ?? []).filter(
    (i) =>
      i.brandId === brandId &&
      i.status === 'active' &&
      !here.has(i.id) &&
      `${i.name} ${i.nameAr ?? ''}`.toLowerCase().includes(query),
  )
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('sections.existing_item')}
      footer={
        <Button
          disabled={picked.length === 0}
          busy={add.isPending}
          onClick={() => add.mutate({ params: { id: section.id }, body: { itemIds: picked } })}
        >
          {t('sections.add_picked', { count: picked.length })}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField label={t('common:search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        {choices.length === 0 && <p className="text-ink-soft">{t('sections.nothing_to_add')}</p>}
        <ul className="grid gap-1">
          {choices.slice(0, 100).map((i) => (
            <li key={i.id}>
              <CheckboxField
                label={localName(i)}
                checked={picked.includes(i.id)}
                onChange={(on) => setPicked(on ? [...picked, i.id] : picked.filter((p) => p !== i.id))}
              />
            </li>
          ))}
        </ul>
        {add.error && (
          <p role="alert" className="text-danger">
            {errorText(add.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
