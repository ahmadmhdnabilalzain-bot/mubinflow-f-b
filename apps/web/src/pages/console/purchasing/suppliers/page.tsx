import { englishName, purchasingApi, type Supplier, type SupplierInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { FileUp, Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { SupplierLinkPanel } from '@/features/purchasing/supplier-link'
import { call, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  ChipGroup,
  Dialog,
  EmptyState,
  ExportButton,
  ImportDialog,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  Tabs,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function SuppliersPage() {
  const t = useT('purchasing')
  const name = useLocalName()
  const { can } = useSession()
  const suppliers = useApi(purchasingApi.suppliers, { live: ['purchasing'] })
  const [open, setOpen] = useState<Supplier | 'new' | null>(null)
  const [importing, setImporting] = useState(false)
  const manage = can('purchasing.suppliers')
  return (
    <>
      <PageHeader
        title={t('suppliers.title')}
        intro={t('suppliers.intro')}
        actions={
          <>
            {manage && (
              <Button
                variant="secondary"
                icon={<FileUp className="size-4" aria-hidden />}
                onClick={() => setImporting(true)}
              >
                {t('import.button')}
              </Button>
            )}
            <ExportButton
              fileName="suppliers"
              rows={suppliers.data ?? []}
              columns={[
                { header: t('suppliers.name'), value: name },
                { header: t('suppliers.trn'), value: (s) => s.trn },
                { header: t('suppliers.licence'), value: (s) => s.licenceNo },
                { header: t('suppliers.licence_expires'), kind: 'date', value: (s) => s.licenceExpiresOn },
                { header: t('suppliers.approval'), value: (s) => t(`suppliers.approval_${s.approval}`) },
                { header: t('suppliers.terms'), kind: 'number', value: (s) => s.termsDays },
                { header: t('suppliers.contact'), value: (s) => s.contactName },
                { header: t('suppliers.phone'), value: (s) => s.phone },
              ]}
            />
            <PrintButton />
            {manage && (
              <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen('new')}>
                {t('suppliers.add')}
              </Button>
            )}
          </>
        }
      />
      <QueryView query={suppliers}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              title={t('suppliers.empty')}
              body={t(manage ? 'suppliers.empty_body' : 'suppliers.empty_ask')}
              action={
                manage ? <Button onClick={() => setOpen('new')}>{t('suppliers.add')}</Button> : undefined
              }
            />
          ) : (
            <Table
              caption={t('suppliers.title')}
              rows={list}
              rowKey={(s) => s.id}
              onOpen={setOpen}
              columns={[
                {
                  key: 'name',
                  header: t('suppliers.name'),
                  cell: (s) => (
                    <span className="grid gap-1">
                      <span>{name(s)}</span>
                      {s.status === 'archived' && <Badge>{t('suppliers.archived')}</Badge>}
                    </span>
                  ),
                },
                {
                  key: 'contact',
                  header: t('suppliers.contact'),
                  optional: true,
                  cell: (s) => s.contactName ?? '',
                },
                {
                  key: 'phone',
                  header: t('suppliers.phone'),
                  cell: (s) => <bdi dir="ltr">{s.phone ?? ''}</bdi>,
                },
                {
                  key: 'terms',
                  header: t('suppliers.terms'),
                  align: 'end',
                  optional: true,
                  cell: (s) => s.termsDays,
                },
              ]}
            />
          )
        }
      </QueryView>
      {open && <SupplierPanel supplier={open === 'new' ? null : open} onClose={() => setOpen(null)} />}
      {importing && <Import onClose={() => setImporting(false)} />}
    </>
  )
}

function SupplierPanel({ supplier, onClose }: { supplier: Supplier | null; onClose: () => void }) {
  const t = useT('purchasing')
  const name = useLocalName()
  const [tab, setTab] = useState('details')
  const { can } = useSession()
  const details = <SupplierForm supplier={supplier} onSaved={onClose} />
  return (
    <Dialog open onClose={onClose} kind="panel" title={supplier ? name(supplier) : t('suppliers.add')}>
      {supplier ? (
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { key: 'details', label: t('suppliers.details'), content: details },
            { key: 'prices', label: t('suppliers.prices'), content: <Prices supplierId={supplier.id} /> },
            ...(can('purchasing.suppliers')
              ? [
                  {
                    key: 'link',
                    label: t('link.tab'),
                    content: <SupplierLinkPanel supplierId={supplier.id} />,
                  },
                ]
              : []),
          ]}
        />
      ) : (
        details
      )}
    </Dialog>
  )
}

