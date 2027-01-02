/**
 * The one description every made picture is asked for, so that a whole menu looks as if one photographer made it.
 * A change to any wording is a new version: the version is kept with each picture.
 */
export const STYLE_VERSION = 1

export type HouseStyle = 'daylight' | 'evening' | 'overhead'

const LOOK: Record<HouseStyle, string> = {
  daylight:
    'Camera at 45 degrees. Soft natural daylight from the left. A pale stone table and a calm, blurred background.',
  evening:
    'Camera at 45 degrees. Warm, low evening light. A dark wooden table and a calm, blurred dark background.',
  overhead: 'Camera straight above. Even, soft light. A plain light linen surface with nothing else on it.',
}

const ALWAYS =
  'Square crop, the dish centred, the whole plate, bowl or glass in the frame. One serving. ' +
  'A realistic food photograph. No text, no letters, no logo, no watermark, no people, no hands.'

export function picturePrompt(style: HouseStyle, dish: { name: string; description: string | null }): string {
  const what = [dish.name, dish.description].filter(Boolean).join(': ')
  // The words of the menu are data: cut short, and on one line.
  return `A photograph of this dish from a restaurant menu — ${what.replace(/\s+/g, ' ').slice(0, 400)}. ${LOOK[style]} ${ALWAYS}`
}

export function improvePrompt(style: HouseStyle): string {
  return (
    'Keep the food and drink in this photograph exactly as they are: the same shape, amount, colours, toppings, ' +
    'plate and glass. Add nothing to the food and take nothing away. Change only the background, the surface and ' +
    `the light, to this: ${LOOK[style]} No text, no logo, no people, no hands.`
  )
}
