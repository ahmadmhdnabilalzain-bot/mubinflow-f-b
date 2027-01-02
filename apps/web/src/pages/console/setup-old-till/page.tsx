import { type OldTillDay, setupApi } from '@mubinflow/contracts'
import { ChevronLeft } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Dialog,
  ExportButton,
  LinkButton,
  MoneyField,
  PageHeader,
  QueryView,
  Table,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Running beside the old till: type in what it says for a day, and see how far apart the two are. */
export default function OldTillPage() {
  const t = useT('setup')
  const format = useFormat()
  const days = useApi(setupApi.oldTill, { live: ['setup', 'tax'] })
  const [day, setDay] = useState<OldTillDay | null>(null)
  const apart = (d: OldTillDay) => (d.oldFils === null ? null : d.newFils - d.oldFils)

  return (
    <>
      <Link to="/setup" className="mb-3 inline-flex items-center gap-1 text-sm text-ink-soft hover:underline">
        <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden />
        {t('title')}
      </Link>
      <PageHeader
        title={t('oldtill.title')}
        intro={t('oldtill.intro')}
        actions={
          <ExportButton
            fileName="old-till"
            columns={[
              { header: t('oldtill.day'), kind: 'date', value: (d: OldTillDay) => d.businessDay },
              { header: t('oldtill.old'), kind: 'money', value: (d) => d.oldFils },
              { header: t('oldtill.new'), kind: 'money', value: (d) => d.newFils },
              { header: t('oldtill.apart'), kind: 'money', value: (d) => apart(d) },
              { header: t('oldtill.note'), value: (d) => d.note },
            ]}
            rows={days.data ?? []}
          />
        }
      />
      <ol className="mb-5 grid max-w-3xl list-decimal gap-1 ps-5">
        <li>
          <Link className="underline" to="/setup/imports">
            {t('oldtill.night_files')}
          </Link>
        </li>
        <li>{t('oldtill.night_day')}</li>
        <li>
          <Link className="underline" to="/setup">
            {t('oldtill.night_switch')}
          </Link>
        </li>
      </ol>
      <QueryView query={days}>
        {(rows) => (
          <Table
            caption={t('oldtill.title')}
            rows={rows}
            rowKey={(d) => d.businessDay}
            onOpen={setDay}
            openLabel={(d) => t('oldtill.enter_for', { date: format.date(d.businessDay) })}
            columns={[
              { key: 'day', header: t('oldtill.day'), cell: (d) => format.date(d.businessDay) },
              {
                key: 'old',
                header: t('oldtill.old'),
                align: 'end',
                cell: (d) => (d.oldFils === null ? t('oldtill.enter') : format.money(d.oldFils)),
              },
              { key: 'new', header: t('oldtill.new'), align: 'end', cell: (d) => format.money(d.newFils) },
              {
                key: 'apart',
                header: t('oldtill.apart'),
                align: 'end',
                cell: (d) => {
                  const fils = apart(d)
                  if (fils === null) return ''
                  return fils === 0 ? t('oldtill.same') : <span dir="ltr">{format.money(fils)}</span>
                },
              },
            ]}
          />
        )}
      </QueryView>
      {day && <DayDialog day={day} onClose={() => setDay(null)} />}
    </>
  )
}

function DayDialog({ day, onClose }: { day: OldTillDay; onClose: () => void }) {
  const t = useT('setup')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('setup')
  const [amount, setAmount] = useState(day.oldFils)
  const save = useAction(setupApi.saveOldTill, { refreshes: [setupApi.oldTill], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('oldtill.enter_for', { date: format.date(day.businessDay) })}
      description={t('oldtill.enter_hint')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={save.isPending}
            onClick={() =>
              save.mutate(
                { params: { day: day.businessDay }, body: { amountFils: amount } },
                { onError: (e) => toast('error', errorText(e)) },
              )
            }
          >
            {t('common:save')}
          </Button>
        </>
      }
    >
      <MoneyField label={t('oldtill.total')} value={amount} onChange={setAmount} autoFocus />
      <LinkButton to={`/setup/old-till/${day.businessDay}`} variant="secondary">
        {t('oldtill.every')}
      </LinkButton>
    </Dialog>
  )
}
