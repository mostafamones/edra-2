import { useCallback, useEffect, useState, type ReactNode } from "react";

import type { AcademiesService } from "../../api/academies.ts";
import type { AccountScope } from "../../core/scope.ts";
import { bookingFormUrl } from "../../links/deepLinks.ts";
import type { LinkIntake } from "../../links/intake.ts";
import { invitationKey, type PendingInvitation } from "../../links/pendingInvitation.ts";
import { useModel, type InvitationServices } from "../../services.tsx";
import { WelcomeScreen, useMotionPreference } from "../academy/WelcomeScreen.tsx";
import { EmptyHome } from "../home/EmptyHome.tsx";
import { HomeHost } from "../home/HomeScreen.tsx";
import type { HomeSeams } from "../home/seams.ts";
import { academySelection, type HomeSelection } from "../home/selection.ts";
import { postSetupDestination } from "../setup/destination.ts";
import { EnrollmentScreen } from "./EnrollmentScreen.tsx";
import { JoinOptionsScreen, JoinScreen, PasteInvitationSheet } from "./JoiningScreens.tsx";
import { JoinFlow, type JoinedAcademy } from "./joinFlow.ts";
import { JOIN_MESSAGES } from "./messages.ts";

export type JoiningRootProps = {
  /** Completed setup's answer: `join` (no academy yet) or `done` (at least one). */
  next: "join" | "done";
  scope: AccountScope;
  invitations: InvitationServices | null;
  /** The connected academies for Home; without them, a connected account sees empty Home. */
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
  /** Later milestones' Home seams (summary, notifications, ID, content, tabs); unbound seams hide their controls. */
  home?: HomeSeams;
  /** Fixes the reduced-motion preference (previews); otherwise the system setting. */
  reduceMotion?: boolean;
  footer?: ReactNode;
};

/**
 * What follows completed setup for one account: joining a pending invitation, the join options (Scan QR
 * code, Paste invite link, Skip for now), empty Home, or Home in the native shell. A new connection plays
 * the welcome first, then opens Home on that academy with its sections staged in; an already connected
 * academy opens directly. Mounted per account scope, so nothing here (skip, a selection, a flow) reaches another account.
 */
export function JoiningRoot(props: JoiningRootProps) {
  const { next, scope, invitations, academies, links, openScanner, openUrl, onSignOut, onSetupRequired, welcome, home, reduceMotion, footer } = props;
  const { pending, lastEvent } = useModel(links);
  const reduced = useMotionPreference(reduceMotion);
  const [skipped, setSkipped] = useState(false);
  const [joined, setJoined] = useState<JoinedAcademy | null>(null);
  const [connected, setConnected] = useState(false);
  /** What Home opens (memory only, this signed-in session): the academy just joined, or the last choice. */
  const [selection, setSelection] = useState<HomeSelection | null>(null);
  /** Remounts Home so it reloads the list after another academy is joined. */
  const [landing, setLanding] = useState(0);
  const [entrance, setEntrance] = useState(false);
  // Once another invitation takes over, returning to the same academy is an ordinary visit.
  useEffect(() => {
    if (pending && !joined) setEntrance(false);
  }, [pending, joined]);
  const [pasting, setPasting] = useState(false);

  const [initialSequence] = useState(lastEvent?.sequence ?? 0);
  const event = lastEvent && lastEvent.sequence > initialSequence ? lastEvent : null;
  const notice = event?.type === "invalidInvitation" ? JOIN_MESSAGES.invalidLink : event?.type === "storageFailed" ? JOIN_MESSAGES.storageFailed : null;
  const paste = () => setPasting(true);
  const sheet = <PasteInvitationSheet visible={pasting} onClose={() => setPasting(false)} accept={(text) => links.accept(text)} />;
  const open = (academyId: string, staged: boolean) => {
    setJoined(null);
    setSelection(academySelection(academyId));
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
    props.enrollment ?? ((flow: JoinFlow, onCancel: () => void) => <EnrollmentScreen flow={flow} onCancel={onCancel} onSignOut={onSignOut} footer={footer} />);

  let content: ReactNode;
  if (joined) {
    const done = () => open(joined.academy.id, reduced === false);
    content = welcome ? welcome(joined, done) : <WelcomeScreen joined={joined} onDone={done} reduceMotion={reduced ?? undefined} />;
  } else if (pending && invitations) {
    content = (
      <JoinHost
        key={invitationKey(pending)}
        scope={scope}
        invitation={pending}
        invitations={invitations}
        clear={(invitation, reason) => links.clearIfPending(invitation, reason)}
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
      <EmptyHome scope={scope} summarySource={home?.summary} onOpenProfile={home?.profile?.open} onScan={openScanner} onPaste={paste} onSignOut={onSignOut} notice={notice} footer={footer} />
    ) : (
      <JoinOptionsScreen onScan={openScanner} onPaste={paste} onSkip={() => setSkipped(true)} onSignOut={onSignOut} notice={notice} footer={footer} />
    );
  } else if (academies) {
    content = (
      <HomeHost
        key={landing}
        service={academies}
        scope={scope}
        preferred={selection}
        onSelect={setSelection}
        entrance={entrance}
        onScan={openScanner}
        onPaste={paste}
        onSignOut={onSignOut}
        notice={notice}
        seams={home}
        footer={footer}
      />
    );
  } else {
    content = <EmptyHome scope={scope} summarySource={home?.summary} onOpenProfile={home?.profile?.open} onScan={openScanner} onPaste={paste} onSignOut={onSignOut} notice={notice} footer={footer} />;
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
  clear: (invitation: PendingInvitation, reason?: "invalid") => Promise<void>;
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
  const [flow] = useState(() => new JoinFlow({
    join: invitations.join, preview: invitations.preview, scope, invitation, clear, onConnected: onJoined,
  }));
  useEffect(() => {
    flow.start();
    return () => flow.dispose();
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
