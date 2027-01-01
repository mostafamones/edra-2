import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon } from "@hugeicons/core-free-icons";

import { SettingsGroup } from "@/components/shared/settings-group";
import { SettingsSkeleton, SkeletonGroup, SkeletonRow } from "@/components/shared/settings-skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useHash } from "@/lib/navigation";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/modules/auth";

import { useDesktopAlerts, useTimeFormat, useWeekStart } from "../preferences";
import { AiAssistantSettings, useAiAssistants } from "./ai-assistants";
import { AppearanceSettings } from "./appearance";
import { DesktopAlertSettings } from "./desktop-alerts";
import { WeekStartSettings } from "./week-start";
import { accountQueryKeys, useAccountContacts, useAccountProfile } from "../queries";
import { ContactChange } from "./contact";
import { AccountDeletion } from "./delete";
import { ProfileNames } from "./names";
import { PasswordChange } from "./password";
import { ProfilePicture } from "./picture";
import { DisplaySettings } from "./display";

/** Which part of the account a page shows. Staff split it across Account, Preferences and Security; students see it all. */
export type AccountSettingsPage = "all" | "profile" | "preferences" | "security";

/** Personal account settings, shared by the staff Account, Preferences and Security pages and the student `/profile` page. */
export function AccountSettings({ staff = false, page = "all" }: { staff?: boolean; page?: AccountSettingsPage }) {
  const { user } = useAuth();
  const { profile, name, avatarUrl, isLoading, error, refetch } = useAccountProfile();
  const contacts = useAccountContacts();
  // Display reads the time format; waiting for it keeps the page appearing as one.
  const timeFormat = useTimeFormat();
  const weekStart = useWeekStart();
  // AI assistant connections are a staff Account (profile) section.
  const assistants = useAiAssistants(page === "profile");
  // Desktop alerts are staff settings on the Preferences page only.
  const desktopAlerts = useDesktopAlerts(page === "preferences");
  const queryClient = useQueryClient();
  const resumed = (purpose: string) => contacts.data?.operations.find((operation) => operation.purpose === purpose) ?? null;
  const failed = Boolean(error || contacts.error);
  const ready = Boolean(user && !isLoading && profile && contacts.data && !timeFormat.isPending && !weekStart.isPending && (page !== "preferences" || !desktopAlerts.isPending) && (page !== "profile" || !assistants.isPending));
  const hash = useHash();
  // Search menu commands link to a control by id (e.g. #profile-picture); focusing it also scrolls it into view.
  useEffect(() => { if (ready && hash) document.getElementById(hash.replace(/^#/, ""))?.focus(); }, [ready, hash]);

  // The sections load after the page, so a #notifications link scrolls once they exist.
  useEffect(() => {
    if (ready && staff && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [ready, staff]);

  async function contactChanged(loginPhone: boolean) {
    // A new login phone reaches the session's user (header, menus) only through a refreshed token.
    if (loginPhone) await createClient().auth.refreshSession();
    await queryClient.invalidateQueries({ queryKey: [...accountQueryKeys.all, "contacts"] });
  }

  // The account phone is part of Phone for students and of Sign-in for staff.
  const loginPhone = user && contacts.data?.loginPhone ? (
    // Keyed by account and current value so a switch or a completed change starts clean.
    <ContactChange key={`${user.id}:${contacts.data.loginPhone}`} purpose="login_phone" label="Account phone"
      current={contacts.data.loginPhone} resumed={resumed("login_phone")} onChanged={() => contactChanged(true)} />
  ) : null;

  function retry() {
    if (error) void refetch();
    if (contacts.error) void contacts.refetch();
  }

  return (
    <main className="page-shell min-w-0">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
        <h1 className="sr-only">Account</h1>
        {failed ? (
          <Alert variant="destructive" className="items-center *:[svg]:translate-y-0">
            <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} aria-hidden="true" />
            <AlertDescription className="flex flex-wrap items-center gap-3">
              {error ? "Couldn’t load your profile." : "Couldn’t load your phone numbers."}
              <Button size="sm" variant="outline" onClick={retry}>Try again</Button>
            </AlertDescription>
          </Alert>
        ) : !ready || !user || !profile || !contacts.data ? (
          <AccountSettingsSkeleton staff={staff} page={page} />
        ) : (
          <>
            {(page === "all" || page === "profile") && (
              <SettingsGroup title="Profile">
                <ProfilePicture userId={user.id} profile={profile} name={name} avatarUrl={avatarUrl} />
                {/* Keyed by account so a switch never shows the previous account's draft. */}
                <ProfileNames key={user.id} userId={user.id} profile={profile} />
              </SettingsGroup>
            )}
            {page === "profile" && (
              <section id="ai-assistants" tabIndex={-1} className="flex flex-col gap-8 outline-none">
                <AiAssistantSettings key={`assistants:${user.id}`} />
              </section>
            )}
            {page === "all" && (
              <SettingsGroup title="Phone">
                {loginPhone}
                {contacts.data.parentPhone && (
                  <ContactChange key={`${user.id}:${contacts.data.parentPhone}`} purpose="parent_phone" label="Parent phone"
                    current={contacts.data.parentPhone} resumed={resumed("parent_phone")} onChanged={() => contactChanged(false)} />
                )}
              </SettingsGroup>
            )}
            {(page === "all" || page === "preferences") && (
              <SettingsGroup title="Appearance">
                <AppearanceSettings />
              </SettingsGroup>
            )}
            {(page === "all" || page === "preferences") && (
              <SettingsGroup title="Display">
                <DisplaySettings key={`display:${user.id}`} />
                {/* Staff calendars and date pickers follow it; the student portal's calendar keeps Sunday. */}
                {page === "preferences" && <WeekStartSettings key={`week:${user.id}`} />}
              </SettingsGroup>
            )}
            {page === "preferences" && (
              <section id="notifications" tabIndex={-1} className="outline-none">
                <SettingsGroup title="Desktop notifications">
                  <DesktopAlertSettings key={`alerts:${user.id}`} />
                </SettingsGroup>
              </section>
            )}
            {page === "all" && (
              <SettingsGroup title="Security">
                <PasswordChange key={`password:${user.id}`} />
                <AccountDeletion key={`delete:${user.id}`} />
              </SettingsGroup>
            )}
            {page === "security" && (
              <>
                <SettingsGroup title="Sign-in">
                  {loginPhone}
                  <PasswordChange key={`password:${user.id}`} />
                </SettingsGroup>
                <SettingsGroup title="Account">
                  <AccountDeletion key={`delete:${user.id}`} />
                </SettingsGroup>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}

function AccountSettingsSkeleton({ staff, page }: { staff: boolean; page: AccountSettingsPage }) {
  const all = page === "all";
  return (
    <SettingsSkeleton label="Loading account settings">
      {(all || page === "profile") && (
        <SkeletonGroup title="w-16">
          <div className="flex items-center gap-4 px-6 py-5">
            <Skeleton className="size-16 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1"><Skeleton className="h-5 w-36" /></div>
            <Skeleton className="h-8 w-32 shrink-0" />
          </div>
          <SkeletonRow title="w-20" control="h-8 w-48 sm:w-64" />
          <SkeletonRow title="w-24" control="h-8 w-48 sm:w-64" />
        </SkeletonGroup>
      )}
      {page === "profile" && <>
        <SkeletonGroup title="w-28"><SkeletonRow title="w-28" description="w-64" control="h-8 w-56" /></SkeletonGroup>
        <SkeletonGroup title="w-40"><SkeletonRow title="w-40" description="w-48" control="h-8 w-24" /></SkeletonGroup>
      </>}
      {all && (
        <SkeletonGroup title="w-14">
          <SkeletonRow title="w-28" description="w-32" />
        </SkeletonGroup>
      )}
      {(all || page === "preferences") && (
        <SkeletonGroup title="w-24">
          <SkeletonRow title="w-16" description="w-48" control="h-8 w-52" />
        </SkeletonGroup>
      )}
      {(all || page === "preferences") && (
        <SkeletonGroup title="w-16">
          <SkeletonRow title="w-24" control="h-8 w-40" />
          {page === "preferences" && <SkeletonRow title="w-28" description="w-56" control="h-8 w-40" />}
        </SkeletonGroup>
      )}
      {staff && page === "preferences" && <>
        <SkeletonGroup title="w-40">
          {["w-20", "w-20", "w-36"].map((title, index) => <SkeletonRow key={index} title={title} description="w-52" control="h-5 w-8 rounded-full" />)}
        </SkeletonGroup>
      </>}
      {all && (
        <SkeletonGroup title="w-20">
          <SkeletonRow title="w-28" control="h-8 w-36" />
          <SkeletonRow title="w-28" control="h-8 w-32" />
        </SkeletonGroup>
      )}
      {page === "security" && (
        <>
          <SkeletonGroup title="w-16">
            <SkeletonRow title="w-28" description="w-32" />
            <SkeletonRow title="w-28" control="h-8 w-36" />
          </SkeletonGroup>
          <SkeletonGroup title="w-20">
            <SkeletonRow title="w-28" control="h-8 w-32" />
          </SkeletonGroup>
        </>
      )}
    </SettingsSkeleton>
  );
}
