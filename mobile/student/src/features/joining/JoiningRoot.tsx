import { useEffect, useRef, useState, type ReactNode } from "react";

import type { AccountScope } from "../../core/scope.ts";
import { bookingFormUrl } from "../../links/deepLinks.ts";
import type { LinkIntake } from "../../links/intake.ts";
import type { PendingInvitation } from "../../links/pendingInvitation.ts";
import { useModel, type InvitationServices } from "../../services.tsx";
import { SignedInScreen } from "../auth/SignedInScreen.tsx";
import { postSetupDestination } from "../setup/destination.ts";
import { EmptyLanding, JoinOptionsScreen, JoinScreen, JoinedScreen, PasteInvitationSheet } from "./JoiningScreens.tsx";
import { JoinFlow, type JoinedAcademy } from "./joinFlow.ts";
import { JOIN_MESSAGES } from "./messages.ts";

export type JoiningRootProps = {
  /** Completed setup's answer: `join` (no academy yet) or `done` (at least one). */
  next: "join" | "done";
  scope: AccountScope;
  invitations: InvitationServices | null;
  /** The production intake, or a preview intake over memory storage. */
  links: LinkIntake;
  openScanner: () => void;
  /** Opens a URL built by the app (the public booking form); never a scanned or pasted one. */
  openUrl: (url: string) => void;
  onSignOut: () => void;
  /** The service asked for global setup again (`setup_required`, `unverified`). */
  onSetupRequired: () => void;
  /** Enrollment screens (milestone 08). */
  enrollment?: (flow: JoinFlow) => ReactNode;
  /** The welcome transition (milestone 08); `done` continues to Home. */
  welcome?: (joined: JoinedAcademy, done: () => void) => ReactNode;
  footer?: ReactNode;
};

/**
 * What follows completed setup for one account: joining a pending invitation, the join options (Scan QR
 * code, Paste invite link, Skip for now), the minimal empty landing, or the Home placeholder. Mounted per
 * account scope, so nothing here (skip, a connection, a flow) reaches another account.
 */
export function JoiningRoot(props: JoiningRootProps) {
  const { next, scope, invitations, links, openScanner, openUrl, onSignOut, onSetupRequired, enrollment, welcome, footer } = props;
  const { pending, lastEvent } = useModel(links);
  const [skipped, setSkipped] = useState(false);
  const [joined, setJoined] = useState<JoinedAcademy | null>(null);
  const [connected, setConnected] = useState(false);
  const [pasting, setPasting] = useState(false);

  const notice =
    lastEvent?.type === "invalidInvitation" ? JOIN_MESSAGES.invalidLink : lastEvent?.type === "storageFailed" ? JOIN_MESSAGES.storageFailed : null;
  const paste = () => setPasting(true);
  const sheet = <PasteInvitationSheet visible={pasting} onClose={() => setPasting(false)} accept={(text) => links.accept(text)} />;

  let content: ReactNode;
  if (joined) {
    const done = () => {
      setJoined(null);
      setConnected(true);
    };
    content = welcome ? welcome(joined, done) : <JoinedScreen joined={joined} onContinue={done} footer={footer} />;
  } else if (pending && invitations) {
    content = (
      <JoinHost
        key={`${pending.kind}:${pending.receivedAt}:${pending.token.slice(0, 8)}`}
        scope={scope}
        invitation={pending}
        invitations={invitations}
        clear={(invitation) => links.clearIfPending(invitation)}
        onJoined={setJoined}
        onSetupRequired={onSetupRequired}
        onScan={openScanner}
        onPaste={paste}
        openUrl={openUrl}
        enrollment={enrollment}
        onSignOut={onSignOut}
        footer={footer}
      />
    );
  } else {
    switch (postSetupDestination(connected ? "done" : next, false)) {
      case "joinOptions":
        content = skipped ? (
          <EmptyLanding onScan={openScanner} onPaste={paste} onSignOut={onSignOut} notice={notice} footer={footer} />
        ) : (
          <JoinOptionsScreen onScan={openScanner} onPaste={paste} onSkip={() => setSkipped(true)} onSignOut={onSignOut} notice={notice} footer={footer} />
        );
        break;
      default:
        // Home (Phase 3) replaces this placeholder.
        content = <SignedInScreen onSignOut={onSignOut} footer={footer} />;
    }
  }
  return (
    <>
      {content}
      {sheet}
    </>
  );
}

type JoinHostProps = {
  scope: AccountScope;
  invitation: PendingInvitation;
  invitations: InvitationServices;
  clear: (invitation: PendingInvitation) => Promise<void>;
  onJoined: (joined: JoinedAcademy) => void;
  onSetupRequired: () => void;
  onScan: () => void;
  onPaste: () => void;
  openUrl: (url: string) => void;
  enrollment?: (flow: JoinFlow) => ReactNode;
  onSignOut: () => void;
  footer?: ReactNode;
};

/** One `JoinFlow` per account and invitation: a newer invitation or another account gets a new flow. */
function JoinHost({ scope, invitation, invitations, clear, onJoined, onSetupRequired, onScan, onPaste, openUrl, enrollment, onSignOut, footer }: JoinHostProps) {
  const [flow] = useState(() => new JoinFlow({ join: invitations.join, preview: invitations.preview, scope, invitation, clear }));
  const { phase, joined } = useModel(flow);
  const reported = useRef(false);
  useEffect(() => {
    flow.start();
    return () => flow.dispose();
  }, [flow]);
  useEffect(() => {
    if (phase === "connected" && joined && !reported.current) {
      reported.current = true;
      onJoined(joined);
    }
  }, [phase, joined, onJoined]);

  const bookingForm = bookingFormUrl(invitations.origin, invitation);
  return (
    <JoinScreen
      flow={flow}
      onCancel={() => void clear(invitation)}
      onScan={onScan}
      onPaste={onPaste}
      onOpenBookingForm={bookingForm ? () => openUrl(bookingForm) : undefined}
      enrollment={enrollment}
      onContinueSetup={onSetupRequired}
      onSignOut={onSignOut}
      footer={footer}
    />
  );
}

