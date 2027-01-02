import { type BranchFreedom, type BranchMenu, catalogApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { DecimalField } from '@/features/payments/foreign.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  CheckboxField,
  MoneyField,
  PageHeader,
  QueryView,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** What this branch changes about the company's menu, and what head office lets each branch change. */
export default function BranchMenuPage() {
  const t = useT('catalog')
  const { canForAll } = useSession()
  const menu = useApi(catalogApi.branchMenu, { live: ['catalog'] })
  return (
    <>
      <PageHeader title={t('branch.title')} intro={t('branch.intro')} />
      <div className="grid max-w-2xl gap-5">
        {canForAll('catalog.manage_prices') && <Freedoms />}
        <QueryView query={menu}>{(data) => <Dishes menu={data} />}</QueryView>
      </div>
    </>
  )
}

function Freedoms() {
  const t = useT('catalog')
  const { me } = useSession()
  const freedoms = useApi(catalogApi.branchFreedoms, { live: ['catalog'] })
  if (me.branches.length < 2) return null
  return (
    <Card title={t('branch.freedom')}>
      <p className="mb-3 text-ink-soft">{t('branch.freedom_intro')}</p>
      <QueryView query={freedoms}>
        {(list) => (
          <div className="grid gap-4">
            {list.map((freedom) => (
              <Freedom key={freedom.branchId} saved={freedom} />
            ))}
          </div>
        )}
      </QueryView>
    </Card>
  )
}

function Freedom({ saved }: { saved: BranchFreedom }) {
  const t = useT('catalog')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const { me } = useSession()
  const [form, setForm] = useState(saved)
  const save = useAction(catalogApi.saveBranchFreedom, {
    refreshes: [catalogApi.branchFreedoms, catalogApi.branchMenu],
    onDone: () => toast('done', t('branch.saved')),
  })
  const found = me.branches.find((b) => b.id === saved.branchId)
  const branch = found ? localName(found) : ''
  return (
    <form
      className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
      onSubmit={(event) => {
        event.preventDefault()
        save.mutate({ body: form }, { onError: (e) => toast('error', errorText(e)) })
      }}
    >
      <DecimalField
        label={t('branch.band', { branch })}
        places={2}
        value={form.priceBandBp}
        onChange={(value) => setForm({ ...form, priceBandBp: value ?? 0 })}
      />
      <CheckboxField
        label={t('branch.may_hide', { branch })}
        checked={form.mayHide}
        onChange={(mayHide) => setForm({ ...form, mayHide })}
      />
      <Button type="submit" busy={save.isPending}>
        {t('branch.save_freedom', { branch })}
      </Button>
    </form>
  )
}

function Dishes({ menu }: { menu: BranchMenu }) {
  const t = useT('catalog')
  const format = useFormat()
  const localName = useLocalName()
  const [search, setSearch] = useState('')
  if (menu.priceBandBp === 0 && !menu.mayHide) return <p className="text-ink-soft">{t('branch.none')}</p>
  const wanted = search.trim().toLowerCase()
  const shown = menu.items
    .filter((item) => !wanted || `${item.name} ${item.nameAr ?? ''}`.toLowerCase().includes(wanted))
    .slice(0, 40)
  return (
    <Card title={t('nav.branch')}>
      <p className="mb-3">{t('branch.room', { percent: format.number(menu.priceBandBp / 100) })}</p>
      <TextField label={t('branch.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
      <ul className="mt-3 grid gap-4">
        {shown.map((item) => (
          <li key={`${item.id}:${item.priceFils}:${item.hidden}`}>
            <Dish item={item} name={localName(item)} menu={menu} />
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Dish({ item, name, menu }: { item: BranchMenu['items'][number]; name: string; menu: BranchMenu }) {
  const t = useT('catalog')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const [price, setPrice] = useState<number | null>(item.priceFils)
  const [hidden, setHidden] = useState(item.hidden)
  const save = useAction(catalogApi.saveBranchItem, {
    refreshes: [catalogApi.branchMenu],
    onDone: () => toast('done', t('branch.saved')),
  })
  return (
    <form
      className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
      onSubmit={(event) => {
        event.preventDefault()
        save.mutate(
          { params: { id: item.id }, body: { priceFils: price, hidden } },
          { onError: (e) => toast('error', errorText(e)) },
        )
      }}
    >
      {menu.priceBandBp > 0 ? (
        <MoneyField
          label={t('branch.price', { name })}
          hint={t('branch.company', {
            price: format.money(item.companyPriceFils),
            min: format.money(item.minFils),
            max: format.money(item.maxFils),
          })}
          value={price}
          onChange={setPrice}
        />
      ) : (
        <p>
          {name} · <bdi>{format.money(item.priceFils)}</bdi>
        </p>
      )}
      {menu.mayHide ? (
        <CheckboxField label={t('branch.hidden', { name })} checked={hidden} onChange={setHidden} />
      ) : (
        <span />
      )}
      <Button type="submit" variant="secondary" busy={save.isPending}>
        {t('branch.save', { name })}
      </Button>
    </form>
  )
}
