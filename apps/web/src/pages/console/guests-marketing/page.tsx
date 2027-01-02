import {
  type Audience,
  type Campaign,
  guestsApi,
  type MarketingSettings,
  READY_SEGMENTS,
  SegmentField,
  type SegmentRule,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { AssistantDialog } from '@/features/guests/assistant-dialog.tsx'
import { ComparisonNote } from '@/features/guests/comparison-note.tsx'
import { call, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { saveSheet } from '@/shared/lib/spreadsheet'
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  IconButton,
  PageHeader,
  QueryView,
  SelectField,
  TextArea,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function MarketingPage() {
  const t = useT('guests')
  const [dialog, setDialog] = useState<'assistant' | 'segment' | 'campaign' | 'rules' | null>(null)
  const segments = useApi(guestsApi.segments, { live: ['guests'] })
  const campaigns = useApi(guestsApi.campaigns, { live: ['guests'] })
  return (
    <>
      <PageHeader
        title={t('marketing.title')}
        intro={t('marketing.intro')}
        actions={
          <>
            <Button icon={<Sparkles className="size-4" aria-hidden />} onClick={() => setDialog('assistant')}>
              {t('assistant.open')}
            </Button>
            <Button
              variant="secondary"
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() => setDialog('campaign')}
            >
              {t('marketing.new_campaign')}
            </Button>
            <Button variant="secondary" onClick={() => setDialog('segment')}>
              {t('marketing.new_segment')}
            </Button>
            <Button variant="secondary" onClick={() => setDialog('rules')}>
              {t('marketing.rules')}
            </Button>
          </>
        }
      />
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_2fr]">
        <Card title={t('marketing.segments')}>
          <QueryView query={segments}>
            {({ ready, own }) => (
              <ul>
                {ready.map((s) => (
                  <li
                    key={s.key}
                    className="flex justify-between gap-3 border-b border-line py-2 last:border-0"
                  >
                    <Link
                      to={s.key === 'all' ? '/guests' : `/guests?group=${s.key}`}
                      className="hover:underline"
                    >
                      {t(`segment.${s.key}`)}
                    </Link>
                    <span className="num font-medium">{s.count}</span>
                  </li>
                ))}
                {own.map((s) => (
                  <li
                    key={s.id}
                    className="flex justify-between gap-3 border-b border-line py-2 last:border-0"
                  >
                    <span>{s.name}</span>
                    <span className="num font-medium">{s.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </QueryView>
        </Card>
        <Card title={t('marketing.campaigns')}>
          <p className="mb-3 text-sm text-ink-soft">{t('marketing.sending_note')}</p>
          <QueryView query={campaigns}>
            {({ items }) =>
              items.length === 0 ? (
                <EmptyState title={t('marketing.none')} body={t('marketing.none_body')} />
              ) : (
                <ul className="grid gap-3">
                  {items.map((c) => (
                    <One key={c.id} campaign={c} />
                  ))}
                </ul>
              )
            }
          </QueryView>
        </Card>
      </div>
      {dialog === 'assistant' && <AssistantDialog onClose={() => setDialog(null)} />}
      {dialog === 'segment' && <SegmentDialog onClose={() => setDialog(null)} />}
      {dialog === 'campaign' && <CampaignDialog onClose={() => setDialog(null)} />}
      {dialog === 'rules' && campaigns.data && (
        <Rules current={campaigns.data.settings} onClose={() => setDialog(null)} />
      )}
    </>
  )
}

function One({ campaign }: { campaign: Campaign }) {
  const t = useT('guests')
  const format = useFormat()
  const errorText = useErrorText('guests')
  const toast = useToast()
  const { can } = useSession()
  const cancel = useAction(guestsApi.cancelCampaign, { refreshes: [guestsApi.campaigns] })
  const download = async () => {
    try {
      const rows = await call(guestsApi.campaignAudience, { params: { id: campaign.id } })
      await saveSheet(
        campaign.name,
        [
          { header: t('marketing.address'), value: (r: (typeof rows)[number]) => r.address },
          { header: t('export.col.language'), value: (r) => r.language, width: 10 },
          { header: t('marketing.message'), value: (r) => r.body, width: 80 },
        ],
        rows,
      )
    } catch (error) {
      toast('error', errorText(error))
    }
  }
  return (
    <li className="grid gap-1 rounded-card border border-line p-3">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{campaign.name}</span>
        <Badge tone={campaign.status === 'prepared' ? 'good' : 'neutral'}>
          {t(`marketing.status.${campaign.status}`)}
        </Badge>
      </p>
      <p className="text-sm text-ink-soft">
        {format.dateTime(campaign.sendAt)} · {t(`consent.${campaign.channel}`)}
      </p>
      {campaign.status === 'prepared' && (
        <p className="text-sm">
          {t('marketing.result', {
            recipients: campaign.recipients,
            visits: campaign.visits,
            spend: format.money(campaign.spendFils),
          })}
        </p>
      )}
      {campaign.comparison && <ComparisonNote comparison={campaign.comparison} />}
      {campaign.status !== 'cancelled' && (
        <div className="flex flex-wrap gap-2">
          {can('guests.export') && (
            <Button variant="secondary" size="sm" onClick={() => void download()}>
              {t('marketing.download')}
            </Button>
          )}
          {campaign.status === 'scheduled' && (
            <Button variant="quiet" size="sm" onClick={() => cancel.mutate({ params: { id: campaign.id } })}>
              {t('marketing.stop')}
            </Button>
          )}
        </div>
      )}
    </li>
  )
}

const TEXT_FIELDS = ['tag']
const MONEY_FIELDS = ['monthly_fils', 'total_fils']

function SegmentDialog({ onClose }: { onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const { me } = useSession()
  const localName = useLocalName()
  const [name, setName] = useState('')
  const [rules, setRules] = useState([
    {
      key: newId(),
      field: 'visits' as SegmentRule['field'],
      op: 'at_least' as SegmentRule['op'],
      value: '3',
    },
  ])
  const save = useAction(guestsApi.saveSegment, { refreshes: [guestsApi.segments], onDone: onClose })
  const built: SegmentRule[] = rules
    .filter((r) => r.value !== '')
    .map(({ field, op, value }) => ({
      field,
      op,
      value:
        field === 'vip'
          ? value === 'true'
          : MONEY_FIELDS.includes(field)
            ? Math.round(Number(value) * 100)
            : TEXT_FIELDS.includes(field) ||
                field === 'language' ||
                field === 'branch' ||
                field === 'favourite_item'
              ? value
              : Number(value),
    }))
  const counted = useAction(guestsApi.countSegment)
  const change = (key: string, patch: Partial<(typeof rules)[number]>) => {
    counted.reset()
    setRules((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={t('marketing.new_segment')}
      description={t('segment.where')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={save.isPending}
            disabled={!name.trim() || built.length === 0}
            onClick={() => save.mutate({ params: { id: newId() }, body: { name, rules: built } })}
          >
            {t('segment.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <TextField label={t('segment.name')} value={name} onChange={(e) => setName(e.target.value)} />
        {rules.map((rule) => (
          <div key={rule.key} className="grid items-end gap-2 sm:grid-cols-[1fr_8rem_1fr_auto]">
            <SelectField
              label={t('segment.field')}
              value={rule.field}
              onChange={(e) => {
                const field = e.target.value as SegmentRule['field']
                const choice = ['vip', 'language', 'branch', 'tag'].includes(field)
                change(rule.key, {
                  field,
                  op: choice ? 'is' : 'at_least',
                  value:
                    field === 'vip'
                      ? 'true'
                      : field === 'language'
                        ? 'ar'
                        : field === 'branch'
                          ? (me.branches[0]?.id ?? '')
                          : '',
                })
              }}
              options={SegmentField.options
                .filter((f) => f !== 'favourite_item')
                .map((f) => ({ value: f, label: t(`field.${f}`) }))}
            />
            <SelectField
              label={t('segment.how')}
              value={rule.op}
              onChange={(e) => change(rule.key, { op: e.target.value as SegmentRule['op'] })}
              options={(['at_least', 'at_most', 'is'] as const).map((op) => ({
                value: op,
                label: t(`op.${op}`),
              }))}
            />
            {rule.field === 'vip' || rule.field === 'language' || rule.field === 'branch' ? (
              <SelectField
                label={t('segment.value')}
                value={rule.value}
                onChange={(e) => change(rule.key, { value: e.target.value })}
                options={
                  rule.field === 'vip'
                    ? [
                        { value: 'true', label: t('common:yes') },
                        { value: 'false', label: t('common:no') },
                      ]
                    : rule.field === 'language'
                      ? [
                          { value: 'en', label: 'English' },
                          { value: 'ar', label: 'العربية' },
                        ]
                      : me.branches.map((b) => ({ value: b.id, label: localName(b) }))
                }
              />
            ) : (
              <TextField
                label={t('segment.value')}
                value={rule.value}
                onChange={(e) =>
                  change(rule.key, {
                    value: rule.field === 'tag' ? e.target.value : e.target.value.replace(/[^\d.]/g, ''),
                  })
                }
              />
            )}
            <IconButton
              label={t('common:delete')}
              onClick={() => setRules((all) => all.filter((r) => r !== rule))}
            >
              <X className="size-4" aria-hidden />
            </IconButton>
          </div>
        ))}
        {rules.length < 8 && (
          <Button
            variant="secondary"
            onClick={() =>
              setRules((all) => [
                ...all,
                { key: newId(), field: 'days_since_visit', op: 'at_least', value: '30' },
              ])
            }
          >
            {t('segment.add_rule')}
          </Button>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            disabled={built.length === 0}
            busy={counted.isPending}
            onClick={() => counted.mutate({ body: { audience: { rules: built } } })}
          >
            {t('segment.count')}
          </Button>
          {counted.data && <p role="status">{t('segment.matches', { count: counted.data.count })}</p>}
        </div>
        {(save.error ?? counted.error) && (
          <p className="text-danger" role="alert">
            {errorText(save.error ?? counted.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function CampaignDialog({ onClose }: { onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const segments = useApi(guestsApi.segments)
  const [name, setName] = useState('')
  const [to, setTo] = useState('ready:all')
  const [channel, setChannel] = useState<'whatsapp' | 'sms' | 'email' | 'app'>('whatsapp')
  const [messageEn, setMessageEn] = useState('')
  const [messageAr, setMessageAr] = useState('')
  const [sendAt, setSendAt] = useState('')
  const [kind, id = ''] = to.split(':')
  const audience: Audience =
    kind === 'own' ? { segmentId: id } : { ready: id as (typeof READY_SEGMENTS)[number] }
  const count = useAction(guestsApi.countSegment)
  const create = useAction(guestsApi.createCampaign, { refreshes: [guestsApi.campaigns], onDone: onClose })
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={t('marketing.new_campaign')}
      description={t('campaign.footer')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={create.isPending}
            disabled={!name.trim() || !messageEn.trim() || !messageAr.trim() || !sendAt}
            onClick={() =>
              create.mutate({
                // The box holds UAE time.
                body: { name, audience, channel, messageEn, messageAr, sendAt: `${sendAt}:00+04:00` },
              })
            }
          >
            {t('campaign.schedule')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <TextField label={t('campaign.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <SelectField
          label={t('campaign.audience')}
          value={to}
          onChange={(e) => {
            setTo(e.target.value)
            count.reset()
          }}
          options={[
            // Blocked guests are never written to.
            ...READY_SEGMENTS.filter((key) => key !== 'blocked').map((key) => ({
              value: `ready:${key}`,
              label: t(`segment.${key}`),
            })),
            ...(segments.data?.own ?? []).map((s) => ({ value: `own:${s.id}`, label: s.name })),
          ]}
        />
        <SelectField
          label={t('campaign.channel')}
          value={channel}
          onChange={(e) => {
            setChannel(e.target.value as typeof channel)
            count.reset()
          }}
          options={(['whatsapp', 'sms', 'email', 'app'] as const).map((c) => ({
            value: c,
            label: t(`consent.${c}`),
          }))}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            busy={count.isPending}
            onClick={() => count.mutate({ body: { audience, channel } })}
          >
            {t('segment.count')}
          </Button>
          {count.data && <p role="status">{t('campaign.reach', count.data)}</p>}
        </div>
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
        <TextField
          label={t('campaign.sendAt')}
          type="datetime-local"
          value={sendAt}
          onChange={(e) => setSendAt(e.target.value)}
        />
        {(create.error ?? count.error) && (
          <p className="text-danger" role="alert">
            {errorText(create.error ?? count.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function Rules({ current, onClose }: { current: MarketingSettings; onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const [values, setValues] = useState(current)
  const save = useAction(guestsApi.saveMarketingSettings, {
    refreshes: [guestsApi.campaigns],
    onDone: onClose,
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('rules.title')}
      description={t('rules.intro')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button busy={save.isPending} onClick={() => save.mutate({ body: values })}>
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-3">
          {(['from', 'to'] as const).map((key) => (
            <TextField
              key={key}
              label={t(`rules.${key}`)}
              type="time"
              value={values[key]}
              onChange={(e) => setValues({ ...values, [key]: e.target.value })}
            />
          ))}
        </div>
        <SelectField
          label={t('rules.max')}
          value={String(values.maxPerWeek)}
          onChange={(e) => setValues({ ...values, maxPerWeek: Number(e.target.value) })}
          options={[1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: String(n) }))}
        />
        <Toggle
          label={t('rules.approval')}
          hint={t('rules.approval_hint')}
          checked={values.approvalConfirmed}
          onChange={(approvalConfirmed) => setValues({ ...values, approvalConfirmed })}
        />
        {save.error && (
          <p className="text-danger" role="alert">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
