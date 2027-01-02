import { type OldTillComparison, setupApi } from '@mubinflow/contracts'
import { ChevronLeft } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { OldTillUpload } from '@/features/setup/old-till-upload.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Card, ExportButton, PageHeader, QueryView, SelectField, useErrorText, useToast } from '@/shared/ui'

type Item = OldTillComparison['items'][number]

/** One day on both systems: bring in what the old till says, and see every difference. */
export default function OldTillDayPage() {
  const t = useT('setup')
  const format = useFormat()
  const { day = '' } = useParams()
  const comparison = useApi(setupApi.compareOldTill, { params: { day }, live: ['setup', 'tax'] })
  return (
    <>
      <Link
        to="/setup/old-till"
        className="mb-3 inline-flex items-center gap-1 text-sm text-ink-soft hover:underline"
      >
        <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden />
        {t('oldtill.title')}
      </Link>
      <QueryView query={comparison}>
        {(data) => {
          const saved = (method: string) => data.payments.find((p) => p.method === method)?.oldFils ?? null
          return (
            <div className="grid max-w-3xl gap-5">
              <PageHeader title={format.date(data.day.businessDay)} intro={t('oldtill.day_intro')} />
              <Totals data={data} />
              {data.hasItems && <Items data={data} />}
              <OldTillUpload
                key={data.day.businessDay}
                day={data.day}
                cashFils={saved('cash')}
                cardFils={saved('card')}
              />
            </div>
          )
        }}
      </QueryView>
    </>
  )
}

function Totals({ data }: { data: OldTillComparison }) {
  const t = useT('setup')
  const format = useFormat()
  const rows = [
    { label: t('oldtill.total'), oldFils: data.day.oldFils, newFils: data.day.newFils },
    ...data.payments.map((p) => ({ ...p, label: t(`oldtill.${p.method}`) })),
  ]
  return (
    <Card title={t('oldtill.money')}>
      <ul className="grid gap-2">
        {rows.map((row) => (
          <li key={row.label} className="grid gap-1 rounded-card border border-line p-3">
            <span className="font-semibold">{row.label}</span>
            <span className="text-sm">
              {t('oldtill.old')}: {row.oldFils === null ? t('oldtill.enter') : format.money(row.oldFils)} ·{' '}
              {t('oldtill.new')}: {format.money(row.newFils)}
            </span>
            {row.oldFils !== null && (
              <span className={row.oldFils === row.newFils ? 'text-sm' : 'text-sm text-warn'}>
                {row.oldFils === row.newFils ? (
                  t('oldtill.same')
                ) : (
                  <>
                    {t('oldtill.apart')}: <bdi dir="ltr">{format.money(row.newFils - row.oldFils)}</bdi>
                  </>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Items({ data }: { data: OldTillComparison }) {
  const t = useT('setup')
  const name = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('setup')
  const pair = useAction(setupApi.pairOldTillName, { refreshes: [setupApi.compareOldTill] })
  const shown = (item: Item) => name({ name: item.name, nameAr: item.nameAr })
  const count = (milli: number) => format.number(milli / 1000)
  const different = data.items.filter((i) => i.differs)
  // Where an old name can belong: a dish sold here that day.
  const dishes = data.items.filter((i) => i.newQtyMilli !== 0)
  const say = (oldName: string, dish: string | null) =>
    pair.mutate({ body: { oldName, name: dish } }, { onError: (e) => toast('error', errorText(e)) })

  return (
    <Card
      title={t('oldtill.dishes')}
      actions={
        <ExportButton
          fileName={`old-till-${data.day.businessDay}`}
          columns={[
            { header: t('oldtill.column_name'), value: (i: Item) => shown(i) },
            { header: t('oldtill.qty_old'), value: (i) => i.oldQtyMilli / 1000 },
            { header: t('oldtill.qty_new'), value: (i) => i.newQtyMilli / 1000 },
            { header: t('oldtill.old'), kind: 'money', value: (i) => i.oldFils },
            { header: t('oldtill.new'), kind: 'money', value: (i) => i.newFils },
          ]}
          rows={data.items}
        />
      }
    >
      <p role="status" className="mb-3">
        {different.length === 0
          ? t('oldtill.all_agree', { count: data.items.length })
          : t('oldtill.differ', { count: different.length, all: data.items.length })}
      </p>
      <ul className="grid gap-2">
        {different.map((item) => (
          <li key={item.name} className="grid gap-1 rounded-card border border-line p-3">
            <span className="font-semibold" dir="auto">
              {shown(item)}
            </span>
            <span className="text-sm">
              {t('oldtill.old')}: {count(item.oldQtyMilli)}
              {item.oldFils !== null && <> ({format.money(item.oldFils)})</>} · {t('oldtill.new')}:{' '}
              {count(item.newQtyMilli)}
              {item.newQtyMilli !== 0 && <> ({format.money(item.newFils)})</>}
            </span>
            {item.newQtyMilli === 0 &&
              item.oldNames.map((oldName) => (
                <SelectField
                  key={oldName}
                  label={t('oldtill.which', { name: oldName })}
                  value=""
                  onChange={(e) => e.target.value && say(oldName, e.target.value)}
                  options={[
                    { value: '', label: t('oldtill.not_here') },
                    ...dishes.map((d) => ({ value: d.name, label: shown(d) })),
                  ]}
                />
              ))}
            {item.newQtyMilli !== 0 &&
              item.oldNames
                .filter((oldName) => oldName.trim().toLowerCase() !== item.name.toLowerCase())
                .map((oldName) => (
                  <button
                    key={oldName}
                    type="button"
                    className="min-h-11 justify-self-start text-sm underline"
                    onClick={() => say(oldName, null)}
                  >
                    {t('oldtill.unpair', { name: oldName })}
                  </button>
                ))}
          </li>
        ))}
      </ul>
    </Card>
  )
}
