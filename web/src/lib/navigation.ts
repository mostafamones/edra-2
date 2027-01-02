import { useMemo } from 'react'
import { useLocation, useRouter as useTanStackRouter, redirect as routerRedirect, notFound as routerNotFound } from '@tanstack/react-router'
import { requiresDocumentNavigation } from './document-navigation'
import { manageSection, settingsNavigation, settingsSection } from './routing'

export function redirect(href: string, status = 307): never { throw routerRedirect({ href, statusCode: status }) }
export function notFound(): never { throw routerNotFound() }
type NavigateOptions = { scroll?: boolean; transitionTypes?: string[] }
function documentNavigation(href: string) { return typeof window !== 'undefined' && requiresDocumentNavigation(href, window.location.href) }
export function useRouter() {
  const router = useTanStackRouter()
  // Stable like Next's: callers list this object in effect dependencies.
  return useMemo(() => {
    const navigate = (href: string, replace = false, { scroll, transitionTypes }: NavigateOptions = {}) => {
      if (documentNavigation(href)) { if (replace) window.location.replace(href); else window.location.assign(href); return }
      // The router's location, not the address bar: under Settings the bar shows the masked `/manage/…` address.
      const current = new URL(router.latestLocation.publicHref, window.location.href)
      const url = new URL(href, current)
      const path = url.pathname + url.search + url.hash
      // Settings open over the current staff page instead of replacing it.
      const settings = settingsNavigation(path, current)
      void router.navigate({ href: settings?.href ?? path, mask: settings?.mask, replace, resetScroll: scroll, viewTransition: transitionTypes && { types: transitionTypes } } as never)
    }
    return {
      push: (href: string, options?: NavigateOptions) => navigate(href, false, options),
      replace: (href: string, options?: NavigateOptions) => navigate(href, true, options),
      // invalidate() alone keeps cached matches, so Back could paint another account's loader data.
      refresh: () => { router.clearCache(); return router.invalidate() },
      back: () => router.history.back(), forward: () => router.history.forward(),
      prefetch: (href: string) => { if (!documentNavigation(href)) { const url = new URL(href, window.location.href); void router.preloadRoute({ href: url.pathname + url.search + url.hash } as never).catch(() => {}) } },
    }
  }, [router])
}
export function usePathname() { return useLocation({ select: location => new URL(location.publicHref, 'http://localhost').pathname }) }
export function useHash() { return useLocation({ select: location => location.hash }) }
/** The settings section open over the page: `?settings=` once opened, or a `/manage/…` address before Home loads under it. */
export function useSettingsSection() {
  return useLocation({ select: location => settingsSection(new URLSearchParams(location.searchStr).get('settings')) ?? manageSection(new URL(location.publicHref, 'http://localhost').pathname)?.section ?? null })
}
export function useSearchParams() { const search = useLocation({ select: location => location.searchStr }); return useMemo(() => new URLSearchParams(search), [search]) }
