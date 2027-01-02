import { type AssistantProposal, guestsApi } from '@mubinflow/contracts'
import { useEffect, useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, CheckboxField, Dialog, SelectField, TextArea, TextField, useErrorText } from '@/shared/ui'

const EXAMPLES = ['quiet_day', 'new_dish', 'bring_back'] as const

/** One sentence in, a proposal out. Nothing is sent until the owner has seen the people and the words. */
export function AssistantDialog({ onClose }: { onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const [goal, setGoal] = useState('')
  const propose = useAction(guestsApi.assistantPropose)
  const proposal = propose.data
  const ask = (channel?: AssistantProposal['channel']) =>
    propose.mutate({ body: { goal, ...(channel ? { channel } : {}) } })
  if (proposal) {
    return (
      <Review
        // Another way of sending reaches other people: everything is looked at afresh.
        key={`${proposal.channel}:${proposal.kind}`}
        goal={goal}
        proposal={proposal}
        onChannel={ask}
        onBack={() => propose.reset()}
        onClose={onClose}
      />
    )
  }
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={t('assistant.title')}
      description={t('assistant.intro')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button busy={propose.isPending} disabled={goal.trim().length < 2} onClick={() => ask()}>
            {t('assistant.propose')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <TextField label={t('assistant.goal')} value={goal} onChange={(e) => setGoal(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((example) => (
            <Button
              key={example}
              variant="secondary"
              onClick={() => setGoal(t(`assistant.example.${example}`))}
            >
              {t(`assistant.example.${example}`)}
            </Button>
          ))}
        </div>
        {propose.error && (
          <p className="text-danger" role="alert">
            {errorText(propose.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function Review(props: {
  goal: string
  proposal: AssistantProposal
  onChannel: (channel: AssistantProposal['channel']) => void
  onBack: () => void
  onClose: () => void
}) {
  const { goal, proposal } = props
  const t = useT('guests')
  const { lang } = useI18n()
  const format = useFormat()
  const errorText = useErrorText('guests')
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set())
  const [messageEn, setMessageEn] = useState(proposal.messageEn)
  const [messageAr, setMessageAr] = useState(proposal.messageAr)
  // The box holds UAE time, as the proposal gives it.
  const [sendAt, setSendAt] = useState(proposal.sendAt.slice(0, 16))
  const [compare, setCompare] = useState(true)
  const [offer, setOffer] = useState('')
  const [draftId, setDraftId] = useState<string | null>(null)
  const chosen = proposal.people.filter((p) => !left.has(p.id))
  const draft = useAction(guestsApi.assistantDraft, { onDone: ({ id }) => setDraftId(id) })
  const words = useApi(guestsApi.assistantDraftState, {
    params: { id: draftId ?? '' },
    enabled: draftId !== null,
    every: 1_500,
  })
  const wording = draftId !== null && words.data?.state !== 'done' && words.data?.state !== 'failed'
  useEffect(() => {
    if (words.data?.state !== 'done') return
    setMessageEn(words.data.messageEn ?? '')
    setMessageAr(words.data.messageAr ?? '')
    setDraftId(null)
  }, [words.data])
  const create = useAction(guestsApi.createCampaign, {
    refreshes: [guestsApi.campaigns],
    onDone: props.onClose,
  })
  const toggle = (id: string, on: boolean) =>
    setLeft((now) => {
      const next = new Set(now)
      if (on) next.delete(id)
      else next.add(id)
      return next
    })
  const day = proposal.weekday === null ? null : t(`assistant.day.${proposal.weekday}`)
  return (
    <Dialog
      open
      kind="panel"
      onClose={props.onClose}
      title={t('assistant.title')}
      description={t(`assistant.kind.${proposal.kind}`)}
      footer={
        <>
          <Button variant="secondary" onClick={props.onBack}>
            {t('common:back')}
          </Button>
          <Button
            busy={create.isPending}
            disabled={
              !proposal.approvalConfirmed ||
              chosen.length === 0 ||
              !messageEn.trim() ||
              !messageAr.trim() ||
              !sendAt
            }
            onClick={() =>
              create.mutate({
                body: {
                  name: goal.slice(0, 80),
                  goal,
                  audience: proposal.audience,
                  channel: proposal.channel,
                  messageEn,
                  messageAr,
                  sendAt: `${sendAt}:00+04:00`,
                  guestIds: chosen.map((p) => p.id),
                  holdoutPercent: compare ? 10 : 0,
                },
              })
            }
          >
            {t('assistant.approve', { count: chosen.length })}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {day && proposal.dayFils !== null && proposal.otherDaysFils !== null && (
          <p role="status">
            {t('assistant.figures', {
              day,
              takings: format.money(proposal.dayFils),
              others: format.money(proposal.otherDaysFils),
            })}
          </p>
        )}
        {!proposal.approvalConfirmed && <p className="text-warn">{t('errors.approval_needed')}</p>}
        <SelectField
          label={t('campaign.channel')}
          value={proposal.channel}
          onChange={(e) => props.onChannel(e.target.value as AssistantProposal['channel'])}
          options={(['whatsapp', 'sms', 'email'] as const).map((c) => ({
            value: c,
            label: t(`consent.${c}`),
          }))}
        />
        <fieldset className="grid gap-1">
          <legend className="mb-1 font-medium">
            {t('assistant.people', { chosen: chosen.length, all: proposal.people.length })}
          </legend>
          {proposal.people.length === 0 ? (
            <p className="text-ink-soft">{t('assistant.nobody')}</p>
          ) : (
            <div className="max-h-48 overflow-y-auto rounded-card border border-line p-2">
              {proposal.people.map((person) => (
                <CheckboxField
                  key={person.id}
                  label={person.name}
                  checked={!left.has(person.id)}
                  onChange={(on) => toggle(person.id, on)}
                />
              ))}
            </div>
          )}
        </fieldset>
        {proposal.canDraft && (
          <div className="grid gap-2">
            <TextField
              label={t('assistant.offer')}
              value={offer}
              onChange={(e) => setOffer(e.target.value)}
            />
            <Button
              variant="secondary"
              busy={draft.isPending || wording}
              onClick={() => draft.mutate({ body: { goal, ...(offer.trim() ? { offer } : {}) } })}
            >
              {t('assistant.word')}
            </Button>
            {words.data?.state === 'failed' && <p className="text-warn">{t('assistant.word_failed')}</p>}
          </div>
        )}
        <TextArea
          label={t('campaign.messageEn')}
          dir="ltr"
          value={messageEn}
          onChange={(e) => setMessageEn(e.target.value)}
        />
        <TextArea
          label={t('campaign.messageAr')}
          dir="rtl"
          value={messageAr}
          onChange={(e) => setMessageAr(e.target.value)}
        />
        <p className="text-sm text-ink-soft">{t('campaign.footer')}</p>
        <TextField
          label={t('campaign.sendAt')}
          type="datetime-local"
          value={sendAt}
          onChange={(e) => setSendAt(e.target.value)}
        />
        <div className="grid gap-1">
          <CheckboxField
            label={t('assistant.compare')}
            checked={compare && chosen.length >= 20}
            disabled={chosen.length < 20}
            onChange={setCompare}
          />
          <p className="text-sm text-ink-soft">
            {t(chosen.length < 20 ? 'assistant.compare_few' : 'assistant.compare_hint')}
          </p>
        </div>
        {(create.error ?? draft.error) && (
          <p className="text-danger" role="alert" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
            {errorText(create.error ?? draft.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
