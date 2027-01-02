import { devicesApi } from '@mubinflow/contracts'
import { Scale } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { call, useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, useToast } from '@/shared/ui'

/** Asks the scale what is on it and hands over the grams. Shown only where a scale is set up. */
export function ScaleButton({ onWeight }: { onWeight: (grams: number) => void }) {
  const t = useT('devices')
  const toast = useToast()
  const [jobId, setJobId] = useState<string | null>(null)
  const done = useRef(onWeight)
  done.current = onWeight
  const ask = useAction(devicesApi.weigh, {
    onDone: ({ jobIds }) => (jobIds[0] ? setJobId(jobIds[0]) : toast('error', t('scale.none'))),
  })
  const job = useApi(devicesApi.job, {
    params: { id: jobId ?? '' },
    enabled: jobId !== null,
    live: ['printing'],
    every: jobId ? 1_000 : undefined,
  })
  useEffect(() => {
    if (!jobId || job.data?.id !== jobId) return
    if (job.data.state === 'done' && job.data.grams !== null) done.current(job.data.grams)
    else if (job.data.state === 'waiting' || job.data.state === 'sending') return
    else toast('error', t('scale.failed'))
    setJobId(null)
  }, [job.data, jobId, t, toast])
  // A scale that stays silent must not keep the button spinning.
  useEffect(() => {
    if (!jobId) return
    const give = setTimeout(() => {
      setJobId(null)
      toast('error', t('scale.failed'))
      void call(devicesApi.dismissJob, { params: { id: jobId } }).catch(() => undefined)
    }, 8_000)
    return () => clearTimeout(give)
  }, [jobId, t, toast])
  return (
    <Button
      size="lg"
      variant="secondary"
      busy={ask.isPending || jobId !== null}
      onClick={() => ask.mutate({ body: {} })}
      icon={<Scale className="size-5" aria-hidden />}
    >
      {t('scale.read')}
    </Button>
  )
}
