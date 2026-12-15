import { useEffect, useState } from "react";

import { useModel, useServices } from "../../services.tsx";
import { StudentIdHost } from "./StudentIdScreen.tsx";
import { shouldCloseId } from "./routeGuard.ts";

/**
 * The production ID route. Bound to the account signed in when it opened: a sign-out, a rejected session or
 * another account closes it at once, and its model drops the codes before the screen leaves.
 */
export function StudentIdRoute({ academyId, onClose }: { academyId: string | null; onClose: () => void }) {
  const { session, studentIds } = useServices();
  const { scope } = useModel(session);
  const [owner] = useState(() => scope);
  const close = shouldCloseId(owner, scope, studentIds !== null);
  useEffect(() => {
    if (close) onClose();
  }, [close]); // eslint-disable-line react-hooks/exhaustive-deps
  if (close || !owner || !studentIds) return null;
  return <StudentIdHost service={studentIds} scope={owner} academyId={academyId} onSignOut={() => void session.signOut()} />;
}
