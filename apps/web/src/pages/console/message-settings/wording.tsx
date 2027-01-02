import { type EditableText, inboxApi } from '@mubinflow/contracts'
import { asNumberedTemplate, fillMessage } from '@mubinflow/core'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import {
  Button,
  Card,
  QueryView,
  SelectField,
  TextArea,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

export function Wording() {
  const t = useT('inbox')
  const texts = useApi(inboxApi.texts)
  const [kind, setKind] = useState('booking_confirmed')
  return (
    <div className="grid max-w-3xl gap-5">
      <QueryView query={texts}>
        {(list) => {
          const text = list.find((x) => x.kind === kind) ?? list[0]
          if (!text) return null
          return (
            <>
              <SelectField
                label={t('wording.which')}
                value={text.kind}
                onChange={(e) => setKind(e.target.value)}
                options={list.map((x) => ({ value: x.kind, label: t(`kind.${x.kind}`) }))}
              />
              <Editor key={text.kind} text={text} />
            </>
          )
        }}
      </QueryView>
    </div>
  )
}

function Editor({ text }: { text: EditableText }) {
  const t = useT('inbox')
  const { translate } = useI18n()
  const toast = useToast()
  const errorText = useErrorText('inbox')
  // What is being typed. Null shows the saved text, also after it was reset.
  const [draft, setDraft] = useState<Partial<EditableText> | null>(null)
  const { bodyEn, bodyAr, whatsappTemplate: template, enabled } = { ...text, ...draft }
  const change = (over: Partial<EditableText>) => setDraft((d) => ({ ...d, ...over }))
  const refreshes = [inboxApi.texts]
  const save = useAction(inboxApi.saveText, { refreshes, onDone: () => toast('done', t('common:saved')) })
  const reset = useAction(inboxApi.resetText, {
    refreshes,
    onDone: () => toast('done', t('wording.reset_done')),
  })
  /** Made-up values in the language of the text, not of the screen. */
  const samples = (lang: 'en' | 'ar') =>
    Object.fromEntries(text.places.map((p) => [p, translate('inbox', `sample_${lang}.${p}`)]))
  const numbered = asNumberedTemplate(bodyEn)
  const error = save.error ?? reset.error
  return (
    <Card title={t(`kind.${text.kind}`)}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({
            params: { kind: text.kind },
            body: { bodyEn, bodyAr, whatsappTemplate: template, enabled },
          })
        }}
      >
        <Toggle label={t('wording.enabled')} checked={enabled} onChange={(enabled) => change({ enabled })} />
        <p className="text-sm text-ink-soft">
          {t('wording.places')} <bdi dir="ltr">{text.places.map((p) => `{${p}}`).join('  ')}</bdi>
        </p>
        {(['en', 'ar'] as const).map((lang) => (
          <div key={lang} className="grid gap-2">
            <TextArea
              label={t(`wording.body_${lang}`)}
              rows={5}
              lang={lang}
              dir={lang === 'ar' ? 'rtl' : 'ltr'}
              value={lang === 'en' ? bodyEn : bodyAr}
              onChange={(e) =>
                change(lang === 'en' ? { bodyEn: e.target.value } : { bodyAr: e.target.value })
              }
            />
            <figure className="rounded-card bg-brand-soft p-3">
              <figcaption className="mb-1 text-xs font-semibold text-ink-soft">
                {t('wording.preview')}
              </figcaption>
              <p lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} className="whitespace-pre-wrap">
                {fillMessage(lang === 'en' ? bodyEn : bodyAr, samples(lang))}
              </p>
            </figure>
          </div>
        ))}
        <TextField
          label={t('wording.template')}
          dir="ltr"
          hint={t('wording.template_hint')}
          value={template}
          onChange={(e) => change({ whatsappTemplate: e.target.value })}
        />
        <details className="rounded-control bg-sunken p-3 text-sm">
          <summary className="cursor-pointer font-medium">{t('wording.meta_form')}</summary>
          <p className="mt-2 whitespace-pre-wrap" dir="ltr" lang="en">
            {numbered.body}
          </p>
          <p className="mt-2 text-ink-soft" dir="ltr">
            {numbered.places.map((p, i) => `{{${i + 1}}} = ${p}`).join(', ')}
          </p>
        </details>
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
        <div className="flex flex-wrap justify-between gap-2">
          <Button type="submit" busy={save.isPending}>
            {t('wording.save')}
          </Button>
          <Button
            variant="quiet"
            busy={reset.isPending}
            onClick={() => reset.mutate({ params: { kind: text.kind } })}
          >
            {t('wording.reset')}
          </Button>
        </div>
      </form>
    </Card>
  )
}
