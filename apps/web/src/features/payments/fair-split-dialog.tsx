import { type FairPlan, type FairSplit, fairSplitApi } from '@mubinflow/contracts'
import { newId, removePerson, sharersOf, toggleSharer } from '@mubinflow/core'
import { Chip } from '@/features/ordering/choice-chip.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Dialog, QueryView, useErrorText, useToast } from '@/shared/ui'

/** Who is at the table and who had what. The cashier takes one person's share at a time. */
export function FairSplitDialog({
  checkId,
  onTake,
  onClose,
}: {
  checkId: string
  onTake: (personId: string, dueFils: number) => void
  onClose: () => void
}) {
  const t = useT('payments')
  const format = useFormat()
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const query = useApi(fairSplitApi.read, { params: { id: checkId }, live: ['ordering'] })
  const save = useAction(fairSplitApi.save, { refreshes: [fairSplitApi.read] })
  const onError = (e: unknown) => toast('error', errorText(e))
  const keep = (plan: FairPlan) => save.mutate({ params: { id: checkId }, body: plan }, { onError })

  const body = (split: FairSplit) => {
    const { plan } = split
    const nameOf = (id: string) => {
      const at = plan.people.findIndex((p) => p.id === id)
      return plan.people[at]?.name || t('fair.person', { number: at + 1 })
    }
    const change = (id: string, over: Partial<FairPlan['people'][number]>) =>
      keep({ ...plan, people: plan.people.map((p) => (p.id === id ? { ...p, ...over } : p)) })
    return (
      <div className="grid gap-4">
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
                <div className="flex flex-wrap items-center gap-2">
                  <span className="me-auto font-semibold">{name}</span>
                  {(['drinks', 'child'] as const).map((what) => (
                    <Chip
                      key={what}
                      on={person[what]}
                      disabled={save.isPending}
                      onClick={() => change(person.id, { [what]: !person[what] })}
                    >
                      {t(`fair.${what}`)}
                    </Chip>
                  ))}
                  <Button
                    size="lg"
                    variant="quiet"
                    disabled={save.isPending || plan.people.length < 2}
                    onClick={() => keep(removePerson(plan, person.id))}
                  >
                    {t('fair.remove')}
                  </Button>
                </div>
                {share && share.paidFils > 0 && (
                  <p>{t('fair.paid', { amount: format.money(share.paidFils) })}</p>
                )}
                {share && share.dueFils > 0 && (
                  <Button
                    size="lg"
                    disabled={save.isPending || !split.saved}
                    onClick={() => onTake(person.id, share.dueFils)}
                  >
                    {t('fair.take', { amount: format.money(share.dueFils) })}
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button
            size="lg"
            variant="secondary"
            disabled={save.isPending || plan.people.length >= 30}
            onClick={() =>
              keep({
                ...plan,
                people: [...plan.people, { id: newId(), name: '', child: false, drinks: false }],
              })
            }
          >
            {t('fair.add')}
          </Button>
          {!split.saved && (
            <Button size="lg" busy={save.isPending} onClick={() => keep(plan)}>
              {t('fair.confirm')}
            </Button>
          )}
        </div>
        <h3 className="font-semibold">{t('fair.who_had')}</h3>
        <ul className="grid gap-3">
          {split.lines.map((line) => {
            const rule = { id: line.lineId, amountFils: line.amountFils, alcohol: line.alcohol }
            const sharers = sharersOf(rule, plan.people, plan.sharing[line.lineId])
            return (
              <li key={line.lineId} aria-label={localName(line)} className="grid gap-1">
                <p className="flex justify-between gap-3">
                  <span>
                    <span className="num">{line.qty / 1000} × </span>
                    {localName(line)}
                  </span>
                  <span className="num">{format.money(line.amountFils)}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {plan.people
                    .filter((p) => !p.child)
                    .map((p) => (
                      <Chip
                        key={p.id}
                        on={sharers.includes(p.id)}
                        disabled={save.isPending}
                        onClick={() => keep(toggleSharer(plan, rule, p.id))}
                      >
                        {nameOf(p.id)}
                      </Chip>
                    ))}
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    )
  }

  return (
    <Dialog open onClose={onClose} title={t('fair.title')}>
      <QueryView query={query}>{body}</QueryView>
    </Dialog>
  )
}