function SupplierForm({ supplier, onSaved }: { supplier: Supplier | null; onSaved: () => void }) {
  const t = useT('purchasing')
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const { can } = useSession()
  const [id] = useState(() => supplier?.id ?? newId())
  const [f, setForm] = useState({
    name: supplier ? englishName(supplier) : '',
    nameAr: supplier?.nameAr ?? '',
    trn: supplier?.trn ?? '',
    licenceNo: supplier?.licenceNo ?? '',
    licenceExpiresOn: supplier?.licenceExpiresOn ?? '',
    termsDays: String(supplier?.termsDays ?? 30),
    leadDays: String(supplier?.leadDays ?? 2),
    deliveryDays: (supplier?.deliveryDays ?? []).map(String),
    minOrderFils: supplier?.minOrderFils ?? (0 as number | null),
    contactName: supplier?.contactName ?? '',
    phone: supplier?.phone ?? '',
    email: supplier?.email ?? '',
    orderLanguage: supplier?.orderLanguage ?? ('en' as 'en' | 'ar'),
    active: supplier?.status !== 'archived',
    approval: supplier?.approval ?? ('approved' as 'approved' | 'pending' | 'suspended'),
  })
  const [tried, setTried] = useState(false)
  const set = (change: Partial<typeof f>) => setForm((x) => ({ ...x, ...change }))
  const save = useAction(purchasingApi.saveSupplier, {
    refreshes: [purchasingApi.suppliers, purchasingApi.suggestions],
    onDone: () => {
      toast('done', t('common:saved'))
      onSaved()
    },
  })
  const trnOk = !f.trn || /^1\d{13}3$/.test(f.trn)
  const emailOk = !f.email || /^\S+@\S+\.\S+$/.test(f.email)
  const named = Boolean(f.name.trim() || f.nameAr.trim())
  const submit = () => {
    setTried(true)
    if (!named || !trnOk || !emailOk) return
    const { active, ...rest } = f
    const body: SupplierInput = {
      ...rest,
      trn: f.trn || null,
      email: f.email || null,
      licenceExpiresOn: f.licenceExpiresOn || null,
      termsDays: Number(f.termsDays) || 0,
      leadDays: Number(f.leadDays) || 0,
      deliveryDays: f.deliveryDays.map(Number),
      minOrderFils: f.minOrderFils ?? 0,
      status: active ? 'active' : 'archived',
    }
    save.mutate({ params: { id }, body })
  }
  const text = (
    key: 'name' | 'nameAr' | 'trn' | 'licenceNo' | 'contactName' | 'phone' | 'email',
    extra: object = {},
  ) => (
    <TextField
      label={t(`suppliers.${key}`)}
      value={f[key]}
      onChange={(e) => set({ [key]: e.target.value })}
      {...extra}
    />
  )
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      {text('name', { error: tried && !named ? t('common:validation.name_needed') : undefined })}
      {text('nameAr', { dir: 'rtl', lang: 'ar' })}
      {text('trn', {
        dir: 'ltr',
        inputMode: 'numeric',
        error: tried && !trnOk ? t('suppliers.trn_format') : undefined,
      })}
      {text('licenceNo', { dir: 'ltr' })}
      <TextField
        type="date"
        label={t('suppliers.licence_expires')}
        value={f.licenceExpiresOn}
        onChange={(e) => set({ licenceExpiresOn: e.target.value })}
      />
      <SelectField
        label={t('suppliers.approval')}
        hint={t('suppliers.approval_hint')}
        value={f.approval}
        onChange={(e) => set({ approval: e.target.value as typeof f.approval })}
        options={(['approved', 'pending', 'suspended'] as const).map((value) => ({
          value,
          label: t(`suppliers.approval_${value}`),
        }))}
      />
      {text('contactName')}
      {text('phone', { dir: 'ltr', type: 'tel' })}
      {text('email', {
        dir: 'ltr',
        type: 'email',
        error: tried && !emailOk ? t('suppliers.email_format') : undefined,
      })}
      <SelectField
        label={t('suppliers.order_language')}
        value={f.orderLanguage}
        onChange={(e) => set({ orderLanguage: e.target.value as 'en' | 'ar' })}
        options={[
          { value: 'en', label: t('language.en') },
          { value: 'ar', label: t('language.ar') },
        ]}
      />
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label={t('suppliers.terms')}
          inputMode="numeric"
          dir="ltr"
          value={f.termsDays}
          onChange={(e) => set({ termsDays: e.target.value.replace(/\D/g, '') })}
        />
        <TextField
          label={t('suppliers.lead')}
          inputMode="numeric"
          dir="ltr"
          value={f.leadDays}
          onChange={(e) => set({ leadDays: e.target.value.replace(/\D/g, '') })}
        />
      </div>
      <ChipGroup
        label={t('suppliers.days')}
        value={f.deliveryDays}
        onChange={(deliveryDays) => set({ deliveryDays })}
        options={['0', '1', '2', '3', '4', '5', '6'].map((d) => ({ value: d, label: t(`day.${d}`) }))}
      />
      <MoneyField
        label={t('suppliers.minimum')}
        value={f.minOrderFils}
        onChange={(minOrderFils) => set({ minOrderFils })}
      />
      {supplier && (
        <Toggle label={t('suppliers.in_use')} checked={f.active} onChange={(active) => set({ active })} />
      )}
      {can('purchasing.suppliers') && (
        <Button type="submit" busy={save.isPending}>
          {t('common:save')}
        </Button>
      )}
    </form>
  )
}

