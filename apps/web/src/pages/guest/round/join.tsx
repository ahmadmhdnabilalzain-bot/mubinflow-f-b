import { type RoundItem, type RoundJoin, roundApi } from '@mubinflow/contracts'
import { Minus, Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { sendingDone, sendingKey } from '@/shared/lib/sending-key.ts'
import { BrandArea, Button, EmptyState, Loading, SelectField, TextField, useErrorText } from '@/shared/ui'
import { Choice } from './choice.tsx'
import { useClock } from './when.ts'

export function Join({ branchId, token, pick }: { branchId: string; token: string; pick: string | null }) {
  const t = useT('ordering')
  const clock = useClock()
  const [sent, setSent] = useState(pick)
  const round = useApi(roundApi.join, {
    params: { branchId, token },
    query: sent ? { pick: sent } : {},
    every: 5_000,
  })
  if (round.error) return <EmptyState title={t('round.closed_page')} />
  if (!round.data) return <Loading />
  const r = round.data
  return (
    <BrandArea brand={r.brand}>
      <div className="grid gap-3">
        <h1 className="text-2xl font-semibold">{t('round.by', { name: r.hostName })}</h1>
        <p>{t('round.until', { time: clock(r.closesAt), pickup: clock(r.pickupAt) })}</p>
        {r.mine ? (
          <section className="grid gap-2" aria-label={t('round.mine')}>
            <h2 className="font-semibold">{t('round.mine')}</h2>
            <Choice pick={r.mine} />
          </section>
        ) : r.open ? (
          <Form branchId={branchId} token={token} round={r} onSent={setSent} />
        ) : (
          <EmptyState title={t('round.over')} />
        )}
      </div>
    </BrandArea>
  )
}

/** What has to be chosen is chosen already, as the menu has it. */
const usual = (item: RoundItem) =>
  item.groups.flatMap((g) => {
    if (g.min === 0) return []
    const first = g.options.find((o) => o.isDefault) ?? g.options[0]
    return first ? [first.id] : []
  })

function Form({
  branchId,
  token,
  round,
  onSent,
}: {
  branchId: string
  token: string
  round: RoundJoin
  onSent: (pick: string) => void
}) {
  const t = useT('ordering')
  const { lang } = useI18n()
  const format = useFormat()
  const errorText = useErrorText('ordering')
  const [name, setName] = useState('')
  const [chosen, setChosen] = useState<Record<string, { qty: number; options: string[] }>>({})
  const [problem, setProblem] = useState('')
  const choose = useAction(roundApi.choose, { refreshes: [roundApi.join] })
  const called = (x: { name: string; nameAr: string | null }) => (lang === 'ar' && x.nameAr) || x.name
  const lines = Object.entries(chosen).flatMap(([menuItemId, c]) =>
    c.qty > 0 ? [{ menuItemId, qty: c.qty, options: c.options }] : [],
  )
  const total = lines.reduce((sum, line) => {
    const item = round.items.find((i) => i.id === line.menuItemId)
    const extras = item?.groups.flatMap((g) => g.options).filter((o) => line.options.includes(o.id)) ?? []
    return sum + line.qty * ((item?.priceFils ?? 0) + extras.reduce((s, o) => s + o.priceFils, 0))
  }, 0)
  const change = (item: RoundItem, by: number) =>
    setChosen((now) => {
      const before = now[item.id] ?? { qty: 0, options: usual(item) }
      return { ...now, [item.id]: { ...before, qty: Math.max(0, Math.min(20, before.qty + by)) } }
    })
  const swap = (id: string, among: string[], picked: string) =>
    setChosen((now) => {
      const before = now[id]
      if (!before) return now
      const rest = before.options.filter((o) => !among.includes(o))
      return { ...now, [id]: { ...before, options: picked ? [...rest, picked] : rest } }
    })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (lines.length === 0 || name.trim().length < 2) return
    setProblem('')
    const mine = { name, lines }
    const sending = `round-pick:${token}`
    const requestId = sendingKey(sending, mine)
    choose.mutate(
      { params: { branchId, token }, body: { requestId, ...mine } },
      {
        onSuccess: (r) => {
          sendingDone(sending)
          if (r.payUrl) window.location.assign(r.payUrl)
          else onSent(requestId)
        },
        onError: (err) => setProblem(errorText(err)),
      },
    )
  }
  return (
    <form onSubmit={submit} className="grid gap-3">
      <TextField
        label={t('round.your_name')}
        required
        maxLength={30}
        autoComplete="name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <h2 className="text-lg font-semibold">{t('round.choose')}</h2>
      {round.items.map((item) => {
        const mine = chosen[item.id]
        const qty = mine?.qty ?? 0
        return (
          <div key={item.id} className="grid gap-2 rounded-card border border-line bg-surface p-3">
            <div className="flex items-center justify-between gap-3">
              <span className="grid">
                <bdi className="font-medium">{called(item)}</bdi>
                <span className="text-sm text-ink-soft num">{format.money(item.priceFils)}</span>
              </span>
              <span className="flex items-center gap-2">
                {qty > 0 && (
                  <>
                    <Button
                      variant="secondary"
                      size="lg"
                      aria-label={`${t('round.less')}: ${called(item)}`}
                      onClick={() => change(item, -1)}
                    >
                      <Minus aria-hidden className="size-5" />
                    </Button>
                    <output className="min-w-6 text-center font-bold num">{qty}</output>
                  </>
                )}
                <Button
                  variant="secondary"
                  size="lg"
                  aria-label={`${t('round.add')}: ${called(item)}`}
                  onClick={() => change(item, 1)}
                >
                  <Plus aria-hidden className="size-5" />
                </Button>
              </span>
            </div>
            {mine &&
              qty > 0 &&
              item.groups.map((group) => {
                const among = group.options.map((o) => o.id)
                return (
                  <SelectField
                    key={group.id}
                    label={`${called(item)}: ${called(group)}`}
                    value={mine.options.find((o) => among.includes(o)) ?? ''}
                    onChange={(e) => swap(item.id, among, e.target.value)}
                    options={[
                      ...(group.min === 0 ? [{ value: '', label: '—' }] : []),
                      ...group.options.map((o) => ({
                        value: o.id,
                        label: o.priceFils ? `${called(o)} +${format.money(o.priceFils)}` : called(o),
                      })),
                    ]}
                  />
                )
              })}
          </div>
        )
      })}
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      <Button
        type="submit"
        size="lg"
        busy={choose.isPending}
        disabled={lines.length === 0 || name.trim().length < 2}
      >
        {round.pays === 'each' ? t('round.send_each', { amount: format.money(total) }) : t('round.send_host')}
      </Button>
    </form>
  )
}
