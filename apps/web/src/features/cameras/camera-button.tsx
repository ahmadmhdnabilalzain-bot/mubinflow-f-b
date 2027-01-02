import { type CameraEvent, insightsApi } from '@mubinflow/contracts'
import { Video } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Dialog, useErrorText, useToast } from '@/shared/ui'

/** Opens the venue's own cameras at the minute of an event. Shown only to those with the right, where one is set up. */
export function CameraButton({ event }: { event: CameraEvent }) {
  const { can } = useSession()
  return can('insights.cameras') ? <Look event={event} /> : null
}

function Look({ event }: { event: CameraEvent }) {
  const t = useT('insights')
  const toast = useToast()
  const errorText = useErrorText('insights')
  const here = useApi(insightsApi.camerasHere)
  const open = useAction(insightsApi.openCameras)
  const [links, setLinks] = useState<{ name: string; url: string }[] | null>(null)
  if (!here.data?.count) return null
  const look = () => {
    // With one camera the window is opened at the tap itself, or the browser would block it after the wait.
    const tab = here.data?.count === 1 ? window.open('', '_blank') : null
    if (tab) tab.opener = null
    open.mutate(
      { body: event },
      {
        onSuccess: ({ links: found }) => {
          const [first] = found
          if (tab && first) tab.location.href = first.url
          else setLinks(found)
        },
        onError: (e) => {
          tab?.close()
          toast('error', errorText(e))
        },
      },
    )
  }
  return (
    <>
      <Button
        variant="quiet"
        size="sm"
        busy={open.isPending}
        icon={<Video className="size-4" aria-hidden />}
        onClick={look}
      >
        {t('camera.look')}
      </Button>
      <Dialog open={links !== null} onClose={() => setLinks(null)} title={t('camera.look')}>
        <ul className="grid gap-2">
          {links?.map((link) => (
            <li key={link.name}>
              <a className="font-medium underline" href={link.url} target="_blank" rel="noopener noreferrer">
                {link.name}
              </a>
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  )
}
