import { type GuestProfile, guestsApi, type LoyaltyState } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  Dialog,
  QueryView,
  SelectField,
  Stat,
  Table,
  TextField,
  useErrorText,
} from '@/shared/ui'

export function Loyalty({ guest }: { guest: GuestProfile }) {
  const t = useT('guests')
  const format = useFormat()
  const localName = useLocalName()
  const { can } = useSession()
  const [correcting, setCorrecting] = useState(false)
  const loyalty = useApi(guestsApi.loyalty, { params: { id: guest.id }, live: ['guests'] })
  const credit = useApi(guestsApi.listValue, { query: { guestId: guest.id }, enabled: can('guests.credit') })
  return (
    <QueryView query={loyalty}>
      {({ state, history }) => (
        <div className="grid gap-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label={t('points.balance')}
              value={state.points}
              note={format.money(state.pointsValueFils)}
            />
            {state.cashbackFils > 0 && (
              <Stat label={t('points.cashback')} value={format.money(state.cashbackFils)} />
            )}
            {state.tier && <Stat label={t('points.tier')} value={localName(state.tier)} />}
            {state.stamps.map((s) => (
              <Stat
                key={s.rewardId}
                label={localName(s)}
                value={t('points.stamps', { have: s.have, need: s.need })}
              />
            ))}
          </div>
          {state.birthdayToday && (
            <p>
              <Badge tone="info">{t('points.birthday')}</Badge>
            </p>
          )}
          {state.rewards.some((r) => r.available) && (
            <Card title={t('points.ready')}>
              <ul className="flex flex-wrap gap-2">
                {state.rewards
                  .filter((r) => r.available)
                  .map((r) => (
                    <li key={r.rewardId}>
                      <Badge tone="good">{localName(r)}</Badge>
                    </li>
                  ))}
              </ul>
            </Card>
          )}
          <Card
            title={t('points.history')}
            actions={
              can('guests.loyalty') && (
                <Button variant="secondary" size="sm" onClick={() => setCorrecting(true)}>
                  {t('points.correct')}
                </Button>
              )
            }
          >
            {history.length === 0 ? (
              <p className="text-ink-soft">{t('points.none')}</p>
            ) : (
              <Table
                caption={t('points.history')}
                rows={history}
                rowKey={(e) => e.id}
                columns={[
                  { key: 'at', header: t('col.last'), cell: (e) => format.date(e.at) },
                  {
                    key: 'kind',
                    header: t('points.which'),
                    cell: (e) => (
                      <>
                        {t(`points.kind.${e.kind}`)}
                        {e.reason && <span className="block text-sm text-ink-soft">{e.reason}</span>}
                      </>
                    ),
                  },
                  {
                    key: 'card',
                    header: t('loyalty.rewards'),
                    optional: true,
                    cell: (e) => e.card ?? t('loyalty.points'),
                  },
                  {
                    key: 'amount',
                    header: t('points.amount'),
                    align: 'end',
                    cell: (e) => <bdi dir="ltr">{e.amount > 0 ? `+${e.amount}` : e.amount}</bdi>,
                  },
                ]}
              />
            )}
          </Card>
          {credit.data && credit.data.length > 0 && (
            <Card title={t('credit.title')}>
              <ul>
                {credit.data.map((a) => (
                  <li
                    key={a.id}
                    className="flex justify-between gap-3 border-b border-line py-2 last:border-0"
                  >
                    <span>
                      {t(`credit.kind.${a.kind}`)} {a.label && `· ${a.label}`}
                    </span>
                    <span className="num font-medium">
                      {a.kind === 'pass'
                        ? t('credit.uses_left', { count: a.balance })
                        : format.money(a.balance)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {correcting && <Correct guestId={guest.id} state={state} onClose={() => setCorrecting(false)} />}
        </div>
      )}
    </QueryView>
  )
}

function Correct({ guestId, state, onClose }: { guestId: string; state: LoyaltyState; onClose: () => void }) {
  const t = useT('guests')
  const localName = useLocalName()
  const errorText = useErrorText('guests')
  const [card, setCard] = useState('')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const save = useAction(guestsApi.adjustLoyalty, { refreshes: [guestsApi.loyalty], onDone: onClose })
  const n = Number(amount)
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('points.correct')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={save.isPending}
            disabled={!Number.isInteger(n) || n === 0 || reason.trim().length < 3}
            onClick={() =>
              save.mutate({ params: { id: guestId }, body: { rewardId: card || null, amount: n, reason } })
            }
          >
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <SelectField
          label={t('points.which')}
          value={card}
          onChange={(e) => setCard(e.target.value)}
          options={[
            { value: '', label: t('loyalty.points') },
            ...state.stamps.map((s) => ({ value: s.rewardId, label: localName(s) })),
          ]}
        />
        <TextField
          label={t('points.amount')}
          hint={t('points.amount_hint')}
          dir="ltr"
          inputMode="numeric"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^\d-]/g, ''))}
        />
        <TextField label={t('points.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
        {save.error && (
          <p className="text-danger" role="alert">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
