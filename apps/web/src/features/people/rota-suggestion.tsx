import { peopleApi, type RotaSuggestion, type RotaWeek, type SuggestedShift } from '@mubinflow/contracts'
import { useEffect, useState } from 'react'
import { useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, CheckboxField, Dialog, Loading, TextField, useErrorText, useToast } from '@/shared/ui'

const keyOf = (s: SuggestedShift, index: number) => `${index}:${s.day}:${s.from}`

/** Shifts proposed from how busy each hour usually is. Nothing is planned until the person says so. */
export function SuggestionDialog({ data, onClose }: { data: RotaWeek; onClose: () => void }) {
  const t = useT('people')
  const errorText = useErrorText('people')
  const toast = useToast()
  const format = useFormat()
  const localName = useLocalName()
  const [proposal, setProposal] = useState<RotaSuggestion | null>(null)
  const [skipped, setSkipped] = useState<string[]>([])
  const [waiter, setWaiter] = useState('')
  const [cook, setCook] = useState('')
  const ask = useAction(peopleApi.suggestRota)
  const accept = useAction(peopleApi.acceptSuggestion, {
    refreshes: [peopleApi.rotaWeek],
    onDone: (result) => {
      toast('done', t('suggest.planned', { count: result.added }))
      onClose()
    },
  })
  const show = (settings?: { guestsPerWaiter: number; guestsPerCook: number }) =>
    ask.mutate(
      { body: { week: data.weekStart, ...(settings ? { settings } : {}) } },
      {
        onSuccess: (next) => {
          setProposal(next)
          setSkipped([])
          setWaiter(String(next.settings.guestsPerWaiter))
          setCook(String(next.settings.guestsPerCook))
        },
      },
    )
  // The first proposal is made with the numbers used last time.
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once, when the dialog opens
  useEffect(() => show(), [])
  const chosen = (proposal?.shifts ?? []).filter((s, i) => !skipped.includes(keyOf(s, i)))
  const name = (id: string | null) => {
    const person = data.staff.find((s) => s.id === id)
    return person ? localName(person) : t('rota.open')
  }
  const error = ask.error ?? accept.error
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={t('suggest.title')}
      description={t('suggest.intro')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={accept.isPending}
            disabled={chosen.length === 0}
            onClick={() => accept.mutate({ body: { week: data.weekStart, shifts: chosen } })}
          >
            {t('suggest.plan', { count: chosen.length })}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
        <form
          className="grid grid-cols-2 items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            show({ guestsPerWaiter: Number(waiter), guestsPerCook: Number(cook) })
          }}
        >
          <TextField
            label={t('suggest.perWaiter')}
            type="number"
            inputMode="numeric"
            min={4}
            max={60}
            value={waiter}
            onChange={(e) => setWaiter(e.target.value)}
          />
          <TextField
            label={t('suggest.perCook')}
            type="number"
            inputMode="numeric"
            min={4}
            max={100}
            value={cook}
            onChange={(e) => setCook(e.target.value)}
          />
          <Button type="submit" variant="secondary" busy={ask.isPending} className="col-span-2">
            {t('suggest.again')}
          </Button>
        </form>
        {!proposal ? (
          !error && <Loading />
        ) : (
          <>
            <p className="text-ink-soft">
              {proposal.historyWeeks === 0
                ? t('suggest.noHistory')
                : t('suggest.basis', { count: proposal.historyWeeks })}
            </p>
            {proposal.shifts.length === 0 && <p className="font-medium">{t('suggest.nothing')}</p>}
            {proposal.days.map((day) => {
              const shifts = proposal.shifts
                .map((s, i) => ({ s, key: keyOf(s, i) }))
                .filter((x) => x.s.day === day.date)
              if (shifts.length === 0) return null
              return (
                <section key={day.date} className="grid gap-2">
                  <h3 className="font-semibold">
                    {t(`weekday.${new Date(`${day.date}T12:00:00Z`).getUTCDay()}`)} · {format.date(day.date)}
                  </h3>
                  <p className="text-sm text-ink-soft">
                    {t('suggest.peak', { count: day.peakGuests })}
                    {day.bookedGuests > 0 && ` · ${t('suggest.booked', { count: day.bookedGuests })}`}
                  </p>
                  {shifts.map(({ s, key }) => (
                    <CheckboxField
                      key={key}
                      label={`${name(s.staffId)} · ${t(`job.${s.job}`)} · ${s.from}–${s.to}`}
                      checked={!skipped.includes(key)}
                      onChange={(on) => setSkipped(on ? skipped.filter((k) => k !== key) : [...skipped, key])}
                    />
                  ))}
                </section>
              )
            })}
          </>
        )}
      </div>
    </Dialog>
  )
}
