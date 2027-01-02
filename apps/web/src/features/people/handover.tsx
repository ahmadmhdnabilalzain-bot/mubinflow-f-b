import { peopleApi, type ShiftHandover } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Check } from 'lucide-react'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, Card, Dialog, QueryView, TextArea, useErrorText, useToast } from '@/shared/ui'

const PARTS = ['broke', 'ranOut', 'unhappy', 'other'] as const

/** One handover as the next shift reads it: only what was written, and who has signed. */
export function HandoverText({ item }: { item: ShiftHandover }) {
  const t = useT('people')
  const format = useFormat()
  const written = PARTS.filter((part) => item[part])
  return (
    <div className="grid gap-2">
      <p className="text-sm text-ink-soft">
        {item.fromName} · {format.dateTime(item.at)}
      </p>
      {written.length === 0 ? (
        <p className="text-lg">{t('handover.nothing')}</p>
      ) : (
        <dl className="grid gap-2">
          {written.map((part) => (
            <div key={part}>
              <dt className="text-sm font-semibold">{t(`handover.${part}`)}</dt>
              <dd dir="auto" className="whitespace-pre-wrap text-lg">
                {item[part]}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {item.signatures.length === 0 ? (
        <div>
          <Badge tone="warn">{t('handover.unsigned')}</Badge>
        </div>
      ) : (
        <ul className="grid gap-1 text-sm text-ink-soft">
          {item.signatures.map((s) => (
            <li key={`${s.name}${s.at}`} className="flex items-center gap-1">
              <Check className="size-4" aria-hidden />
              {t('handover.signedBy', { name: s.name, time: format.dateTime(s.at) })}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** On a person's own page: read and sign what the last shift left, and hand over your own. */
export function MyHandovers() {
  const t = useT('people')
  const toast = useToast()
  const errorText = useErrorText('people')
  const list = useApi(peopleApi.handovers, { live: ['people.handover'] })
  const sign = useAction(peopleApi.signHandover, { refreshes: [peopleApi.handovers] })
  const [writing, setWriting] = useState(false)
  return (
    <Card title={t('handover.title')}>
      <div className="grid gap-3">
        <Button size="lg" variant="secondary" className="justify-self-start" onClick={() => setWriting(true)}>
          {t('handover.write')}
        </Button>
        <QueryView query={list}>
          {(items) =>
            items.length === 0 ? (
              <p className="text-ink-soft">{t('handover.empty')}</p>
            ) : (
              <ul className="grid gap-3">
                {items.map((item) => (
                  <li key={item.id} className="grid gap-2 border-line border-t pt-3" data-testid="handover">
                    <HandoverText item={item} />
                    {!item.mine && !item.signedByMe && (
                      <Button
                        size="lg"
                        className="justify-self-start"
                        busy={sign.isPending && sign.variables?.params?.id === item.id}
                        onClick={() =>
                          sign.mutate(
                            { params: { id: item.id } },
                            { onError: (e) => toast('error', errorText(e)) },
                          )
                        }
                      >
                        {t('handover.sign')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </QueryView>
      </div>
      {writing && <WriteHandover onClose={() => setWriting(false)} />}
    </Card>
  )
}

function WriteHandover({ onClose }: { onClose: () => void }) {
  const t = useT('people')
  const errorText = useErrorText('people')
  // One id for this sheet: pressed twice on a weak line, it is one handover.
  const [id] = useState(newId)
  const [form, setForm] = useState({ broke: '', ranOut: '', unhappy: '', other: '' })
  const write = useAction(peopleApi.writeHandover, { refreshes: [peopleApi.handovers], onDone: onClose })
  const empty = PARTS.every((part) => !form[part].trim())
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={t('handover.write')}
      footer={
        <Button size="lg" busy={write.isPending} onClick={() => write.mutate({ body: { id, ...form } })}>
          {t(empty ? 'handover.nothing' : 'handover.send')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <p className="text-ink-soft">{t('handover.hint')}</p>
        {write.error && (
          <p role="alert" className="text-danger">
            {errorText(write.error)}
          </p>
        )}
        {PARTS.map((part) => (
          <TextArea
            key={part}
            label={t(`handover.${part}`)}
            rows={2}
            maxLength={500}
            value={form[part]}
            onChange={(e) => setForm({ ...form, [part]: e.target.value })}
          />
        ))}
      </div>
    </Dialog>
  )
}
