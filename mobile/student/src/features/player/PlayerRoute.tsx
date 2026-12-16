import { useEffect, useState } from "react";

import { useModel, useServices } from "../../services.tsx";
import { shouldCloseId } from "../id/routeGuard.ts";
import { LessonPlayer, type LessonPlayerProps } from "./LessonPlayer.tsx";
import { playbackPreferencesFor } from "./preferences.ts";

export type PlayerRouteProps<T> = Omit<LessonPlayerProps<T>, "service" | "scope" | "preferences" | "youtubeOrigin"> & {
  /** Leaves the player (no service, or the account it opened for ended). */
  onClose: () => void;
};

/**
 * The production player route body (a focused flow without the tab bar). Bound to the account signed in
 * when it opened: a sign-out, a rejected session or another account closes it at once, and the player
 * discards its credentials and unsaved ranges before the screen leaves.
 */
export function PlayerRoute<T>({ onClose, ...props }: PlayerRouteProps<T>) {
  const { session, playback } = useServices();
  const { scope } = useModel(session);
  const [owner] = useState(() => scope);
  const close = shouldCloseId(owner, scope, playback !== null);
  useEffect(() => {
    if (close) onClose();
  }, [close]); // eslint-disable-line react-hooks/exhaustive-deps
  if (close || !owner || !playback) return null;
  return <LessonPlayer {...props} service={playback.service} youtubeOrigin={playback.youtubeOrigin} scope={owner} preferences={playbackPreferencesFor(owner)} />;
}
