import { complaintsApi, type Feedback, guestsApi } from '@mubinflow/contracts'
import { Plus, Settings2, Star } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { ComplaintFigures, ComplaintLine, ComplaintSettingsDialog } from '@/features/guests/complaint'
import { GuestSearch } from '@/features/guests/parts'
import { ReviewAccountPanel } from '@/features/guests/review-account'
import { ReviewReply } from '@/features/guests/review-reply'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  CheckboxField,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Stat,
  Tabs,
  TextArea,
  TextField,
  useErrorText,
} from '@/shared/ui'

export default function FeedbackPage() {
  const t = useT('guests')
  const { can } = useSession()
  const [show, setShow] = useState<'open' | 'all'>('open')
  const [adding, setAdding] = useState(false)
  const [deadlines, setDeadlines] = useState(false)
  const list = useApi(guestsApi.feedback, { query: { show }, live: ['guests'], keepPrevious: true })
  const content = (
    <QueryView query={list}>
      {({ items }) =>
        items.length === 0 ? (
          <EmptyState title={t('feedback.none')} body={t('feedback.none_body')} />
        ) : (
          <ul className="grid gap-3">
            {items.map((f) => (
              <One key={f.id} feedback={f} />
            ))}
          </ul>
        )
      }
    </QueryView>
  )
  return (
    <>
      <PageHeader
        title={t('feedback.title')}
        intro={t('feedback.intro')}
        actions={
          <>
            {can('guests.edit') && (
              <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
                {t('feedback.add')}
              </Button>
            )}
            <ExportButton
              fileName={t('feedback.title')}
              rows={list.data?.items ?? []}
              columns={[
                { header: t('col.last'), kind: 'date', value: (f) => f.at },
                { header: t('col.name'), value: (f) => f.guestName },
                { header: t('feedback.rating'), kind: 'number', value: (f) => f.rating },
                { header: t('feedback.comment'), value: (f) => f.comment, width: 50 },
                { header: t('feedback.answer'), value: (f) => f.handledNote, width: 40 },
                { header: t('feedback.offer'), value: (f) => (f.offerFils ?? 0) / 100 },
              ]}
            />
            <PrintButton />
            {can('guests.block') && (
              <Button
                variant="secondary"
                icon={<Settings2 className="size-4" aria-hidden />}
                onClick={() => setDeadlines(true)}
              >
                {t('complaint.deadlines')}
              </Button>
            )}
          </>
        }
      />
      {list.data && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:max-w-md">
          <Stat label={t('feedback.average')} value={list.data.average ?? '—'} />
          <Stat label={t('feedback.count')} value={list.data.count} />
        </div>
      )}
      <ComplaintFigures />
      <ReviewAccountPanel />
      <Tabs
        value={show}
        onChange={(key) => setShow(key as 'open' | 'all')}
        tabs={[
          { key: 'open', label: t('feedback.open'), content },
          { key: 'all', label: t('feedback.all'), content },
        ]}
      />
      {adding && <Add onClose={() => setAdding(false)} />}
      {deadlines && <ComplaintSettingsDialog onClose={() => setDeadlines(false)} />}
    </>
  )
}

