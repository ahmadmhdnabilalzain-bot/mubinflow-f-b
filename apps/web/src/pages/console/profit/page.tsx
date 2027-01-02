import { type Figures, ledgerApi, PROFIT_PERIODS, type ProfitNow } from '@mubinflow/contracts'
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { MissingBranches } from '@/entities/reach'
import { useSession } from '@/entities/session'
import { BranchFilter, useMemoText, useStartBranch } from '@/features/ledger/common'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { ChipGroup, Dialog, ExportButton, PageHeader, PrintButton, QueryView, SelectField } from '@/shared/ui'

type Period = ProfitNow['periods'][number]
type Group = 'sales' | 'food' | 'staff' | 'other'

export default function ProfitPage() {
  const t = useT('ledger')
  const name = useLocalName()
  const { me } = useSession()
  const [branchId, setBranchId] = useState(useStartBranch())
  const [brandId, setBrandId] = useState('')
  const [period, setPeriod] = useState<Period['period']>('month')
  const query = useApi(ledgerApi.profitNow, {
    query: { ...(branchId ? { branchId } : {}), ...(brandId ? { brandId } : {}) },
    live: ['ledger'],
    keepPrevious: true,
  })
  return (
    <>
      <PageHeader title={t('profit.title')} intro={t('profit.intro')} actions={<PrintButton />} />
      <MissingBranches {...(branchId ? { branchId } : {})} />
      <div className="mb-4 flex flex-wrap items-end gap-3" data-no-print>
        <ChipGroup
          label={t('profit.period')}
          value={[period]}
          onChange={(v) => setPeriod((v.find((x) => x !== period) as Period['period']) ?? period)}
          options={PROFIT_PERIODS.map((p) => ({ value: p, label: t(`profit.${p}`) }))}
        />
        <div className="w-48">
          <BranchFilter value={branchId} onChange={setBranchId} />
        </div>
        {me.brands.length > 1 && (
          <div className="w-48">
            <SelectField
              label={t('profit.brand')}
              value={brandId}
              onChange={(e) => setBrandId(e.target.value)}
              options={[
                { value: '', label: t('common:all') },
                ...me.brands.map((b) => ({ value: b.id, label: name(b) })),
              ]}
            />
          </div>
        )}
      </div>
      <QueryView query={query}>
        {(data) => {
          const chosen = data.periods.find((p) => p.period === period)
          return chosen ? <Answer period={chosen} branchId={branchId} brandId={brandId} /> : null
        }}
      </QueryView>
    </>
  )
}

