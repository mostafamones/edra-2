import { forwardRef, type AnchorHTMLAttributes, type MouseEvent } from 'react'
import { Link as RouterLink, useLocation, useRouter, type LinkProps } from '@tanstack/react-router'
import { settingsNavigation } from '@/lib/routing'
import { legacyDocumentPath } from '@/lib/document-navigation'
import { rememberCrumb } from '@/components/shared/breadcrumb-title'

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href: string | URL | { pathname?: string; query?: Record<string, unknown>; hash?: string }; replace?: boolean; scroll?: boolean; prefetch?: boolean | null
  /** The destination's title, shown in its breadcrumb while it loads. */
  crumb?: string }
function hrefString(href: Props['href']) {
  if (typeof href === 'string') return href
  if (href instanceof URL) return href.href
  const search = new URLSearchParams(Object.entries(href.query ?? {}).map(([key, value]) => [key, String(value)])).toString()
  return (href.pathname ?? '') + (search ? `?${search}` : '') + (href.hash ? `#${href.hash.replace(/^#/, '')}` : '')
}
const Link = forwardRef<HTMLAnchorElement, Props>(function Link({ href, replace, scroll, prefetch, crumb, ...rest }, ref) {
  const value = hrefString(href)
  const props = crumb ? { ...rest, onClick: (event: MouseEvent<HTMLAnchorElement>) => { rememberCrumb(value, crumb); rest.onClick?.(event) } } : rest
  // The Router's origin is the request's on the server, so SSR and hydration make the same decision.
  const router = useRouter({ warn: false })
  const origin = router?.origin
  const absolute = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(value)
  // Router resolves a bare `?page=2` from the root; a browser resolves it from the current URL.
  const target = router && (absolute || !value.startsWith('/')) ? new URL(value, new URL(router.latestLocation.publicHref, origin)) : null
  const internal = target ? target.pathname + target.search + target.hash : value
  if ((absolute && (!target || target.origin !== origin)) || legacyDocumentPath(internal)) return <a {...props} href={value} ref={ref} />
  // Router's typed `to` cannot express Edra's public hrefs; buildLocation parses `href` through the rewrite.
  const link = { ...props, href: internal, replace, resetScroll: scroll, preload: prefetch === false ? false : prefetch ? 'intent' : undefined } as unknown as LinkProps
  if (SETTINGS_PATH.test(internal)) return <SettingsLink link={link} internal={internal} ref={ref} />
  return <RouterLink {...link} ref={ref} />
})

const SETTINGS_PATH = /^\/[^/?#]+\/manage(?:[/?#]|$)/
/** Settings links open over the page they are clicked on, so they follow the current location. */
const SettingsLink = forwardRef<HTMLAnchorElement, { link: LinkProps; internal: string }>(function SettingsLink({ link, internal }, ref) {
  const current = useLocation({ select: location => location.publicHref })
  const url = new URL(current, 'http://localhost')
  const settings = settingsNavigation(internal, { pathname: url.pathname, search: url.search })
  return <RouterLink {...({ ...link, href: settings?.href ?? internal, mask: settings?.mask } as LinkProps)} ref={ref} />
})
export default Link