function One({ feedback }: { feedback: Feedback }) {
  const t = useT('guests')
  const format = useFormat()
  const errorText = useErrorText('guests')
  const [note, setNote] = useState('')
  const [offer, setOffer] = useState<number | null>(null)
  const [cost, setCost] = useState<number | null>(null)
  const [askOk, setAskOk] = useState(false)
  const [promise, setPromise] = useState('')
  const { can } = useSession()
  const [open, setOpen] = useState(false)
  const handle = useAction(guestsApi.handleFeedback, {
    refreshes: [guestsApi.feedback, complaintsApi.figures],
    onDone: () => setOpen(false),
  })
  return (
    <li className="grid gap-2 rounded-card border border-line bg-surface p-4">
      <p className="flex flex-wrap items-center gap-2">
        <Badge tone={feedback.rating <= 2 ? 'warn' : 'good'}>
          <Star className="size-3.5" aria-hidden /> {t('feedback.stars', { rating: feedback.rating })}
        </Badge>
        {feedback.guestId ? (
          <Link to={`/guests/${feedback.guestId}`} className="font-semibold hover:underline">
            {feedback.guestName}
          </Link>
        ) : (
          <span className="font-semibold">
            <bdi>{feedback.authorName ?? t('feedback.anonymous')}</bdi>
          </span>
        )}
        <span className="text-sm text-ink-soft">{format.dateTime(feedback.at)}</span>
        {feedback.public && <Badge>{t('reviews.public')}</Badge>}
      </p>
      {feedback.comment && (
        <p dir="auto" className="text-start">
          {feedback.comment}
        </p>
      )}
      <ComplaintLine feedback={feedback} />
      {feedback.offerFils !== null && (
        <p className="text-sm font-medium">
          {t('feedback.offered', { amount: format.money(feedback.offerFils) })}
        </p>
      )}
      {feedback.public ? (
        <ReviewReply feedback={feedback} />
      ) : feedback.handledAt ? (
        <p className="text-sm text-ink-soft">
          {t('feedback.answered', { name: feedback.handledBy ?? '', note: feedback.handledNote ?? '' })}
        </p>
      ) : (
        <div className="print:hidden">
          <Button variant="secondary" onClick={() => setOpen(true)}>
            {t('feedback.answer')}
          </Button>
        </div>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('feedback.answer')}
        footer={
          <Button
            busy={handle.isPending}
            disabled={note.trim().length < 3}
            onClick={() =>
              handle.mutate({
                params: { id: feedback.id },
                body: {
                  note,
                  ...(offer ? { offerFils: offer } : {}),
                  ...(cost === null ? {} : { costFils: cost }),
                  ...(askOk ? { askOk } : {}),
                  ...(promise.trim().length >= 3 ? { promise } : {}),
                },
              })
            }
          >
            {t('common:save')}
          </Button>
        }
      >
        <TextArea label={t('feedback.answer_note')} value={note} onChange={(e) => setNote(e.target.value)} />
        {feedback.complaint && (
          <div className="mt-3 grid gap-1">
            <MoneyField label={t('complaint.other_cost')} value={cost} onChange={setCost} />
            <p className="text-sm text-ink-soft">{t('complaint.other_cost_note')}</p>
          </div>
        )}
        {feedback.guestId && can('guests.promise') && (
          <div className="mt-3">
            <TextField
              label={t('promise.for_next')}
              hint={t('promise.what_hint')}
              value={promise}
              onChange={(e) => setPromise(e.target.value)}
            />
          </div>
        )}
        {feedback.complaint && feedback.canAsk && (
          <div className="mt-3">
            <CheckboxField label={t('complaint.ask_ok')} checked={askOk} onChange={setAskOk} />
          </div>
        )}
        {feedback.guestId && can('guests.credit') && (
          <div className="mt-3 grid gap-1">
            <MoneyField label={t('feedback.offer')} value={offer} onChange={setOffer} />
            <p className="text-sm text-ink-soft">{t('feedback.offer_note')}</p>
          </div>
        )}
        {handle.error && (
          <p className="text-danger" role="alert">
            {errorText(handle.error)}
          </p>
        )}
      </Dialog>
    </li>
  )
}

function Add({ onClose }: { onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const [rating, setRating] = useState('3')
  const [comment, setComment] = useState('')
  const [guest, setGuest] = useState<{ id: string; name: string } | null>(null)
  const add = useAction(guestsApi.addFeedback, { refreshes: [guestsApi.feedback], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('feedback.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={add.isPending}
            onClick={() =>
              add.mutate({
                body: { guestId: guest?.id ?? null, rating: Number(rating), comment: comment || null },
              })
            }
          >
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <SelectField
          label={t('feedback.rating')}
          value={rating}
          onChange={(e) => setRating(e.target.value)}
          options={[5, 4, 3, 2, 1].map((n) => ({
            value: String(n),
            label: t('feedback.stars', { rating: n }),
          }))}
        />
        <TextArea
          label={t('feedback.comment')}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
        {guest ? (
          <p>
            <span className="font-medium">{guest.name}</span>{' '}
            <Button variant="quiet" size="sm" onClick={() => setGuest(null)}>
              {t('common:delete')}
            </Button>
          </p>
        ) : (
          <GuestSearch label={t('feedback.guest')} onPick={setGuest} />
        )}
        {add.error && (
          <p className="text-danger" role="alert">
            {errorText(add.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
