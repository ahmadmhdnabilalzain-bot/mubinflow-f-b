import { catalogApi, type ItemRow } from '@mubinflow/contracts'
import { BookImage, FileUp, Images, Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Can, useSession } from '@/entities/session'
import { itemColumns } from '@/features/catalog/columns'
import { ItemsEditDialog, PlannedChanges } from '@/features/catalog/items-edit'
import { QuickPrice } from '@/features/catalog/quick-price'
import { WaitingDishes } from '@/features/catalog/waiting-dishes.tsx'
import { fileUrl, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  EmptyState,
  ExportButton,
  LinkButton,
  PageHeader,
  QueryView,
  Table,
  TextField,
  Toggle,
} from '@/shared/ui'

export default function MenuItemsPage() {
  const t = useT('catalog')
  const { lang } = useI18n()
  const localName = useLocalName()
  const format = useFormat()
  const navigate = useNavigate()
  const { me, can } = useSession()
  const [search, setSearch] = useState('')
  const [archived, setArchived] = useState(false)
  const [several, setSeveral] = useState(false)
  const [pricing, setPricing] = useState<ItemRow | null>(null)
  const items = useApi(catalogApi.listItems, { live: ['catalog'] })
  const query = search.trim().toLowerCase()
  const shown = (items.data ?? []).filter(
    (i) =>
      (archived || i.status === 'active') &&
      `${i.name} ${i.nameAr ?? ''} ${i.barcode ?? ''}`.toLowerCase().includes(query),
  )
  const plus = <Plus className="size-4" aria-hidden />
  const newItem = (
    <Button icon={plus} onClick={() => navigate('/menu/items/new')}>
      {t('items.new')}
    </Button>
  )
  const library = (
    <LinkButton to="/menu/library" variant="secondary" icon={<BookImage className="size-4" aria-hidden />}>
      {t('items.library')}
    </LinkButton>
  )
  const photos = (
    <LinkButton to="/menu/photos" variant="secondary" icon={<Images className="size-4" aria-hidden />}>
      {t('items.photos')}
    </LinkButton>
  )
  const importButton = (
    <Button
      variant="secondary"
      icon={<FileUp className="size-4" aria-hidden />}
      onClick={() => navigate('/menu/items/import')}
    >
      {t('items.import')}
    </Button>
  )
  return (
    <>
      <PageHeader
        title={t('items.title')}
        intro={t('items.intro')}
        actions={
          <>
            <Can permission="catalog.manage_menu">
              <Button variant="secondary" onClick={() => setSeveral(true)}>
                {t('several.title')}
              </Button>
            </Can>
            <Can permission="catalog.manage_menu">{importButton}</Can>
            <Can permission="catalog.manage_menu">{library}</Can>
            <Can permission="catalog.manage_menu">{photos}</Can>
            <ExportButton fileName="menu" columns={itemColumns(lang)} rows={shown} />
            <Can permission="catalog.manage_menu">{newItem}</Can>
          </>
        }
      />
      {several && <ItemsEditDialog onClose={() => setSeveral(false)} />}
      {pricing && <QuickPrice item={pricing} onClose={() => setPricing(null)} />}
      <div className="mb-4">
        <PlannedChanges />
      </div>
      <div className="mb-4">
        <WaitingDishes />
      </div>
      <QueryView query={items}>
        {(all) =>
          all.length === 0 ? (
            <EmptyState
              title={t('items.empty')}
              body={t('items.empty_body')}
              action={
                <Can permission="catalog.manage_menu">
                  <div className="flex flex-wrap justify-center gap-2">
                    {library}
                    {newItem}
                  </div>
                </Can>
              }
            />
          ) : (
            <div className="grid gap-4">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <TextField
                  className="w-full max-w-sm"
                  label={t('common:search')}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <Toggle label={t('items.show_archived')} checked={archived} onChange={setArchived} />
              </div>
              <Table<ItemRow>
                caption={t('items.title')}
                rows={shown}
                rowKey={(i) => i.id}
                onOpen={(i) => navigate(`/menu/items/${i.id}`)}
                columns={[
                  {
                    key: 'name',
                    header: t('field.item'),
                    cell: (i) => (
                      <span className="flex items-center gap-3">
                        <span className="hidden size-10 shrink-0 overflow-hidden rounded bg-sunken sm:block">
                          {i.picture && (
                            <img
                              src={fileUrl(i.picture.fileId, 160)}
                              alt=""
                              loading="lazy"
                              className="size-full object-cover"
                            />
                          )}
                        </span>
                        <span>
                          {localName(i)}
                          {i.status === 'archived' && (
                            <span className="ms-2">
                              <Badge>{t('status.archived')}</Badge>
                            </span>
                          )}
                        </span>
                      </span>
                    ),
                  },
                  {
                    key: 'where',
                    header: t('items.sections'),
                    optional: true,
                    cell: (i) =>
                      (lang === 'ar' ? i.sectionNamesAr.join('، ') : i.sectionNames.join(', ')) || (
                        <span className="text-ink-soft">{t('items.no_menu')}</span>
                      ),
                  },
                  {
                    key: 'brand',
                    header: t('field.brand'),
                    optional: true,
                    cell: (i) => {
                      const brand = me.brands.find((b) => b.id === i.brandId)
                      return brand ? localName(brand) : ''
                    },
                  },
                  {
                    key: 'price',
                    header: t('field.price'),
                    align: 'end',
                    cell: (i) =>
                      i.soldBy === 'open' ? (
                        t('soldBy.open')
                      ) : can('catalog.manage_prices') ? (
                        <button
                          type="button"
                          className="min-h-11 font-semibold text-brand underline"
                          aria-label={t('price.change', {
                            name: localName(i),
                            price: format.money(i.priceFils),
                          })}
                          onClick={(e) => {
                            e.stopPropagation()
                            setPricing(i)
                          }}
                        >
                          {format.money(i.priceFils)}
                        </button>
                      ) : (
                        format.money(i.priceFils)
                      ),
                  },
                ]}
              />
            </div>
          )
        }
      </QueryView>
    </>
  )
}
