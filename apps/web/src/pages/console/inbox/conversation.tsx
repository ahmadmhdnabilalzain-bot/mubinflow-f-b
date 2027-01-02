import { inboxApi, type Message, type ThreadDetail } from '@mubinflow/contracts'
import { ArrowLeft, PhoneCall, PhoneMissed } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSession } from '@/entities/session'
import { CallerFacts } from '@/features/inbox/caller-facts'
import { LIVE, Phone, useDelivery, useWhen } from '@/features/inbox/common'
import { KeepFeedback } from '@/features/inbox/keep-feedback'
import { fileUrl, useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { Button, IconButton, QueryView, SelectField, TextArea, useErrorText, useToast } from '@/shared/ui'

const refreshes = [inboxApi.thread, inboxApi.threads, inboxApi.unread]

export function Conversation({ id, onBack }: { id: string; onBack: () => void }) {
  const detail = useApi(inboxApi.thread, { params: { id }, live: LIVE })
  const { mutate: markRead } = useAction(inboxApi.markRead, { refreshes })
  const unread = detail.data?.thread.unread ?? 0
  // Opening it is reading it.
  useEffect(() => {
    if (unread > 0) markRead({ params: { id } })
  }, [unread, id, markRead])
  return <QueryView query={detail}>{(data) => <Loaded detail={data} onBack={onBack} />}</QueryView>
}

function Loaded({ detail, onBack }: { detail: ThreadDetail; onBack: () => void }) {
  const t = useT('inbox')
  const { can } = useSession()
  const { thread, messages, caller } = detail
  const list = useRef<HTMLUListElement>(null)
  const count = messages.length
  useEffect(() => {
    // Only the list scrolls to the newest; the page stays where it is.
    if (count) list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [count])
  const [about, setAbout] = useState(false)
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[1fr_19rem]">
      <section
        aria-labelledby="who"
        className="grid min-w-0 gap-3 rounded-card border border-line bg-surface p-3"
      >
        <header className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
          <IconButton label={t('back')} className="lg:hidden" onClick={onBack}>
            <ArrowLeft className="size-5 rtl:-scale-x-100" aria-hidden />
          </IconButton>
          <div className="min-w-0 flex-1">
            <h2 id="who" className="truncate text-lg font-semibold">
              <bdi>{caller.name ?? t('unknown_caller')}</bdi>
            </h2>
            <a href={`tel:${thread.phone}`} className="text-sm text-brand underline">
              <Phone number={thread.phone} />
            </a>
          </div>
          <Button
            variant="quiet"
            size="sm"
            className="xl:hidden"
            aria-expanded={about}
            onClick={() => setAbout(!about)}
          >
            {t('about_guest')}
          </Button>
          {can('inbox.reply') && <Handling detail={detail} />}
        </header>
        {about && (
          <div className="border-b border-line pb-3 xl:hidden">
            <CallerFacts caller={caller} />
          </div>
        )}
        {/* A long conversation scrolls, so the keyboard must be able to reach it. */}
        <ul
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area must take the keyboard
          tabIndex={0}
          ref={list}
          className="grid max-h-[55dvh] grid-cols-[minmax(0,1fr)] content-start gap-2 overflow-y-auto"
          aria-label={t('messages')}
        >
          {messages.length === 0 && <li className="py-6 text-center text-ink-soft">{t('no_messages')}</li>}
          {messages.map((m) => (
            <Bubble key={m.id} message={m} guestId={thread.guestId} />
          ))}
        </ul>
        {can('inbox.reply') && <Composer detail={detail} />}
      </section>
      <aside
        aria-label={t('about_guest')}
        className="hidden rounded-card border border-line bg-surface p-3 xl:block"
      >
        <CallerFacts caller={caller} />
      </aside>
    </div>
  )
}

/** Who takes care of it, and whether it is finished or put off. */
function Handling({ detail }: { detail: ThreadDetail }) {
  const t = useT('inbox')
  const localName = useLocalName()
  const errorText = useErrorText('inbox')
  const toast = useToast()
  const { thread } = detail
  const people = useApi(inboxApi.colleagues)
  const handle = useAction(inboxApi.handle, { refreshes })
  const run = (body: Parameters<typeof handle.mutate>[0]['body']) =>
    handle.mutate(
      { params: { id: thread.id }, body },
      { onError: (error) => toast('error', errorText(error)) },
    )
  const later = (kind: string) => {
    const uae = new Date(Date.now() + 4 * 3_600_000)
    const day = uae.toISOString().slice(0, 10)
    const tomorrow = new Date(uae.getTime() + 86_400_000).toISOString().slice(0, 10)
    const until =
      kind === 'hour'
        ? new Date(Date.now() + 3_600_000).toISOString()
        : kind === 'evening'
          ? `${uae.getUTCHours() < 18 ? day : tomorrow}T18:00:00+04:00`
          : `${tomorrow}T10:00:00+04:00`
    run({ action: 'snooze', until })
  }
  return (
    <div className="flex w-full flex-wrap items-end gap-2">
      <SelectField
        label={t('taken_by')}
        hideLabel
        className="min-w-40 flex-1"
        value={thread.assigneeId ?? ''}
        onChange={(e) => run({ action: 'assign', userId: e.target.value || null })}
        placeholder={t('nobody')}
        options={(people.data ?? []).map((p) => ({ value: p.id, label: localName(p) }))}
      />
      <SelectField
        label={t('put_off')}
        hideLabel
        className="min-w-32 flex-1"
        value=""
        onChange={(e) => e.target.value && later(e.target.value)}
        placeholder={thread.snoozedUntil ? t('put_off_set') : t('put_off')}
        options={['hour', 'evening', 'tomorrow'].map((k) => ({ value: k, label: t(`later.${k}`) }))}
      />
      {thread.done || thread.snoozedUntil ? (
        <Button variant="secondary" onClick={() => run({ action: 'reopen' })}>
          {t('reopen')}
        </Button>
      ) : (
        <Button variant="secondary" onClick={() => run({ action: 'done' })}>
          {t('done')}
        </Button>
      )}
    </div>
  )
}

function Bubble({ message: m, guestId }: { message: Message; guestId: string | null }) {
  const t = useT('inbox')
  const when = useWhen()
  const delivery = useDelivery()
  const { lang } = useI18n()
  const errorText = useErrorText('inbox')
  const toast = useToast()
  const { can } = useSession()
  const retry = useAction(inboxApi.retry, { refreshes })
  if (m.channel === 'call') {
    const Icon = m.status === 'missed' ? PhoneMissed : PhoneCall
    return (
      <li className="flex flex-wrap items-center justify-center gap-2 py-1 text-sm text-ink-soft">
        <Icon className={cx('size-4', m.status === 'missed' && 'text-warn')} aria-hidden />
        <span>{t(`call.${m.status}`)}</span>
        {m.durationSeconds !== null && <span>{t('seconds', { count: m.durationSeconds })}</span>}
        <span>{when(m.at)}</span>
        {m.recordingUrl && (
          <a href={m.recordingUrl} target="_blank" rel="noreferrer" className="text-brand underline">
            {t('recording')}
          </a>
        )}
      </li>
    )
  }
  const state = delivery(m)
  const failed = m.status === 'failed'
  return (
    <li
      data-direction={m.direction}
      className={cx(
        'max-w-[85%] rounded-card px-3 py-2',
        m.direction === 'in' && 'justify-self-start bg-sunken',
        m.direction === 'out' && 'justify-self-end bg-brand-soft',
        m.direction === 'note' && 'justify-self-end border border-dashed border-warn bg-warn-soft',
      )}
    >
      {m.direction === 'note' && <p className="text-xs font-semibold text-warn">{t('note_only_staff')}</p>}
      {m.fileId && m.fileMime?.startsWith('image/') && (
        <a href={fileUrl(m.fileId)} target="_blank" rel="noreferrer">
          <img src={fileUrl(m.fileId, 400)} alt={t('picture')} className="mb-1 max-h-64 rounded-control" />
        </a>
      )}
      {m.fileId && !m.fileMime?.startsWith('image/') && (
        <a href={fileUrl(m.fileId)} className="block text-brand underline">
          {t('a_file')}
        </a>
      )}
      {m.kind !== 'text' && m.direction === 'out' && m.kind !== 'auto' && (
        <p className="text-xs font-semibold text-ink-soft">{t(`kind.${m.kind}`)}</p>
      )}
      <p className="wrap-anywhere whitespace-pre-wrap" dir="auto">
        {m.body || (m.direction === 'in' && !m.fileId ? t(`kind_in.${m.kind}`) : '')}
      </p>
      <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-ink-soft">
        <span>{when(m.at)}</span>
        {m.channel === 'sms' && <span>{t('by_sms')}</span>}
        {m.by && <span>{m.by}</span>}
        {m.kind === 'auto' && <span>{t('automatic')}</span>}
        {state && <span className={cx(failed && 'font-semibold text-warn')}>{state}</span>}
      </p>
      {m.direction === 'in' && m.body && can('guests.edit') && (
        <KeepFeedback text={m.body} guestId={guestId} />
      )}
      {failed && can('inbox.reply') && !['sign_in_code', 'campaign', 'supplier_order'].includes(m.kind) && (
        <Button
          variant="secondary"
          size="sm"
          busy={retry.isPending}
          onClick={() =>
            retry.mutate({ params: { id: m.id } }, { onError: (error) => toast('error', errorText(error)) })
          }
        >
          {t('send_again')}
        </Button>
      )}
      <span className="sr-only" lang={lang}>
        {t(`from.${m.direction}`)}
      </span>
    </li>
  )
}

function Composer({ detail }: { detail: ThreadDetail }) {
  const t = useT('inbox')
  const { lang } = useI18n()
  const localName = useLocalName()
  const errorText = useErrorText('inbox')
  const { thread, replyBy, freeUntil, menuUrl, language } = detail
  const when = useWhen()
  const [mode, setMode] = useState<'reply' | 'note'>('reply')
  const [text, setText] = useState('')
  const ready = useApi(inboxApi.replies, { live: LIVE })
  const done = () => setText('')
  const reply = useAction(inboxApi.reply, { refreshes, onDone: done })
  const note = useAction(inboxApi.note, { refreshes, onDone: done })
  const busy = reply.isPending || note.isPending
  const write = mode === 'reply'
  const blocked = write && !replyBy
  const send = () => {
    if (!text.trim() || blocked) return
    if (write) reply.mutate({ params: { id: thread.id }, body: { text } })
    else note.mutate({ params: { id: thread.id }, body: { text } })
  }
  // The ready replies go in the guest's language, whatever the staff read.
  const readyText = (id: string) => {
    const found = ready.data?.find((r) => r.id === id)
    if (found) setText(language === 'ar' ? found.bodyAr : found.bodyEn)
  }
  const error = reply.error ?? note.error
  return (
    <form
      className="grid gap-2 border-t border-line pt-3"
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
    >
      <div className="flex gap-2">
        {(['reply', 'note'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={cx(
              'min-h-10 rounded-full border px-4 text-sm font-medium',
              mode === m ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface hover:bg-sunken',
            )}
          >
            {t(`compose.${m}`)}
          </button>
        ))}
      </div>
      {write && (
        <div className="flex flex-wrap items-end gap-2">
          {ready.data && ready.data.length > 0 && (
            <SelectField
              label={t('ready_reply')}
              hideLabel
              className="min-w-44 flex-1"
              value=""
              onChange={(e) => readyText(e.target.value)}
              placeholder={t('ready_reply')}
              options={ready.data.map((r) => ({
                value: r.id,
                label: localName({ name: r.title, nameAr: r.titleAr }),
              }))}
            />
          )}
          {menuUrl && (
            <Button
              variant="secondary"
              onClick={() => setText(`${language === 'ar' ? 'قائمة الطعام' : 'Our menu'}: ${menuUrl}`)}
            >
              {t('add_menu_link')}
            </Button>
          )}
          <Button
            variant="secondary"
            busy={reply.isPending}
            onClick={() => reply.mutate({ params: { id: thread.id }, body: { template: 'missed_call' } })}
          >
            {t('send_missed_call')}
          </Button>
        </div>
      )}
      <TextArea
        label={write ? t('your_message') : t('your_note')}
        value={text}
        disabled={blocked}
        dir="auto"
        onChange={(e) => setText(e.target.value)}
        hint={
          !write
            ? t('note_hint')
            : replyBy === 'whatsapp' && freeUntil
              ? t('goes_by_whatsapp', { until: when(freeUntil) })
              : replyBy === 'sms'
                ? t('goes_by_sms')
                : t('cannot_write')
        }
      />
      {error && (
        <p role="alert" className="text-danger" lang={lang}>
          {errorText(error)}
        </p>
      )}
      <Button type="submit" size="lg" busy={busy} disabled={!text.trim() || blocked}>
        {write ? t('send') : t('save_note')}
      </Button>
    </form>
  )
}
