import {
  ChangeInput,
  floorApi,
  type Reservation,
  reservationsApi,
  type StatusAction,
} from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { PayLinkButton } from '@/features/payments/pay-link.tsx'
import { OccasionTasks } from '@/features/reservations/occasion-tasks'
import { ApiError, useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  CheckboxField,
  ChipGroup,
  ConfirmDialog,
  Dialog,
  LinkButton,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { AheadForStaff } from './ahead-staff.tsx'
import { AllergyChips } from './allergy-chips.tsx'
import { CAN_OVERBOOK } from './booking-dialog.tsx'
import { clock, nextAction, StatusBadge, shownName } from './common.tsx'
import { PartySize } from './party-size.tsx'
import { TimePicker } from './times.tsx'

const refreshes = [reservationsApi.day, reservationsApi.availability, reservationsApi.waitQuote]

/** One party: what is known, what can happen next, and changing it. */
export function ReservationDialog({
  reservation: r,
  late,
  onClose,
}: {
  reservation: Reservation
  late: boolean
  onClose: () => void
}) {
  const t = useT('reservations')
  const format = useFormat()
  const errorText = useErrorText('reservations')
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const [tableIds, setTableIds] = useState(r.tableIds)
  const tables = useApi(floorApi.listTables)
  const act = useAction(reservationsApi.setStatus, { refreshes })
  const answer = useAction(reservationsApi.confirmRequest, { refreshes, onDone: onClose })
  const names = r.tableIds.map((id) => tables.data?.find((x) => x.id === id)?.name ?? '').join(', ')
  const [message, setMessage] = useState('')
  const picked = [...tableIds].sort().join() !== [...r.tableIds].sort().join()
  const move = useAction(reservationsApi.change, {
    refreshes,
    onDone: () => toast('done', t('common:saved')),
  })
  const next = nextAction(r)
  // Cancelling or not turning up can cost the guest money, so the host says which it is.
  const [ending, setEnding] = useState<'cancel' | 'no_show' | null>(null)
  // Asked before a booking of another day is seated.
  const [otherDay, setOtherDay] = useState<'seat' | 'arrive' | null>(null)
  const run = (action: StatusAction, waiveFee?: boolean, anyway?: boolean) =>
    act.mutate(
      {
        params: { id: r.id },
        body: {
          action,
          ...(waiveFee ? { waiveFee } : {}),
          ...(anyway ? { anyway } : {}),
          ...(picked && (action === 'seat' || action === 'ready') ? { tableIds } : {}),
          ...(action === 'late' ? { lateMinutes: 15 } : {}),
        },
      },
      {
        onSuccess: onClose,
        onError: (error) => {
          if (error instanceof ApiError && error.code === 'not_today') {
            setOtherDay(action as 'seat' | 'arrive')
          }
        },
      },
    )
  const open = ['waiting', 'ready', 'booked', 'arrived', 'seated'].includes(r.status)
  const button = (
    action: StatusAction,
    variant: 'primary' | 'secondary' | 'quiet' | 'danger' = 'secondary',
  ) => (
    <Button
      key={action}
      size="lg"
      variant={variant}
      disabled={act.isPending}
      onClick={() =>
        // Money is at stake: the host says whose doing it is.
        (r.noShowFeeFils > 0 && (action === 'cancel' || action === 'no_show')) ||
        (r.ahead && action === 'cancel')
          ? setEnding(action)
          : run(action)
      }
    >
      {t(`action.${action}`)}
    </Button>
  )
  if (editing) return <EditDialog reservation={r} onClose={() => setEditing(false)} />
  if (ending) {
    return (
      <Dialog open onClose={() => setEnding(null)} title={t(`action.${ending}`)}>
        <div className="grid gap-3">
          {r.noShowFeeFils > 0 && <p>{t('fee_choice', { amount: format.money(r.noShowFeeFils) })}</p>}
          {r.ahead && <p>{t('ahead.cancel_choice', { amount: format.money(r.aheadFils) })}</p>}
          {r.depositPaidFils > 0 && (
            <p>
              {t('fee_money', {
                paid: format.money(r.depositPaidFils),
                kept: format.money(Math.min(r.noShowFeeFils, r.depositPaidFils)),
                back: format.money(Math.max(0, r.depositPaidFils - r.noShowFeeFils)),
              })}
            </p>
          )}
          <Button size="lg" variant="danger" disabled={act.isPending} onClick={() => run(ending)}>
            {t('fee_keep')}
          </Button>
          <Button size="lg" variant="secondary" disabled={act.isPending} onClick={() => run(ending, true)}>
            {t('fee_waive')}
          </Button>
        </div>
      </Dialog>
    )
  }
  return (
    <Dialog open onClose={onClose} title={shownName(r, t('source.walk_in'))} kind="panel">
      <div className="grid gap-5">
        {r.blocked && (
          <p role="alert" className="rounded-card border-2 border-danger bg-danger-soft p-3 font-semibold">
            {t('blocked_note')}
          </p>
        )}
        {r.allergies.length > 0 && (
          <p className="rounded-card border-2 border-danger bg-danger-soft p-3 font-semibold">
            {t('allergies_of', {
              list: r.allergies.map((a) => t(`ordering:allergen.${a}`)).join(t('list_comma')),
            })}
          </p>
        )}
        {r.confirmBy && (
          <div className="grid gap-2 rounded-card border-2 border-warn p-3" data-testid="to-confirm">
            <p className="font-semibold">{t('request.answer_by', { time: clock(r.confirmBy) })}</p>
            <div className="flex flex-wrap gap-2">
              {([true, false] as const).map((yes) => (
                <Button
                  key={String(yes)}
                  size="lg"
                  variant={yes ? 'primary' : 'secondary'}
                  disabled={answer.isPending}
                  onClick={() => answer.mutate({ params: { id: r.id }, body: { yes } })}
                >
                  {t(yes ? 'request.yes' : 'request.no')}
                </Button>
              ))}
            </div>
            {answer.error && (
              <p role="alert" className="text-danger">
                {errorText(answer.error)}
              </p>
            )}
          </div>
        )}
        {r.blind && <p className="text-warn">{t('request.blind')}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge reservation={r} late={late} />
          <span className="text-lg font-semibold num">
            {format.date(r.at)} {clock(r.at)}
          </span>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
          <Fact label={t('party')} value={t('guests', { count: r.partySize })} />
          <Fact label={t('tables')} value={names || t('no_table')} />
          {r.chosenByGuest && <Fact label={t('chosen_by_guest')} value={t('common:yes')} />}
          {r.minSpendFils > 0 && <Fact label={t('min_spend')} value={format.money(r.minSpendFils)} />}
          {r.aheadFils > 0 && <Fact label={t('ahead.paid_label')} value={format.money(r.aheadFils)} />}
          {r.payBy && <Fact label={t('pay_by')} value={format.time(r.payBy)} />}
          {r.email && <Fact label={t('guest.email')} value={r.email} />}
          {r.phone && (
            <>
              <dt className="text-ink-soft">{t('phone')}</dt>
              <dd>
                <a href={`tel:${r.phone}`} dir="ltr" className="underline">
                  {r.phone}
                </a>
              </dd>
            </>
          )}
          <Fact label={t('source')} value={r.channelName ?? t(`source.${r.source}`)} />
          {r.occasion && <Fact label={t('occasion')} value={t(`occasion.${r.occasion}`)} />}
          {r.highChairs > 0 && <Fact label={t('high_chairs')} value={String(r.highChairs)} />}
          {r.needs.length > 0 && (
            <Fact
              label={t('needs.title')}
              value={r.needs.map((n) => t(`needs.${n}`)).join(t('list_comma'))}
            />
          )}
          {r.seating !== 'any' && <Fact label={t('seating')} value={t(`seating.${r.seating}`)} />}
          {r.smoking && <Fact label={t('smoking')} value={t('common:yes')} />}
          {r.notes && <Fact label={t('notes')} value={r.notes} />}
          {r.depositFils > 0 && <Fact label={t('deposit')} value={format.money(r.depositFils)} />}
          {(r.depositFils > 0 || r.depositPaidFils > 0) && (
            <Fact label={t('deposit_paid')} value={format.money(r.depositPaidFils)} />
          )}
          {r.noShowFeeFils > 0 && <Fact label={t('no_show_fee')} value={format.money(r.noShowFeeFils)} />}
          {r.overbooked && <Fact label={t('overbooked')} value={t('common:yes')} />}
          {r.quotedMinutes !== null && (
            <Fact label={t('was_told')} value={t('minutes', { count: r.quotedMinutes })} />
          )}
        </dl>
        {r.ahead && open && <AheadForStaff reservation={r} />}
        {r.occasion && open && <OccasionTasks id={r.id} />}
        {open && tables.data && (
          <div className="grid gap-2">
            <ChipGroup
              label={t('table_for_party')}
              value={tableIds}
              onChange={setTableIds}
              options={tables.data.map((x) => ({ value: x.id, label: x.name }))}
            />
            {picked && r.status !== 'waiting' && (
              <>
                <TextField
                  label={t('message_to_guest')}
                  maxLength={300}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
                <Button
                  variant="secondary"
                  busy={move.isPending}
                  onClick={() =>
                    move.mutate({
                      params: { id: r.id },
                      body: { tableIds, ...(message.trim() ? { message: message.trim() } : {}) },
                    })
                  }
                >
                  {t('move_here')}
                </Button>
              </>
            )}
          </div>
        )}
        {(act.error || move.error) && (
          <p role="alert" className="text-danger">
            {errorText(act.error ?? move.error)}
          </p>
        )}
        {r.status === 'booked' && r.depositPaidFils < r.depositFils && <AskForDeposit reservation={r} />}
        <div className="grid gap-2">
          {next && button(next, 'primary')}
          {(r.status === 'booked' || r.status === 'waiting') && button('seat')}
          {r.status === 'booked' && button('late')}
          {open && (
            <Button size="lg" variant="secondary" onClick={() => setEditing(true)}>
              {t('edit')}
            </Button>
          )}
          {(r.status === 'booked' || r.status === 'ready') && button('no_show', 'quiet')}
          {open && r.status !== 'seated' && button('cancel', 'danger')}
          {(r.status === 'cancelled' || r.status === 'no_show') && button('restore')}
          {(r.status === 'seated' || r.status === 'arrived') && button('unseat', 'quiet')}
        </div>
        <ConfirmDialog
          open={otherDay !== null}
          onClose={() => setOtherDay(null)}
          onConfirm={() => otherDay && run(otherDay, false, true)}
          title={t('other_day.title')}
          body={t('other_day.body', { date: format.date(r.at) })}
          action={t('other_day.yes')}
          busy={act.isPending}
        />
      </div>
    </Dialog>
  )
}

/** The deposit is paid on the guest's own page, by the link, or here at the till. */
function AskForDeposit({ reservation: r }: { reservation: Reservation }) {
  const t = useT('reservations')
  const toast = useToast()
  const { can } = useSession()
  const link = useApi(reservationsApi.guestLink, { params: { id: r.id } })
  const till = `/pos/deposits?reservation=${r.id}&name=${encodeURIComponent(r.name)}`
  return (
    <div className="grid gap-2">
      {link.data && (
        <>
          <Button
            size="lg"
            variant="secondary"
            onClick={() => {
              void navigator.clipboard?.writeText(link.data.url)
              toast('done', t('link_copied'))
            }}
          >
            {t('copy_link')}
          </Button>
          <p className="break-all text-sm text-ink-soft" dir="ltr" data-testid="guest-link">
            {link.data.url}
          </p>
        </>
      )}
      {can('payments.take') && (
        <PayLinkButton
          target={{ purpose: 'deposit', referenceId: r.id, amountFils: r.depositFils - r.depositPaidFils }}
        />
      )}
      <LinkButton to={till} size="lg" variant="secondary">
        {t('deposit_at_till')}
      </LinkButton>
    </div>
  )
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <>
    <dt className="text-ink-soft">{label}</dt>
    <dd className="font-medium">
      <bdi>{value}</bdi>
    </dd>
  </>
)

function EditDialog({ reservation: r, onClose }: { reservation: Reservation; onClose: () => void }) {
  const t = useT('reservations')
  const errorText = useErrorText('reservations')
  const [party, setParty] = useState(r.partySize)
  const [day, setDay] = useState(r.businessDay)
  const [time, setTime] = useState(clock(r.at))
  const [name, setName] = useState(r.name)
  const [phone, setPhone] = useState(r.phone ?? '')
  const [notes, setNotes] = useState(r.notes ?? '')
  const [allergies, setAllergies] = useState(r.allergies)
  const [allergyConsent, setAllergyConsent] = useState(r.allergyConsent)
  const [problem, setProblem] = useState<string>()
  const [message, setMessage] = useState('')
  const save = useAction(reservationsApi.change, { refreshes, onDone: onClose })
  const force = useAction(reservationsApi.overbook, { refreshes, onDone: onClose })
  const movable = r.status === 'booked'
  const changes = () => {
    const body = ChangeInput.safeParse({
      partySize: party,
      name,
      phone: phone.trim() || null,
      notes: notes || null,
      allergies,
      ...(allergies.length > 0 && allergyConsent ? { allergyConsent } : {}),
      ...(message.trim() ? { message: message.trim() } : {}),
      ...(movable && (day !== r.businessDay || time !== clock(r.at)) ? { date: day, time } : {}),
    })
    setProblem(body.success ? undefined : t('check.phone'))
    return body.success ? body.data : null
  }
  const full = save.error && CAN_OVERBOOK.includes(save.error.code)
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('edit_of', { name: r.name })}
      kind="panel"
      footer={
        <>
          {full && (
            <Button
              variant="secondary"
              size="lg"
              busy={force.isPending}
              onClick={() => {
                const change = changes()
                if (change) force.mutate({ body: { reservationId: r.id, change } })
              }}
            >
              {t('book_anyway')}
            </Button>
          )}
          <Button
            size="lg"
            busy={save.isPending}
            onClick={() => {
              const body = changes()
              if (body) save.mutate({ params: { id: r.id }, body })
            }}
          >
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <PartySize value={party} onChange={setParty} />
        {movable && (
          <>
            <TextField
              label={t('date')}
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value || day)}
            />
            <TimePicker date={day} partySize={party} ignore={r.id} value={time} onChange={setTime} />
          </>
        )}
        <TextField label={t('name')} value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t('phone')}
          type="tel"
          dir="ltr"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <AllergyChips legend={t('allergies')} value={allergies} onChange={setAllergies} />
        {allergies.length > 0 && (
          <CheckboxField label={t('allergy_keep')} checked={allergyConsent} onChange={setAllergyConsent} />
        )}
        <TextArea label={t('notes')} value={notes} onChange={(e) => setNotes(e.target.value)} />
        <TextField
          label={t('message_to_guest')}
          maxLength={300}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
        {(problem || save.error || force.error) && (
          <p role="alert" className="text-danger">
            {problem ?? errorText(force.error ?? save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
