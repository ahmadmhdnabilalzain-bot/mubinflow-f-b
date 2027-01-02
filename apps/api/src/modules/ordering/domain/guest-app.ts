/** What a phone is told when it installs a venue's guest pages as an app. */

export interface AppIdentity {
  name: string
  nameAr: string | null
  color: string
}

export const ICON_SIZES = [180, 192, 512] as const
export type IconSize = (typeof ICON_SIZES)[number]

export function manifestOf(identity: AppIdentity, branchId: string, language: 'en' | 'ar') {
  const name = (language === 'ar' && identity.nameAr) || identity.name
  const icon = (size: IconSize, purpose: 'any' | 'maskable') => ({
    src: `/api/guest/app/${branchId}/icon-${size}.png`,
    sizes: `${size}x${size}`,
    type: 'image/png',
    purpose,
  })
  return {
    id: `/order/${branchId}`,
    name,
    // Under the icon there is room for about a dozen letters.
    short_name: name.length > 12 ? (name.split(' ')[0] ?? name) : name,
    lang: language,
    dir: language === 'ar' ? 'rtl' : 'ltr',
    start_url: `/order/${branchId}`,
    // The booking and loyalty pages are part of the same app.
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: identity.color,
    icons: [icon(192, 'any'), icon(512, 'any'), icon(512, 'maskable')],
  }
}
