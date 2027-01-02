import { type FeeRow, type FranchiseTerms, groupsApi } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { CountField, todayDate } from '@/features/segments/common.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  CheckboxField,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

function useBranchName() {
  const { me } = useSession()
  const name = useLocalName()
  return (id: string) => {
    const branch = me.branches.find((b) => b.id === id)
    return branch ? name(branch) : ''
  }
}

export default function FranchisePage() {
  const t = useT('segments')
  const [month, setMonth] = useState(() => todayDate().slice(0, 7))
  const fees = useApi(groupsApi.fees, { query: { month }, live: ['segments', 'tax'] })
  return (
    <>
      <PageHeader title={t('franchise.title')} intro={t('franchise.intro')} actions={<PrintButton />} />
      <div className="mb-4 w-52" data-no-print>
        <TextField
          label={t('franchise.month')}
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
      </div>
      <div className="grid gap-6">
        <QueryView query={fees}>{(rows) => <Statement rows={rows} month={month} />}</QueryView>
        <Terms />
      </div>
    </>
  )
}

function Statement({ rows, month }: { rows: FeeRow[]; month: string }) {
  const t = useT('segments')
  const format = useFormat()
  const branchName = useBranchName()
  if (rows.length === 0) return <EmptyState title={t('franchise.none')} body={t('franchise.none_body')} />
  const columns = [
    ['netSalesFils', t('franchise.sales')],
    ['royaltyFils', t('franchise.royalty')],
    ['marketingFils', t('franchise.marketing')],
  ] as const
  return (
    <div className="grid gap-3">
      <Table
        caption={t('franchise.title')}
        rows={rows}
        rowKey={(r) => r.branchId}
        columns={[
          { key: 'branch', header: t('franchise.branch'), cell: (r) => branchName(r.branchId) },
          ...columns.map(([key, header]) => ({
            key,
            header,
            align: 'end' as const,
            cell: (r: FeeRow) => format.money(r[key]),
          })),
        ]}
      />
      <p className="text-sm text-ink-soft">{t('franchise.before_vat')}</p>
      <div>
        <ExportButton
          fileName={`franchise-${month}`}
          rows={rows}
          columns={[
            { header: t('franchise.branch'), value: (r) => branchName(r.branchId) },
            ...columns.map(([key, header]) => ({
              header,
              value: (r: FeeRow) => r[key],
              kind: 'money' as const,
            })),
          ]}
        />
      </div>
    </div>
  )
}

function Terms() {
  const t = useT('segments')
  const branchName = useBranchName()
  const format = useFormat()
  const { me } = useSession()
  const terms = useApi(groupsApi.franchise, { live: ['segments'] })
  const [editing, setEditing] = useState<FranchiseTerms | null>(null)
  return (
    <Card title={t('franchise.terms')}>
      <QueryView query={terms}>
        {(rows) => (
          <ul className="grid gap-2">
            {/* Franchised branches first: with many of the company's own they were lost among them. */}
            {[...me.branches]
              .sort(
                (a, b) =>
                  Number(rows.some((r) => r.branchId === b.id && r.active)) -
                  Number(rows.some((r) => r.branchId === a.id && r.active)),
              )
              .map((b) => {
                const own = rows.find((r) => r.branchId === b.id)
                return (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-3">
                    <span>
                      <span className="font-medium">{branchName(b.id)}</span>{' '}
                      {own?.active ? (
                        t('franchise.summary', {
                          royalty: format.number(own.royaltyBp / 100),
                          marketing: format.number(own.marketingBp / 100),
                        })
                      ) : (
                        <span className="text-ink-soft">{t('franchise.own_branch')}</span>
                      )}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setEditing(
                          own ?? {
                            branchId: b.id,
                            royaltyBp: 600,
                            marketingBp: 200,
                            minimumFils: 0,
                            active: true,
                          },
                        )
                      }
                    >
                      {t('edit')}
                    </Button>
                  </li>
                )
              })}
          </ul>
        )}
      </QueryView>
      {editing && <TermsForm start={editing} onClose={() => setEditing(null)} />}
    </Card>
  )
}

function TermsForm({ start, onClose }: { start: FranchiseTerms; onClose: () => void }) {
  const t = useT('segments')
  const toast = useToast()
  const errorText = useErrorText('segments')
  const branchName = useBranchName()
  const [royalty, setRoyalty] = useState<number | null>(start.royaltyBp / 100)
  const [marketing, setMarketing] = useState<number | null>(start.marketingBp / 100)
  const [minimum, setMinimum] = useState<Fils | null>(start.minimumFils)
  const [active, setActive] = useState(start.active)
  const save = useAction(groupsApi.saveFranchise, {
    refreshes: [groupsApi.franchise, groupsApi.fees],
    onDone: onClose,
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(
      {
        body: {
          branchId: start.branchId,
          royaltyBp: (royalty ?? 0) * 100,
          marketingBp: (marketing ?? 0) * 100,
          minimumFils: minimum ?? 0,
          active,
        },
      },
      { onError: (err) => toast('error', errorText(err)) },
    )
  }
  return (
    <Dialog open onClose={onClose} title={branchName(start.branchId)}>
      <form onSubmit={submit} className="grid gap-3">
        <CheckboxField label={t('franchise.is_franchise')} checked={active} onChange={setActive} />
        <CountField label={t('franchise.royalty_percent')} value={royalty} onChange={setRoyalty} />
        <CountField label={t('franchise.marketing_percent')} value={marketing} onChange={setMarketing} />
        <MoneyField label={t('franchise.minimum')} value={minimum} onChange={setMinimum} />
        <Button type="submit" busy={save.isPending}>
          {t('common:save')}
        </Button>
      </form>
    </Dialog>
  )
}
