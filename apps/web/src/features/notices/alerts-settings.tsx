import {
  type MyNotices,
  NOTICE_CHANNELS,
  NOTICE_KINDS,
  type NoticeChoice,
  noticesApi,
} from '@mubinflow/contracts'
import { useEffect, useState } from 'react'
import { useVenueLink } from '@/entities/server'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, Card, ChipGroup, LinkButton, QueryView, TextField, useToast } from '@/shared/ui'
import { currentSubscription, pushSupport, subscribePush } from './push.ts'

/** How each person is told about things: on this phone, by email, by WhatsApp, and when to be left alone. */
export function AlertsSettings() {
  const t = useT('notices')
  const venue = useVenueLink()
  if (venue) {
    return (
      <Card title={t('title')} className="max-w-xl">
        <p>{t('cloud')}</p>
        {venue.cloudUrl && (
          <div className="mt-3">
            <LinkButton to={`${venue.cloudUrl}/account`}>{t('common:cloud.open')}</LinkButton>
          </div>
        )}
      </Card>
    )
  }
  return <InCloud />
}

function InCloud() {
  const query = useApi(noticesApi.mine)
  return (
    <QueryView query={query}>
      {(mine) => (
        <div className="grid max-w-2xl gap-4">
          <ThisDevice mine={mine} />
          <Quiet key={`${mine.quiet.from}-${mine.quiet.to}`} mine={mine} />
          <Choices mine={mine} />
        </div>
      )}
    </QueryView>
  )
}

function ThisDevice({ mine }: { mine: MyNotices }) {
  const t = useT('notices')
  const toast = useToast()
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const support = pushSupport()
  const subscribe = useAction(noticesApi.subscribe, { refreshes: [noticesApi.mine] })
  const remove = useAction(noticesApi.unsubscribe, { refreshes: [noticesApi.mine] })
  useEffect(() => {
    currentSubscription().then((s) => setOn(Boolean(s)))
  }, [])
  const turnOn = async () => {
    setBusy(true)
    try {
      const subscription = await subscribePush(mine.pushKey)
      if (!subscription) return toast('error', t('push.not_allowed'))
      await subscribe.mutateAsync({ body: subscription })
      setOn(true)
      toast('done', t('push.on'))
    } catch {
      toast('error', t('push.failed'))
    } finally {
      setBusy(false)
    }
  }
  const turnOff = async () => {
    const subscription = await currentSubscription()
    if (subscription) {
      await remove.mutateAsync({ body: { endpoint: subscription.endpoint } })
      await subscription.unsubscribe()
    }
    setOn(false)
  }
  return (
    <Card title={t('push.title')}>
      <div className="grid justify-items-start gap-3">
        <p>{t('push.body')}</p>
        <p className="text-sm text-ink-soft">{t('push.private')}</p>
        <p className="text-sm text-ink-soft">{t('push.iphone')}</p>
        {support === 'ios_add_to_home' && <p className="font-medium">{t('push.iphone_now')}</p>}
        {support === 'unsupported' && <p className="font-medium">{t('push.unsupported')}</p>}
        {support === 'refused' && <p className="font-medium">{t('push.refused')}</p>}
        {support === 'ready' &&
          (on ? (
            <Button variant="secondary" busy={remove.isPending} onClick={turnOff}>
              {t('push.turn_off')}
            </Button>
          ) : (
            <Button busy={busy} onClick={turnOn}>
              {t('push.turn_on')}
            </Button>
          ))}
        <p className="text-sm text-ink-soft">{t('push.devices', { count: mine.devices })}</p>
        <p className="text-sm text-ink-soft">
          {!mine.email
            ? t('email.none')
            : mine.mailConnected
              ? t('email.ready', { address: mine.email })
              : t('email.not_connected')}
        </p>
        <p className="text-sm text-ink-soft">
          {!mine.phone
            ? t('whatsapp.none')
            : mine.messagesConnected
              ? t('whatsapp.ready')
              : t('whatsapp.not_connected')}
        </p>
      </div>
    </Card>
  )
}

function Quiet({ mine }: { mine: MyNotices }) {
  const t = useT('notices')
  const toast = useToast()
  const [from, setFrom] = useState(mine.quiet.from ?? '')
  const [to, setTo] = useState(mine.quiet.to ?? '')
  const save = useAction(noticesApi.saveQuiet, {
    refreshes: [noticesApi.mine],
    onDone: () => toast('done', t('saved')),
  })
  return (
    <Card title={t('quiet.title')}>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({ body: { from: from || null, to: to || null } })
        }}
      >
        <p className="w-full text-sm text-ink-soft">{t('quiet.body')}</p>
        <TextField
          type="time"
          label={t('quiet.from')}
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField type="time" label={t('quiet.to')} value={to} onChange={(e) => setTo(e.target.value)} />
        <Button
          type="submit"
          variant="secondary"
          busy={save.isPending}
          disabled={Boolean(from) !== Boolean(to)}
        >
          {t('quiet.save')}
        </Button>
      </form>
    </Card>
  )
}

function Choices({ mine }: { mine: MyNotices }) {
  const t = useT('notices')
  const areas = [...new Set(mine.choices.map((c) => c.kind.split('.')[0] ?? ''))]
  return (
    <Card title={t('kinds.title')}>
      <p className="mb-3 text-sm text-ink-soft">{t('kinds.body')}</p>
      <div className="grid gap-2">
        {areas.map((area) => (
          <details key={area} className="rounded-card border border-line">
            <summary className="min-h-11 cursor-pointer px-3 py-2.5 font-medium">{t(`area.${area}`)}</summary>
            <ul className="grid gap-3 border-t border-line p-3">
              {mine.choices
                .filter((c) => c.kind.startsWith(`${area}.`))
                .map((choice) => (
                  <Kind key={choice.kind} choice={choice} />
                ))}
            </ul>
          </details>
        ))}
      </div>
    </Card>
  )
}

function Kind({ choice }: { choice: NoticeChoice }) {
  const t = useT('notices')
  const { lang } = useI18n()
  const save = useAction(noticesApi.saveChoice, { refreshes: [noticesApi.mine] })
  const name = NOTICE_KINDS[choice.kind]?.[lang] ?? choice.kind
  const chosen = NOTICE_CHANNELS.filter((c) => choice[c])
  return (
    <li data-testid={`choice-${choice.kind}`}>
      <ChipGroup
        label={name}
        value={chosen}
        onChange={(next) =>
          save.mutate({
            body: {
              kind: choice.kind,
              inApp: next.includes('inApp'),
              push: next.includes('push'),
              email: next.includes('email'),
              whatsapp: next.includes('whatsapp'),
            },
          })
        }
        options={NOTICE_CHANNELS.map((c) => ({ value: c, label: t(`channel.${c}`) }))}
      />
    </li>
  )
}
