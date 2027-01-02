import { ApiError } from '@/shared/api'

/** A file and what it is, in one request: the link is checked before anything is kept. */
export async function sendSupplierFile(
  token: string,
  sent: { kind: 'delivery_note' | 'bill'; orderId: string; reference: string; file: File },
): Promise<void> {
  const form = new FormData()
  // The words go first: the server reads them as the file arrives.
  form.append('kind', sent.kind)
  form.append('orderId', sent.orderId)
  form.append('reference', sent.reference.trim())
  form.append('file', sent.file)
  const response = await fetch(`/api/purchasing/public/portal/${encodeURIComponent(token)}/file`, {
    method: 'POST',
    body: form,
  }).catch(() => {
    throw new ApiError(0, 'network', 'No connection to the server')
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new ApiError(
      response.status,
      data?.error?.code ?? 'unexpected',
      data?.error?.message ?? 'Upload failed',
    )
  }
}
