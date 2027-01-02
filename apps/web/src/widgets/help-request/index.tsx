import { upkeepApi } from '@mubinflow/contracts'
import { LifeBuoy } from 'lucide-react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, useErrorText, useToast } from '@/shared/ui'

/** Support asks to press something here. Nothing happens until somebody at the venue says yes. */
export function HelpRequests() {
  const t = useT('upkeep')
  const toast = useToast()
  const errorText = useErrorText('upkeep')
  // Asked again every so often too: a request runs out without anybody saying so.
  const pending = useApi(upkeepApi.pendingHelp, { live: ['help'], every: 30_000 })
  const answer = useAction(upkeepApi.answerHelp, { refreshes: [upkeepApi.pendingHelp] })
  const reply = (id: string, allow: boolean) =>
    answer.mutate({ params: { id }, body: { allow } }, { onError: (e) => toast('error', errorText(e)) })
  return pending.data?.map((request) => (
    <div
      key={request.id}
      role="alertdialog"
      aria-label={t('help.title')}
      className="flex flex-wrap items-center gap-2 border-b border-line bg-warn-soft px-4 py-2"
    >
      <LifeBuoy className="size-5 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 font-medium">
        {t(`help.ask.${request.kind}`, { who: request.askedBy, name: request.targetName })}
      </p>
      <Button size="lg" busy={answer.isPending} onClick={() => reply(request.id, true)}>
        {t('help.allow')}
      </Button>
      <Button size="lg" variant="secondary" onClick={() => reply(request.id, false)}>
        {t('help.refuse')}
      </Button>
    </div>
  ))
}
