import { useEffect, useState } from "react";

import { useHour12, useModel, useServices } from "../../services.tsx";
import { ProfileHost } from "./ProfileStack.tsx";

/**
 * Production Profile route bound to the account that opened it. Sign-out, a rejected session or an
 * account change closes it immediately so nothing from a previous account stays visible.
 */
export function ProfileRoute({
  onClose,
  onOpenStudentId,
}: {
  onClose: () => void;
  onOpenStudentId?: (academyId: string | null) => void;
}) {
  const { session, account, academies, studentIds, home, academicNotes, preferences, searchHistory, notifyAccountChanged } = useServices();
  const hour12 = useHour12();
  const { scope } = useModel(session);
  const [owner] = useState(() => scope);
  const close = !owner || !scope || owner !== scope || !scope.isActive || !account;

  useEffect(() => {
    if (close) onClose();
  }, [close]); // eslint-disable-line react-hooks/exhaustive-deps

  if (close || !owner || !account) return null;

  return (
    <ProfileHost
      service={account}
      academies={academies}
      ids={studentIds}
      home={home}
      preferences={preferences}
      searchHistory={searchHistory}
      scope={owner}
      academicNotesService={academicNotes}
      hour12={hour12}
      onClose={onClose}
      onOpenStudentId={onOpenStudentId}
      onSignOut={() => void session.signOut()}
      onAccountDeleted={async () => {
        await preferences.clearFor(owner.userId);
        await searchHistory.clearFor(owner.userId);
        await session.signOut();
      }}
      onProfileChanged={notifyAccountChanged}
    />
  );
}
