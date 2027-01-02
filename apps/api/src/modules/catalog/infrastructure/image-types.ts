export interface PictureRequest {
  prompt: string
  /** The venue's own photo, when it is to be improved rather than a picture made from words. */
  photo?: { data: Buffer; mime: string } | undefined
  count: number
}

export interface ImageCall {
  request: PictureRequest
  account: { apiKey: string; model: string }
  fetcher: typeof fetch
}

/** Gives the pictures that came back. Throws AiError when none did. */
export type ImageAdapter = (call: ImageCall) => Promise<Buffer[]>
