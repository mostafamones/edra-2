/** Which staff events raise a desktop notification (web push and the desktop app). A missing row means all on. */
export type DesktopAlerts = { messages: boolean; mentions: boolean; added: boolean };
export const DESKTOP_ALERTS_DEFAULT: DesktopAlerts = { messages: true, mentions: true, added: true };
export function parseDesktopAlerts(row: { desktop_messages?: boolean | null; desktop_mentions?: boolean | null; desktop_added?: boolean | null } | null): DesktopAlerts {
  return { messages: row?.desktop_messages ?? true, mentions: row?.desktop_mentions ?? true, added: row?.desktop_added ?? true };
}
