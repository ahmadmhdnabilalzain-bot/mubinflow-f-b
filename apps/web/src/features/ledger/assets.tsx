import { type Asset, type DisposalInput, ledgerApi } from '@mubinflow/contracts'
import { extractVat, type Fils } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { CashLimitWarning } from '@/entities/cash-limit'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  CheckboxField,
  Dialog,
  EmptyState,
  ExportButton,
  LinkButton,
  MoneyField,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { todayDate } from './common.tsx'

const REFRESH = [ledgerApi.listAssets]

export function Assets() {
  const t = useT('ledger')
  const format = useFormat()
  const { can } = useSession()
  const [adding, setAdding] = useState(false)
  const [leaving, setLeaving] = useState<Asset | null>(null)
  const query = useApi(ledgerApi.listAssets, { live: ['ledger'] })
  const may = can('ledger.pay_suppliers')
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {may && (
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
            {t('assets.add')}
          </Button>
        )}
        <ExportButton
          fileName={t('assets.tab')}
          rows={query.data ?? []}
          columns={[
            { header: t('assets.name'), value: (a) => a.name },
            { header: t('assets.bought_on'), value: (a) => a.boughtOn, kind: 'date' },
            { header: t('assets.cost'), value: (a) => a.costFils, kind: 'money' },
            { header: t('assets.value'), value: (a) => a.valueFils, kind: 'money' },
            { header: t('assets.monthly'), value: (a) => a.monthlyFils, kind: 'money' },
            { header: t('assets.status'), value: (a) => t(`assets.status_${a.status}`) },
          ]}
        />
        <PrintButton />
      </div>
      <QueryView query={query}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title={t('assets.empty')} body={t('assets.empty_body')} />
          ) : (
            <Table
              caption={t('assets.tab')}
              rows={items}
              rowKey={(a) => a.id}
              columns={[
                {
                  key: 'name',
                  header: t('assets.name'),
                  cell: (a) => (
                    <span>
                      <span className="block font-medium">{a.name}</span>
                      <span className="block text-sm text-ink-soft">
                        {t('assets.since', {
                          date: format.date(a.boughtOn),
                          cost: format.money(a.costFils),
                        })}
                      </span>
                    </span>
                  ),
                },
                {
                  key: 'value',
                  header: t('assets.value'),
                  align: 'end',
                  cell: (a) => <bdi>{format.money(a.valueFils)}</bdi>,
                },
                {
                  key: 'monthly',
                  header: t('assets.monthly'),
                  align: 'end',
                  optional: true,
                  cell: (a) => <bdi>{format.money(a.monthlyFils)}</bdi>,
                },
                {
                  key: 'act',
                  header: '',
                  align: 'end',
                  cell: (a) =>
                    a.status === 'in_use' ? (
                      may && (
                        <Button variant="quiet" size="sm" onClick={() => setLeaving(a)}>
                          {t('assets.dispose')}
                        </Button>
                      )
                    ) : (
                      <span className="flex flex-wrap items-center justify-end gap-2">
                        <Badge>{t(`assets.status_${a.status}`)}</Badge>
                        {a.status === 'sold' && (
                          <LinkButton variant="quiet" size="sm" to={`/print/asset-sale/${a.id}`}>
                            {t('assets.invoice')}
                          </LinkButton>
                        )}
                      </span>
                    ),
                },
              ]}
            />
          )
        }
      </QueryView>
      {adding && <AddAsset onClose={() => setAdding(false)} />}
      {leaving && <Dispose asset={leaving} onClose={() => setLeaving(null)} />}
    </div>
  )
}

