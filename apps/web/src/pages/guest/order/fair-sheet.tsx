import type { FairPlan, FairSplit } from '@mubinflow/contracts'
import { newId, removePerson, sharersOf, toggleSharer } from '@mubinflow/core'
import { useCallback, useEffect, useState } from 'react'
import { api } from './api.ts'
import { problemText, useText } from './text.ts'
import { Button, cx, Problem, Sheet } from './ui.tsx'

const chip = (on: boolean) =>
  cx(
    'min-h-12 rounded-control border px-3 font-semibold',
    on ? 'border-brand bg-brand text-on-brand' : 'border-line',
  )

/** Who is at the table and who had what, and what each one pays. Every phone at the table sees the same. */
export function FairSheet({
  onClose,
  onPay,
  busy,
}: {
  onClose: () => void
  onPay: (personId: string) => void
  busy: boolean
}) {
  const x = useText()
  const [split, setSplit] = useState<FairSplit | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [saving, setSaving] = useState(false)
  const load = useCallback(() => api.fairSplit().then(setSplit, setError), [])
  useEffect(() => {
    load()
    const timer = setInterval(() => !document.hidden && load(), 6000)
    return () => clearInterval(timer)
  }, [load])

  const save = async (plan: FairPlan) => {
    setSaving(true)
    setError(null)
    try {
      setSplit(await api.saveFairSplit(plan))
    } catch (e) {
      setError(e)
    }
    setSaving(false)
  }
  const plan = split?.plan
  const nameOf = (id: string) => {
    const at = plan?.people.findIndex((p) => p.id === id) ?? -1
    return plan?.people[at]?.name || x.t('fair.person', { number: at + 1 })
  }
  const change = (id: string, over: Partial<FairPlan['people'][number]>) =>
    plan && save({ ...plan, people: plan.people.map((p) => (p.id === id ? { ...p, ...over } : p)) })

  return (
    <Sheet title={x.t('fair.title')} onClose={onClose}>
      <div className="grid gap-4">
        <Problem>{error ? problemText(x, error) : null}</Problem>
        {!split || !plan ? (
          <p>{x.t('loading')}</p>
        ) : (
          <>
            <ul className="grid gap-2">
              {plan.people.map((person) => {
                const share = split.shares.find((s) => s.id === person.id)
                const name = nameOf(person.id)
                return (
                  <li
                    key={person.id}
                    aria-label={name}
                    className="grid gap-2 rounded-card border border-line p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{name}</span>
                      <Button
                        look="quiet"
                        disabled={saving || plan.people.length < 2}
                        onClick={() => save(removePerson(plan, person.id))}
                      >
                        {x.t('fair.remove')}
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(['drinks', 'child'] as const).map((what) => (
                        <button
                          key={what}
                          type="button"
                          aria-pressed={person[what]}
                          disabled={saving}
                          className={chip(person[what])}
                          onClick={() => change(person.id, { [what]: !person[what] })}
                        >
                          {x.t(`fair.${what}`)}
                        </button>
                      ))}
                    </div>
                    {share && share.paidFils > 0 && (
                      <p>{x.t('fair.paid', { amount: x.money(share.paidFils) })}</p>
                    )}
                    {share && share.dueFils > 0 && (
                      // Saved first: a share is paid as the table agreed it, not as this phone guesses it.
                      <Button disabled={busy || saving || !split.saved} onClick={() => onPay(person.id)}>
                        {x.t('fair.pay', { amount: x.money(share.dueFils) })}
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
            <Button
              look="secondary"
              disabled={saving || plan.people.length >= 30}
              onClick={() =>
                save({
                  ...plan,
                  people: [...plan.people, { id: newId(), name: '', child: false, drinks: false }],
                })
              }
            >
              {x.t('fair.add')}
            </Button>
            {!split.saved && (
              <Button disabled={saving} onClick={() => save(plan)}>
                {x.t('fair.confirm')}
              </Button>
            )}
            <h3 className="font-semibold">{x.t('fair.who_had')}</h3>
            <ul className="grid gap-3">
              {split.lines.map((line) => {
                const rule = { id: line.lineId, amountFils: line.amountFils, alcohol: line.alcohol }
                const sharers = sharersOf(rule, plan.people, plan.sharing[line.lineId])
                return (
                  <li key={line.lineId} aria-label={x.name(line)} className="grid gap-1">
                    <p className="flex justify-between gap-3">
                      <span>
                        <span className="num">{line.qty / 1000} × </span>
                        {x.name(line)}
                      </span>
                      <span className="num">{x.money(line.amountFils)}</span>
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {plan.people
                        .filter((p) => !p.child)
                        .map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            aria-pressed={sharers.includes(p.id)}
                            disabled={saving}
                            className={chip(sharers.includes(p.id))}
                            onClick={() => save(toggleSharer(plan, rule, p.id))}
                          >
                            {nameOf(p.id)}
                          </button>
                        ))}
                    </div>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>
    </Sheet>
  )
}