function Answer({ period, branchId, brandId }: { period: Period; branchId: string; brandId: string }) {
  const t = useT('ledger')
  const format = useFormat()
  const [open, setOpen] = useState<Group | null>(null)
  const { current, previous } = period
  const empty = current.salesFils === 0 && current.leftFils === 0 && previous.salesFils === 0
  const change = current.leftFils - previous.leftFils
  const share = (fils: number) =>
    current.salesFils > 0
      ? t('profit.of_sales', { percent: format.percent(Math.round((fils * 10_000) / current.salesFils)) })
      : ''
  const rows: { group: Group; key: keyof Figures; fils: number | null; before: number | null }[] = [
    { group: 'sales', key: 'salesFils', fils: current.salesFils, before: previous.salesFils },
    { group: 'food', key: 'foodFils', fils: current.foodFils, before: previous.foodFils },
    { group: 'staff', key: 'staffFils', fils: current.staffFils, before: previous.staffFils },
    { group: 'other', key: 'otherFils', fils: current.otherFils, before: previous.otherFils },
  ]
  const losing = current.leftFils < 0
  return (
    <div className="grid gap-4 lg:max-w-3xl">
      <section className="rounded-card border border-line bg-surface p-6" data-testid="left">
        <p className="text-ink-soft">
          {t(losing ? `profit.lost_${period.period}` : `profit.answer_${period.period}`)}
        </p>
        <p
          className={
            losing ? 'mt-1 text-4xl font-semibold text-danger num' : 'mt-1 text-4xl font-semibold num'
          }
        >
          {format.money(Math.abs(current.leftFils))}
        </p>
        <p className="mt-2 text-lg font-medium">
          {t(
            empty
              ? 'profit.nothing'
              : losing
                ? 'profit.losing'
                : current.leftFils === 0
                  ? 'profit.even'
                  : 'profit.making',
          )}
        </p>
        {!empty && (
          <p className="text-ink-soft">
            {t(change >= 0 ? `profit.better_${period.period}` : `profit.worse_${period.period}`, {
              amount: format.money(Math.abs(change)),
            })}
          </p>
        )}
        {current.staffEstimated && (
          <p className="mt-2 text-sm text-ink-soft">{t('profit.staff_estimated')}</p>
        )}
      </section>
      <ul className="overflow-hidden rounded-card border border-line bg-surface">
        {rows.map(
          (row) =>
            row.fils !== null && (
              <li key={row.group} className="border-b border-line last:border-0">
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 px-5 py-4 text-start hover:bg-sunken/60"
                  onClick={() => setOpen(row.group)}
                >
                  <span>
                    <span className="block font-medium">{t(`profit.group_${row.group}`)}</span>
                    <span className="block text-sm text-ink-soft">
                      {t('profit.before', { amount: format.money(row.before ?? 0) })}
                      {row.group !== 'sales' && row.fils !== 0 ? ` · ${share(row.fils)}` : ''}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="text-lg font-semibold num">{format.money(row.fils)}</span>
                    <ChevronRight className="size-4 text-ink-soft rtl:rotate-180" aria-hidden />
                  </span>
                </button>
              </li>
            ),
        )}
      </ul>
      {current.foodFils !== null && current.staffFils !== null && current.salesFils > 0 && (
        <p className="text-ink-soft">
          {t('profit.prime', {
            amount: format.money(current.foodFils + current.staffFils),
            percent: format.percent(
              Math.round(((current.foodFils + current.staffFils) * 10_000) / current.salesFils),
            ),
          })}
        </p>
      )}
      {brandId && <p className="text-sm text-ink-soft">{t('profit.brand_note')}</p>}
      {open && (
        <Behind
          group={open}
          period={period}
          branchId={branchId}
          brandId={brandId}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  )
}

function Behind({
  group,
  period,
  branchId,
  brandId,
  onClose,
}: {
  group: Group
  period: Period
  branchId: string
  brandId: string
  onClose: () => void
}) {
  const t = useT('ledger')
  const format = useFormat()
  const name = useLocalName()
  const memo = useMemoText()
  const query = useApi(ledgerApi.lines, {
    query: {
      from: period.from,
      to: period.to,
      group,
      ...(branchId ? { branchId } : {}),
      ...(brandId ? { brandId } : {}),
    },
  })
  return (
    <Dialog open onClose={onClose} kind="panel" title={t(`profit.group_${group}`)}>
      <QueryView query={query}>
        {(lines) =>
          lines.length === 0 ? (
            <p className="text-ink-soft">{t('profit.no_lines')}</p>
          ) : (
            <div className="grid gap-3">
              <div>
                <ExportButton
                  fileName={t(`profit.group_${group}`)}
                  rows={lines}
                  columns={[
                    { header: t('date'), value: (l) => l.date, kind: 'date' },
                    {
                      header: t('account'),
                      value: (l) => name({ name: l.accountName, nameAr: l.accountNameAr }),
                    },
                    { header: t('what'), value: memo },
                    { header: t('amount'), value: (l) => l.amountFils, kind: 'money' },
                  ]}
                />
              </div>
              <ul className="divide-y divide-line">
                {lines.map((l, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: an entry can have equal lines
                  <li key={i} className="flex justify-between gap-3 py-2.5">
                    <span>
                      <span className="block">{memo(l)}</span>
                      <span className="block text-sm text-ink-soft">
                        {format.date(l.date)} · {name({ name: l.accountName, nameAr: l.accountNameAr })}
                      </span>
                    </span>
                    <span className="num">{format.money(l.amountFils)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )
        }
      </QueryView>
    </Dialog>
  )
}
