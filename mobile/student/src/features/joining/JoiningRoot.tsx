import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import type { AcademiesService } from "../../api/academies.ts";
import type { AccountScope } from "../../core/scope.ts";
import { bookingFormUrl } from "../../links/deepLinks.ts";
import type { LinkIntake } from "../../links/intake.ts";
import type { PendingInvitation } from "../../links/pendingInvitation.ts";
import { useModel, type InvitationServices } from "../../services.tsx";
import { AcademyHost } from "../academy/AcademyLanding.tsx";
import { WelcomeScreen, useMotionPreference } from "../academy/WelcomeScreen.tsx";
import { postSetupDestination } from "../setup/destination.ts";
import { EnrollmentScreen } from "./EnrollmentScreen.tsx";
import { EmptyLanding, JoinOptionsScreen, JoinScreen, PasteInvitationSheet } from "./JoiningScreens.tsx";
import { JoinFlow, type JoinedAcademy } from "./joinFlow.ts";
import { JOIN_MESSAGES } from "./messages.ts";

export type JoiningRootProps = {
  /** Completed setup's answer: `join` (no academy yet) or `done` (at least one). */
  next: "join" | "done";
  scope: AccountScope;
  invitations: InvitationServices | null;
  /** The connected academies for the landing; without them, a connected account sees the empty landing. */
  academies?: AcademiesService | null;
  /** The production intake, or a preview intake over memory storage. */
  links: LinkIntake;
  openScanner: () => void;
  /** Opens a URL built by the app (the public booking form); never a scanned or pasted one. */
  openUrl: (url: string) => void;
  onSignOut: () => void;
  /** The service asked for global setup again (`setup_required`, `unverified`). */
  onSetupRequired: () => void;
  /** Replaces the enrollment screens (`EnrollmentScreen`). */
  enrollment?: (flow: JoinFlow, onCancel: () => void) => ReactNode;
  /** Replaces the welcome (`WelcomeScreen`); `done` opens the joined academy. */
  welcome?: (joined: JoinedAcademy, done: () => void) => ReactNode;
  /** Fixes the reduced-motion preference (previews); otherwise the system setting. */
  reduceMotion?: boolean;
  footer?: ReactNode;
};

/**
 * What follows completed setup for one account: joining a pending invitation, the join options (Scan QR
 * code, Paste invite link, Skip for now), the empty landing, or the selected academy. A new connection plays
 * the welcome first, then opens that academy with its sections staged in; an already connected academy
 * opens directly. Mounted per account scope, so nothing here (skip, a selection, a flow) reaches another account.
 */
export function JoiningRoot(props: JoiningRootProps) {
  const { next, scope, invitations, academies, links, openScanner, openUrl, onSignOut, onSetupRequired, welcome, reduceMotion, footer } = props;
  const { pending, lastEvent } = useModel(links);
  const reduced = useMotionPreference(reduceMotion);
  const [skipped, setSkipped] = useState(false);
  const [joined, setJoined] = useState<JoinedAcademy | null>(null);
  const [connected, setConnected] = useState(false);
  /** The academy to open (memory only, this signed-in session): the one just joined or last chosen. */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Remounts the landing so it reloads the list after another academy is joined. */
  const [landing, setLanding] = useState(0);
  const [entrance, setEntrance] = useState(false);
  const [pasting, setPasting] = useState(false);

  const notice =
    lastEvent?.type === "invalidInvitation" ? JOIN_MESSAGES.invalidLink : lastEvent?.type === "storageFailed" ? JOIN_MESSAGES.storageFailed : null;
  const paste = () => setPasting(true);
  const sheet = <PasteInvitationSheet visible={pasting} onClose={() => setPasting(false)} accept={(text) => links.accept(text)} />;
  const open = (academyId: string, staged: boolean) => {
    setJoined(null);
    setSelectedId(academyId);
    setConnected(true);
    setEntrance(staged);
    setLanding((value) => value + 1);
  };
  const onJoined = useCallback((value: JoinedAcademy) => {
    // Already connected opens the academy without a welcome; a new connection is welcomed first.
    if (value.alreadyConnected) open(value.academy.id, false);
    else setJoined(value);
  }, []);
  const enrollment =
    props.enrollment ?? ((flow: JoinFlow, onCancel: () => void) => <EnrollmentScreen flow={flow} onCancel={onCancel} footer={footer} />);

  let content: ReactNode;
  if (joined) {
    const done = () => open(joined.academy.id, reduced === false);
    content = welcome ? welcome(joined, done) : <WelcomeScreen joined={joined} onDone={done} reduceMotion={reduced ?? undefined} />;
  } else if (pending && invitations) {
    content = (
      <JoinHost
        key={`${pending.kind}:${pending.receivedAt}:${pending.token.slice(0, 8)}`}
        scope={scope}
        invitation={pending}
        invitations={invitations}
        clear={(invitation) => links.clearIfPending(invitation)}
        onJoined={onJoined}
        onSetupRequired={onSetupRequired}
        onScan={openScanner}
        onPaste={paste}
        openUrl={openUrl}
        enrollment={enrollment}
        onSignOut={onSignOut}
        footer={footer}
      />
    );
  } else if (postSetupDestination(connected ? "done" : next, false) === "joinOptions") {
    content = skipped ? (
      <EmptyLanding onScan={openScanner} onPaste={paste} onSignOut={onSignOut} notice={notice} footer={footer} />
    ) : (
      <JoinOptionsScreen onScan={openScanner} onPaste={paste} onSkip={() => setSkipped(true)} onSignOut={onSignOut} notice={notice} footer={footer} />
    );
  } else if (academies) {
    content = (
      <AcademyHost
        key={landing}
        service={academies}
        scope={scope}
        preferredId={selectedId}
        onSelect={setSelectedId}
        entrance={entrance}
        onScan={openScanner}
        onPaste={paste}
        onSignOut={onSignOut}
        notice={notice}
        footer={footer}
      />
    );
  } else {
    content = <EmptyLanding onScan={openScanner} onPaste={paste} onSignOut={onSignOut} notice={notice} footer={footer} />;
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
  enrollment: (flow: JoinFlow, onCancel: () => void) => ReactNode;
  onSignOut: () => void;
  footer?: ReactNode;
};

/** One `JoinFlow` per account and invitation: a newer invitation or another account gets a new flow. */
function JoinHost({ scope, invitation, invitations, clear, onJoined, onSetupRequired, onScan, onPaste, openUrl, enrollment, onSignOut, footer }: JoinHostProps) {
  const [flow] = useState(() => new JoinFlow({ join: invitations.join, preview: invitations.preview, scope, invitation, clear }));
  useModel(flow);
  const report = useRef(onJoined);
  report.current = onJoined;
  useEffect(() => {
    // Reported synchronously with the acknowledgment, before clearing the invitation can unmount this host.
    let reported = false;
    const unsubscribe = flow.subscribe(() => {
      if (!reported && flow.phase === "connected" && flow.joined) {
        reported = true;
        report.current(flow.joined);
      }
    });
    flow.start();
    return () => {
      unsubscribe();
      flow.dispose();
    };
  }, [flow]);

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
