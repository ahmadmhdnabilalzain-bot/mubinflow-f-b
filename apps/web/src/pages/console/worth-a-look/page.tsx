import { type Exception, insightsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { CameraButton } from '@/features/cameras/camera-button'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  TextArea,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Facts from the records that are worth a look. Not a finding against anybody. */
export default function WorthALookPage() {
  const t = useT('insights')
  const { branch } = useSession()
  const [days, setDays] = useState(14)
  const query = useApi(insightsApi.exceptions, {
    query: { days },
    live: ['insights', 'reports'],
    keepPrevious: true,
  })
  return (
    <>
      <PageHeader
        title={t('look.title')}
        intro={t('look.intro')}
        actions={
          <>
            <ExportButton
              fileName={t('look.title')}
              rows={query.data ?? []}
              columns={[
                { header: t('look.when'), kind: 'date', value: (x) => x.at },
                { header: t('look.what'), value: (x) => t(`look.kind.${x.kind}`) },
                { header: t('look.who'), value: (x) => x.byName },
                { header: t('look.value'), value: (x) => (x.valueFils ?? 0) / 100 },
                { header: t('look.reason'), value: (x) => x.reason, width: 40 },
                { header: t('look.side'), value: (x) => x.sides.map((s) => s.said).join(' | '), width: 60 },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <SelectField
        className="mb-4 max-w-xs print:hidden"
        label={t('look.period')}
        value={String(days)}
        onChange={(e) => setDays(Number(e.target.value))}
        options={[7, 14, 30, 90].map((n) => ({ value: String(n), label: t('look.days', { count: n }) }))}
      />
      <QueryView query={query}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('look.none')} body={t('look.none_hint')} />
          ) : (
            <ul className="grid gap-3 lg:max-w-3xl" aria-label={branch.name}>
              {list.map((fact) => (
                <li key={`${fact.kind}:${fact.ref}`}>
                  <Fact fact={fact} />
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </>
  )
}

/** Where the fact can be checked. */
function source(fact: Exception): string {
  const range = `from=${fact.from}&to=${fact.to}`
  if (fact.kind === 'void_after_bill') return `/reports/voids?${range}`
  if (fact.kind === 'refund_no_guest') return `/reports/refunds?${range}`
  if (fact.kind === 'repeat_discount') return `/reports/discounts?${range}`
  return '/money/shifts'
}

function Fact({ fact }: { fact: Exception }) {
  const t = useT('insights')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('insights')
  const { branch } = useSession()
  const [writing, setWriting] = useState(false)
  const [said, setSaid] = useState('')
  const add = useAction(insightsApi.addSide, {
    refreshes: [insightsApi.exceptions],
    onDone: () => {
      setSaid('')
      setWriting(false)
    },
  })
  const camera =
    fact.kind === 'void_after_bill'
      ? ({ about: 'void', ref: fact.ref } as const)
      : fact.kind === 'refund_no_guest'
        ? ({ about: 'refund', ref: fact.ref } as const)
        : fact.kind === 'drawer_no_sale'
          ? ({ about: 'drawer', ref: fact.ref, at: fact.at, branchId: branch.id } as const)
          : null
  return (
    <Card>
      <article aria-label={t(`look.kind.${fact.kind}`)} className="grid gap-2">
        <h2 className="font-semibold">{t(`look.kind.${fact.kind}`)}</h2>
        <p>
          {format.dateTime(fact.at)}
          {fact.byName && ` · ${fact.byName}`}
          {fact.subject && (
            <>
              {' · '}
              <bdi>{fact.subject}</bdi>
            </>
          )}
          {fact.guestName && ` · ${fact.guestName}`}
          {fact.count > 1 && ` · ${t('look.times', { count: fact.count })}`}
          {fact.valueFils !== null && ` · ${format.money(fact.valueFils)}`}
        </p>
        {fact.reason && <p className="text-ink-soft">{fact.reason}</p>}
        {fact.sides.map((side) => (
          <blockquote key={side.at} className="rounded-control bg-sunken p-3">
            <p dir="auto" className="text-start">
              {side.said}
            </p>
            <p className="text-sm text-ink-soft">
              {t('look.written_by', { name: side.writtenBy, at: format.dateTime(side.at) })}
            </p>
          </blockquote>
        ))}
        <div className="flex flex-wrap items-center gap-3 print:hidden">
          <Link className="font-medium underline" to={source(fact)}>
            {t('look.open')}
          </Link>
          {camera && <CameraButton event={camera} />}
          <Button variant="secondary" size="sm" onClick={() => setWriting(true)}>
            {t('look.add_side')}
          </Button>
        </div>
        <Dialog
          open={writing}
          onClose={() => setWriting(false)}
          title={t('look.add_side')}
          footer={
            <Button
              busy={add.isPending}
              disabled={said.trim().length < 3}
              onClick={() =>
                add.mutate(
                  { body: { about: fact.kind, ref: fact.ref, said } },
                  { onError: (e) => toast('error', errorText(e)) },
                )
              }
            >
              {t('common:save')}
            </Button>
          }
        >
          <TextArea label={t('look.side')} value={said} onChange={(e) => setSaid(e.target.value)} />
        </Dialog>
      </article>
    </Card>
  )
}