function Prices({ supplierId }: { supplierId: string }) {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('purchasing')
  const { can } = useSession()
  const prices = useApi(purchasingApi.prices, { params: { id: supplierId } })
  const buy = useApi(purchasingApi.ingredients)
  const [ingredientId, setIngredient] = useState('')
  const [pack, setPack] = useState('')
  const [price, setPrice] = useState<number | null>(null)
  const save = useAction(purchasingApi.savePrice, {
    refreshes: [purchasingApi.prices, purchasingApi.suggestions],
    onDone: () => setPrice(null),
  })
  const item = buy.data?.ingredients.find((x) => x.id === ingredientId)
  const packs = item
    ? [
        item.baseUnit === 'g'
          ? { name: t('common:unit.kg'), qty: 1_000_000 }
          : item.baseUnit === 'ml'
            ? { name: t('common:unit.l'), qty: 1_000_000 }
            : { name: t('common:unit.pc'), qty: 1_000 },
        ...item.packs,
      ]
    : []
  // A price list is in the packs the supplier sells, so the first of them is offered and not the kilo.
  const chosen = packs.find((p) => p.name === pack) ?? item?.packs[0] ?? packs[0]
  return (
    <div className="grid gap-4">
      {can('purchasing.suppliers') && (
        <div className="grid gap-3 rounded-card border border-line p-3">
          <SelectField
            label={t('ingredient')}
            value={ingredientId}
            onChange={(e) => setIngredient(e.target.value)}
            placeholder={t('choose')}
            options={(buy.data?.ingredients ?? []).map((x) => ({ value: x.id, label: name(x) }))}
          />
          {item && (
            <div className="grid grid-cols-2 gap-3">
              <SelectField
                label={t('pack')}
                value={chosen?.name ?? ''}
                onChange={(e) => setPack(e.target.value)}
                options={packs.map((p) => ({ value: p.name, label: p.name }))}
              />
              <MoneyField label={t('pack_price')} value={price} onChange={setPrice} />
            </div>
          )}
          {save.error && (
            <p role="alert" className="text-danger">
              {errorText(save.error)}
            </p>
          )}
          <Button
            className="justify-self-start"
            disabled={!chosen || price === null}
            busy={save.isPending}
            onClick={() =>
              chosen &&
              price !== null &&
              save.mutate({
                params: { id: supplierId },
                body: { ingredientId, packName: chosen.name, packQty: chosen.qty, priceFils: price },
              })
            }
          >
            {t('suppliers.add_price')}
          </Button>
        </div>
      )}
      <QueryView query={prices}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('suppliers.no_prices')} />
          ) : (
            <ul className="grid gap-2">
              {list.map((p) => (
                <li key={p.id} className="flex justify-between gap-3 border-b border-line pb-2">
                  <span>
                    {p.ingredientName}
                    <span className="block text-sm text-ink-soft">
                      {p.packName}, {format.date(p.validFrom)}
                    </span>
                  </span>
                  <span className="num">{format.money(p.priceFils)}</span>
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </div>
  )
}

function Import({ onClose }: { onClose: () => void }) {
  const t = useT('purchasing')
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const suppliers = useApi(purchasingApi.suppliers)
  const field = (key: string, required = false, ...guesses: string[]) => ({
    key,
    label: t(`suppliers.${key}`),
    required,
    guesses,
  })
  return (
    <ImportDialog
      title={t('import.title')}
      hint={t('import.hint')}
      onClose={onClose}
      fields={[
        field('name', false, 'name', 'supplier', 'المورد'),
        field('nameAr', false, 'arabic name'),
        field('trn', false, 'trn', 'tax number'),
        field('licenceNo', false, 'licence', 'license'),
        field('contactName', false, 'contact'),
        field('phone', false, 'phone', 'mobile', 'الهاتف'),
        field('email', false, 'email'),
        field('terms', false, 'terms', 'credit days'),
      ]}
      onImport={async (sheet) => {
        const rows = sheet.map((r, i) => {
          if (!r.name?.trim() && !r.nameAr?.trim()) throw new Error(t('import.no_name', { row: i + 2 }))
          const trn = r.trn?.replace(/\D/g, '') || null
          if (trn && !/^1\d{13}3$/.test(trn)) throw new Error(t('import.bad_trn', { row: i + 2 }))
          const email = r.email?.trim() || null
          if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new Error(t('import.bad_email', { row: i + 2 }))
          const terms = Number(r.terms)
          return {
            name: r.name?.trim() ?? '',
            nameAr: r.nameAr || null,
            trn,
            email,
            licenceNo: r.licenceNo || null,
            contactName: r.contactName || null,
            phone: r.phone || null,
            ...(r.terms?.trim() && Number.isInteger(terms) && terms >= 0 && terms <= 365
              ? { termsDays: terms }
              : {}),
          }
        })
        try {
          const done = await call(purchasingApi.importSuppliers, { body: { rows } })
          toast('done', t('import.done', done))
          await suppliers.refetch()
        } catch (error) {
          throw new Error(errorText(error))
        }
      }}
    />
  )
}
