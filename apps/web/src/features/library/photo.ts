import { libraryApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { uploadFile, useAction } from '@/shared/api'
import { useErrorText, useToast } from '@/shared/ui'

/**
 * A new photo of a dish: stored as taken, then cropped to the plate and brightened. The one as taken is kept, so the
 * person can go back to it.
 */
export function useDishPhoto(onReady: (fileId: string) => void) {
  const toast = useToast()
  const errorText = useErrorText('library')
  const prepare = useAction(libraryApi.preparePhoto)
  const [busy, setBusy] = useState(false)
  /** The upload as it came, while a cropped one stands in its place. */
  const [taken, setTaken] = useState<string | null>(null)

  const crop = async (fileId: string) => {
    setBusy(true)
    try {
      const made = await prepare.mutateAsync({ body: { fileId } })
      setTaken(fileId)
      onReady(made.fileId)
    } catch (error) {
      toast('error', errorText(error))
    } finally {
      setBusy(false)
    }
  }
  const take = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const { id } = await uploadFile(file, { isPublic: true })
      onReady(id)
      await crop(id)
    } catch (error) {
      toast('error', errorText(error))
      setBusy(false)
    }
  }
  const asTaken = () => {
    if (taken) onReady(taken)
    setTaken(null)
  }
  return { busy, taken, take, crop, asTaken }
}
