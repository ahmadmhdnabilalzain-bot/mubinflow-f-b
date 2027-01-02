import { devicesApi, type PrintJob } from '@mubinflow/contracts'
import { PrinterCheck } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Dialog, useErrorText, useToast } from '@/shared/ui'

const REFRESH = [devicesApi.jobs]

/** Says on every work screen, within seconds, that a page did not come out, and lets anyone there deal with it. */
export function PrintProblems() {
  return useSession().can('devices.print') ? <Strip /> : null
}

const what = (job: PrintJob) => {
  if (job.kind === 'page') return 'problem.page'
  return job.state === 'failed'
    ? 'problem.failed'
    : job.state === 'unsure'
      ? 'problem.unsure'
      : 'problem.waiting'
}
/** A drawer kick and a buzzer call are not paper: nothing to show or to send to a printer. */
const isPaper = (job: PrintJob) => job.kind !== 'drawer' && job.kind !== 'page'

function Strip() {
  const t = useT('devices')
  const problems = useApi(devicesApi.jobs, {
    query: { show: 'problems' },
    live: ['printing'],
    every: 5_000,
  })
  const [open, setOpen] = useState(false)
  const first = problems.data?.[0]
  if (!first) return null
  const more = (problems.data?.length ?? 1) - 1
  return (
    <>
      <div role="alert" className="flex flex-wrap items-center gap-2 bg-warn-soft px-4 py-2 text-warn">
        <PrinterCheck className="size-5 shrink-0" aria-hidden />
        <p className="me-auto font-semibold">
          {t(what(first), { title: first.title })}
          {first.printerName && (
            <span className="ms-2 font-normal">{t('problem.on', { name: first.printerName })}</span>
          )}
          {more > 0 && <span className="ms-2 font-normal">{t('problem.more', { count: more })}</span>}
        </p>
        <Button size="lg" variant="secondary" onClick={() => setOpen(true)}>
          {t('problem.show')}
        </Button>
      </div>
      {open && <Problems jobs={problems.data ?? []} onClose={() => setOpen(false)} />}
    </>
  )
}

function Problems({ jobs, onClose }: { jobs: PrintJob[]; onClose: () => void }) {
  const t = useT('devices')
  return (
    <Dialog open onClose={onClose} title={t('job.title')}>
      <ul className="grid gap-4">
        {jobs.map((job) => (
          <Problem key={job.id} job={job} />
        ))}
      </ul>
    </Dialog>
  )
}

function Problem({ job }: { job: PrintJob }) {
  const t = useT('devices')
  const toast = useToast()
  const errorText = useErrorText('devices')
  const navigate = useNavigate()
  const { can } = useSession()
  // Choosing another printer needs the list of printers, which only people who set them up may read.
  const hardware = useApi(devicesApi.hardware, { enabled: can('devices.manage') })
  const retry = useAction(devicesApi.retryJob, { refreshes: REFRESH })
  const dismiss = useAction(devicesApi.dismissJob, { refreshes: REFRESH })
  const onError = (e: unknown) => toast('error', errorText(e))
  const others = (hardware.data?.peripherals ?? []).filter(
    (p) => p.kind === 'printer' && p.id !== job.printerId,
  )
  return (
    <li className="grid gap-2 border-b border-line pb-4 last:border-0 last:pb-0">
      <p className="font-semibold">{t(what(job), { title: job.title })}</p>
      {job.printerName && (
        <p className="text-sm text-ink-soft">{t('problem.on', { name: job.printerName })}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {job.kind !== 'drawer' && (
          <Button
            size="lg"
            busy={retry.isPending}
            onClick={() => retry.mutate({ params: { id: job.id }, body: {} }, { onError })}
          >
            {job.kind === 'page'
              ? t('problem.ring_again')
              : job.state === 'unsure'
                ? t('problem.copy')
                : t('problem.again')}
          </Button>
        )}
        {isPaper(job) && others.length > 0 && (
          <select
            aria-label={t('problem.elsewhere')}
            className="min-h-14 rounded-control border border-line bg-surface px-3"
            value=""
            onChange={(e) =>
              retry.mutate({ params: { id: job.id }, body: { printerId: e.target.value } }, { onError })
            }
          >
            <option value="">{t('problem.elsewhere')}</option>
            {others.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        {isPaper(job) && (
          <Button size="lg" variant="secondary" onClick={() => navigate(`/print/job/${job.id}`)}>
            {t('job.print_here')}
          </Button>
        )}
        <Button
          size="lg"
          variant="quiet"
          onClick={() => dismiss.mutate({ params: { id: job.id } }, { onError })}
        >
          {t('problem.handled')}
        </Button>
      </div>
    </li>
  )
}
