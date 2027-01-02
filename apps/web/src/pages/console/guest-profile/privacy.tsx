import { CONSENT_WORDING, type GuestProfile, guestsApi, MARKETING_CHANNELS } from '@mubinflow/contracts'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useSession } from '@/entities/session'
import { MergeDialog } from '@/features/guests/merge-dialog'
import { call, useAction } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, Card, CheckboxField, ConfirmDialog, useErrorText, useToast } from '@/shared/ui'

export function Privacy({ guest }: { guest: GuestProfile }) {
  const t = useT('guests')
  const format = useFormat()
  const errorText = useErrorText('guests')
  const toast = useToast()
  const navigate = useNavigate()
  const { lang } = useI18n()
  const { can } = useSession()
  const [channels, setChannels] = useState<string[]>(guest.marketing)
  const [dialog, setDialog] = useState<'erase' | 'merge' | null>(null)
  const save = useAction(guestsApi.setMarketing, {
    refreshes: [guestsApi.get],
    onDone: () => toast('done', t('common:saved')),
  })
  const erase = useAction(guestsApi.erase, {
    refreshes: [guestsApi.list],
    onDone: () => {
      toast('done', t('privacy.erased'))
      navigate('/guests')
    },
  })
  const download = async () => {
    try {
      const data = await call(guestsApi.privacyExport, { params: { id: guest.id } })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      link.download = `guest-${guest.regularNumber}.json`
      link.click()
      URL.revokeObjectURL(link.href)
    } catch (error) {
      toast('error', errorText(error))
    }
  }
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title={t('consent.marketing')}>
        <div className="grid gap-3">
          <p className="text-sm text-ink-soft">{t('consent.say')}</p>
          <p>{CONSENT_WORDING.marketing[lang]}</p>
          {MARKETING_CHANNELS.map((c) => (
            <CheckboxField
              key={c}
              label={t(`consent.${c}`)}
              disabled={!can('guests.edit')}
              checked={channels.includes(c)}
              onChange={(on) => setChannels((all) => (on ? [...all, c] : all.filter((x) => x !== c)))}
            />
          ))}
          {can('guests.edit') && (
            <Button
              busy={save.isPending}
              onClick={() =>
                save.mutate({
                  params: { id: guest.id },
                  body: { channels: channels as typeof guest.marketing },
                })
              }
            >
              {t('consent.save')}
            </Button>
          )}
        </div>
      </Card>
      <Card title={t('consent.history')}>
        {guest.consents.length === 0 ? (
          <p className="text-ink-soft">{t('consent.none')}</p>
        ) : (
          <ul>
            {guest.consents.map((c) => (
              <li key={c.id} className="border-b border-line py-2 last:border-0">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{t(`consent.${c.channel ?? 'allergy'}`)}</span>
                  <Badge tone={c.granted ? 'good' : 'neutral'}>
                    {c.granted ? t('consent.given') : t('consent.withdrawn')}
                  </Badge>
                </p>
                <p className="text-sm text-ink-soft">
                  {format.dateTime(c.at)} · {t(`source.${c.source}`)}
                  {c.recordedBy ? ` · ${c.recordedBy}` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {can('guests.privacy') && (
        <Card title={t('privacy.title')} className="lg:col-span-2">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid content-start gap-2">
              <Button variant="secondary" onClick={() => void download()}>
                {t('privacy.export')}
              </Button>
              <p className="text-sm text-ink-soft">{t('privacy.export_hint')}</p>
            </div>
            <div className="grid content-start gap-2">
              <Button variant="secondary" onClick={() => setDialog('merge')}>
                {t('privacy.merge')}
              </Button>
              <p className="text-sm text-ink-soft">{t('privacy.merge_hint')}</p>
            </div>
            <div className="grid content-start gap-2">
              <Button variant="danger" onClick={() => setDialog('erase')}>
                {t('privacy.erase')}
              </Button>
              <p className="text-sm text-ink-soft">{t('privacy.erase_hint')}</p>
            </div>
          </div>
        </Card>
      )}
      {dialog === 'erase' && (
        <ConfirmDialog
          open
          title={t('privacy.erase')}
          body={t('privacy.erase_confirm', { name: guest.name })}
          action={t('privacy.erase')}
          busy={erase.isPending}
          onClose={() => setDialog(null)}
          onConfirm={() => erase.mutate({ params: { id: guest.id } })}
        />
      )}
      {dialog === 'merge' && (
        <MergeDialog
          keep={guest.id}
          onClose={() => setDialog(null)}
          onMerged={(id) => navigate(`/guests/${id}`)}
        />
      )}
    </div>
  )
}
