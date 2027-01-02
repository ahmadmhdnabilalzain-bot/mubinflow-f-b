/**
 * The port for made pictures of a room. Only an image model stands behind it: nothing here, and nowhere else, draws a
 * picture by code. No service is connected yet; whoever connects one asks platform/ai for the key and the limit and
 * reports the cost there.
 */
export interface RoomPictureRequest {
  /** The venue's own approved photos of the place. */
  photos: readonly Buffer[]
  /** The layout in words: the room, what stands in it and the tables. */
  layout: string
}

export interface RoomPictureMaker {
  make(
    request: RoomPictureRequest,
  ): Promise<{ data: Buffer; mime: 'image/jpeg' | 'image/png' | 'image/webp' }>
}

let connected: RoomPictureMaker | null = null
export const setRoomPictureMaker = (maker: RoomPictureMaker | null) => {
  connected = maker
}
export const roomPictureMaker = (): RoomPictureMaker | null => connected
