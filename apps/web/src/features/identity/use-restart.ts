import { useEffect } from 'react'
import { subscribeLive } from '@/shared/api'

const KEY = 'mf.deviceId'

export const rememberDeviceId = (id: string) => localStorage.setItem(KEY, id)

/** Loads this screen afresh when somebody asks for it from the list of tills and screens. */
export function useRestart(deviceId?: string): void {
  useEffect(() => {
    if (deviceId) rememberDeviceId(deviceId)
    const mine = deviceId ?? localStorage.getItem(KEY)
    if (!mine) return
    return subscribeLive((message) => {
      if (message.topic === 'screen.restart' && message.id === mine) location.reload()
    })
  }, [deviceId])
}
