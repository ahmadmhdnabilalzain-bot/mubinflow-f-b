import { nightlifeApi, type TerminalTask } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Dialog } from '@/shared/ui'

/** What to do by hand on a card terminal that is not connected, with the amount and the code to type. */
export function TerminalTasks({ tasks }: { tasks: readonly TerminalTask[] }) {
  const t = useT('nightlife')
  const format = useFormat()
  if (tasks.length === 0) return null
  return (
    <div className="rounded-card border-2 border-brand bg-surface p-3 text-start" role="alert">
      <ul className="grid gap-2">
        {tasks.map((task) => (
          <li key={`${task.action}-${task.code}`} className="text-lg font-semibold">
            {t(`terminal.${task.action}`, { amount: format.money(task.amountFils), code: task.code })}
            <span className="block text-sm font-normal text-ink-soft">
              <bdi>{task.name}</bdi>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Stays until somebody says they have seen to it. */
export function TerminalTasksDialog({
  tasks,
  onClose,
}: {
  tasks: readonly TerminalTask[]
  onClose: () => void
}) {
  const t = useT('nightlife')
  return (
    <Dialog
      open={tasks.length > 0}
      onClose={onClose}
      size="sm"
      title={t('terminal.title')}
      footer={
        <Button size="lg" onClick={onClose}>
          {t('terminal.done')}
        </Button>
      }
    >
      <TerminalTasks tasks={tasks} />
    </Dialog>
  )
}

/** On the pay screen once a bill is paid: the holds of its tab. */
export function OrderTerminalTasks({ orderId }: { orderId: string }) {
  const tasks = useApi(nightlifeApi.terminalTasks, { params: { id: orderId } })
  return <TerminalTasks tasks={tasks.data ?? []} />
}
