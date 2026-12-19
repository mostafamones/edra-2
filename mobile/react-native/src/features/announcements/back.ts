/** The announcements cover's own routes (one stack inside the cover). */
export type AnnouncementRoute =
  | 'list'
  | 'detail'
  | 'composer'
  | 'preview'
  | 'audiencePicker'
  | 'recordPicker'
  | 'reactors'
  | 'customEmoji'

/** What Back does on a route: go to a parent route, leave the composer (asking first when dirty), leave a detail, or close. */
export type AnnouncementBack =
  | Readonly<{ kind: 'route'; route: AnnouncementRoute }>
  | Readonly<{ kind: 'cancelComposer' }>
  | Readonly<{ kind: 'closeDetail' }>
  | Readonly<{ kind: 'close' }>

/** The Back step for a route, matching the header's Back/Cancel on each route. */
export function announcementBack(route: AnnouncementRoute): AnnouncementBack {
  switch (route) {
    case 'preview':
    case 'audiencePicker':
    case 'recordPicker':
      return { kind: 'route', route: 'composer' }
    case 'reactors':
    case 'customEmoji':
      return { kind: 'route', route: 'detail' }
    case 'composer':
      return { kind: 'cancelComposer' }
    case 'detail':
      return { kind: 'closeDetail' }
    case 'list':
      return { kind: 'close' }
  }
}