function AddAsset({ onClose }: { onClose: () => void }) {
  const t = useT('ledger')
  const name = useLocalName()
  const errorText = useErrorText('ledger')
  const { me, branch } = useSession()
  const [title, setTitle] = useState('')
  const [branchId, setBranchId] = useState(branch.id)
  const [boughtOn, setBoughtOn] = useState(todayDate)
  const [gross, setGross] = useState<Fils | null>(null)
  const [hasVat, setHasVat] = useState(true)
  const [years, setYears] = useState('5')
  const [residual, setResidual] = useState<Fils | null>(null)
  const [paidFrom, setPaidFrom] = useState<
    'bank' | 'petty_cash' | 'cash_safe' | 'owner_capital' | 'owned_before'
  >('bank')
  const [supplier, setSupplier] = useState('')
  const save = useAction(ledgerApi.addAsset, { refreshes: REFRESH, onDone: onClose })
  const months = Math.round((Number(years) || 0) * 12)
  const before = paidFrom === 'owned_before'
  const ready = title.trim() && gross && boughtOn && months >= 1 && months <= 240
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate({
      body: {
        name: title,
        branchId,
        boughtOn,
        grossFils: gross ?? 0,
        vatFils: hasVat && !before ? extractVat(gross ?? 0).vatFils : 0,
        months,
        residualFils: residual ?? 0,
        paidFrom,
        supplierName: supplier.trim() || null,
      },
    })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('assets.add')}
      description={t('assets.add_body')}
      footer={
        <Button type="submit" form="asset" busy={save.isPending} disabled={!ready}>
          {t('common:save')}
        </Button>
      }
    >
      <form id="asset" onSubmit={submit} className="grid gap-4">
        <TextField label={t('assets.name')} value={title} onChange={(e) => setTitle(e.target.value)} />
        {me.branches.length > 1 && (
          <SelectField
            label={t('common:branch')}
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            options={me.branches.map((b) => ({ value: b.id, label: name(b) }))}
          />
        )}
        <SelectField
          label={t('assets.paid_from')}
          value={paidFrom}
          onChange={(e) => setPaidFrom(e.target.value as typeof paidFrom)}
          options={(['bank', 'petty_cash', 'cash_safe', 'owner_capital', 'owned_before'] as const).map(
            (v) => ({
              value: v,
              label: v === 'owned_before' ? t('assets.owned_before') : t(`from.${v}`),
            }),
          )}
        />
        <TextField
          label={t('assets.bought_on')}
          type="date"
          value={boughtOn}
          onChange={(e) => setBoughtOn(e.target.value)}
        />
        <MoneyField label={t('assets.price')} value={gross} onChange={setGross} />
        {!before && (
          <>
            <CheckboxField label={t('repeat.has_vat')} checked={hasVat} onChange={setHasVat} />
            <TextField
              label={t('expenses.supplier')}
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
            />
          </>
        )}
        <TextField
          label={t('assets.years')}
          type="number"
          min={1}
          max={20}
          step="0.5"
          dir="ltr"
          value={years}
          onChange={(e) => setYears(e.target.value)}
        />
        <MoneyField
          label={t('assets.residual')}
          hint={t('assets.residual_hint')}
          value={residual}
          onChange={setResidual}
        />
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        {(paidFrom === 'petty_cash' || paidFrom === 'cash_safe') && hasVat && (
          <CashLimitWarning date={boughtOn} branchId={branchId} supplies={[{ amountFils: gross ?? 0 }]} />
        )}
      </form>
    </Dialog>
  )
}

function Dispose({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const t = useT('ledger')
  const toast = useToast()
  const format = useFormat()
  const errorText = useErrorText('ledger')
  const [kind, setKind] = useState<'sell' | 'scrap'>('sell')
  const [date, setDate] = useState(todayDate)
  const [price, setPrice] = useState<Fils | null>(null)
  const [paidTo, setPaidTo] = useState<'bank' | 'cash_safe' | 'petty_cash'>('bank')
  const [buyerName, setBuyerName] = useState('')
  const [buyerTrn, setBuyerTrn] = useState('')
  const [buyerAddress, setBuyerAddress] = useState('')
  const save = useAction(ledgerApi.disposeAsset, {
    refreshes: REFRESH,
    onDone: () => {
      toast('done', t(kind === 'sell' ? 'assets.sold' : 'assets.scrapped'))
      onClose()
    },
  })
  const ready = date && (kind === 'scrap' || (price && buyerName.trim()))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const body: DisposalInput =
      kind === 'scrap'
        ? { kind, date }
        : {
            kind,
            date,
            priceFils: price ?? 0,
            paidTo,
            buyerName,
            buyerTrn: buyerTrn.trim() || null,
            buyerAddress: buyerAddress.trim() || null,
          }
    save.mutate({ params: { id: asset.id }, body })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('assets.dispose_title', { name: asset.name })}
      description={t('assets.dispose_body', { value: format.money(asset.valueFils) })}
      footer={
        <Button type="submit" form="dispose" busy={save.isPending} disabled={!ready}>
          {t(kind === 'sell' ? 'assets.record_sale' : 'assets.record_scrap')}
        </Button>
      }
    >
      <form id="dispose" onSubmit={submit} className="grid gap-4">
        <SelectField
          label={t('assets.what')}
          value={kind}
          onChange={(e) => setKind(e.target.value as 'sell' | 'scrap')}
          options={[
            { value: 'sell', label: t('assets.sell') },
            { value: 'scrap', label: t('assets.scrap') },
          ]}
        />
        <TextField label={t('date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        {kind === 'sell' && (
          <>
            <MoneyField label={t('assets.sale_price')} value={price} onChange={setPrice} />
            <SelectField
              label={t('assets.paid_to')}
              value={paidTo}
              onChange={(e) => setPaidTo(e.target.value as typeof paidTo)}
              options={(['bank', 'cash_safe', 'petty_cash'] as const).map((v) => ({
                value: v,
                label: t(`from.${v}`),
              }))}
            />
            <TextField
              label={t('assets.buyer')}
              value={buyerName}
              onChange={(e) => setBuyerName(e.target.value)}
            />
            <TextField
              label={t('assets.buyer_trn')}
              dir="ltr"
              value={buyerTrn}
              onChange={(e) => setBuyerTrn(e.target.value)}
            />
            <TextField
              label={t('assets.buyer_address')}
              value={buyerAddress}
              onChange={(e) => setBuyerAddress(e.target.value)}
            />
          </>
        )}
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
