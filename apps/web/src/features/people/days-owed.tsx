import { peopleApi, type SubstituteDay } from '@mubinflow/contracts'
import { useState } from 'react'
import { today } from '@/features/people/common'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  EmptyState,
  ExportButton,
  PrintButton,
  QueryView,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Rest days and holidays worked that are repaid with a day off, and whether it was given. */
export function DaysOwed() {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const days = useApi(peopleApi.substituteDays, { live: ['people.leave'] })
  return (
    <QueryView query={days}>
      {(all) => {
        const owed = all.filter((d) => !d.givenOn)
        return (
          <div className="grid gap-4">
            <p className="text-sm text-ink-soft">{t('owed.hint')}</p>
            <div className="flex justify-end gap-2">
              <ExportButton
                fileName={t('owed.tab')}
                rows={all}
                columns={[
                  { header: t('staff.name'), value: (d) => localName(d) },
                  { header: t('owed.worked'), value: (d) => format.date(d.workedOn) },
                  { header: t('owed.reason'), value: (d) => t(`owed.${d.reason}`) },
                  { header: t('owed.given'), value: (d) => (d.givenOn ? format.date(d.givenOn) : '') },
                ]}
              />
              <PrintButton />
            </div>
            {owed.length === 0 ? (
              <EmptyState title={t('owed.none')} body={t('owed.none_body')} />
            ) : (
              <ul className="grid gap-3">
                {owed.map((d) => (
                  <Owed key={`${d.staffId}/${d.workedOn}`} day={d} />
                ))}
              </ul>
            )}
          </div>
        )
      }}
    </QueryView>
  )
}

function Owed({ day }: { day: SubstituteDay }) {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('people')
  const [givenOn, setGivenOn] = useState(today)
  const give = useAction(peopleApi.giveSubstituteDay, { refreshes: [peopleApi.substituteDays] })
  return (
    <li className="flex flex-wrap items-end gap-3 border-b border-line pb-3">
      <span className="flex-1">
        <strong>{localName(day)}</strong> · {format.date(day.workedOn)} · {t(`owed.${day.reason}`)}
      </span>
      <TextField
        label={t('owed.given_on')}
        type="date"
        min={day.workedOn}
        value={givenOn}
        onChange={(e) => setGivenOn(e.target.value)}
      />
      <Button
        busy={give.isPending}
        disabled={givenOn <= day.workedOn}
        onClick={() =>
          give.mutate(
            { body: { staffId: day.staffId, workedOn: day.workedOn, givenOn } },
            { onError: (e) => toast('error', errorText(e)) },
          )
        }
      >
        {t('owed.record')}
      </Button>
    </li>
  )
}
