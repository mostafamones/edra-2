import { useState, type ComponentType, type ReactNode } from "react";
import { UnsavedBar } from "@/components/shared/unsaved-bar";
import { useRouter } from "@/lib/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { HugeiconsIcon } from "@hugeicons/react";
import { Call02Icon } from "@hugeicons/core-free-icons";
import { MonoFacebook, MonoGooglemaps, MonoInstagram, MonoTiktok, MonoWhatsapp } from "@/components/shared/brands";
import { IconAlertCircle, IconPlus, IconX } from "@/components/shared/icons";
import { toast } from "sonner";

import { PhoneInput, TextInput } from "@/components/shared/app-input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { FILLED_INPUTS, OUTLINED_INPUTS } from "@/components/shared/filled-inputs";
import { SettingsGroup } from "@/components/shared/settings-group";
import { cn } from "@/lib/utils";
import { useAcademyScope, useAuth } from "@/modules/auth";

import { ProfileCard } from "./card";
import { ProfilePreview } from "./preview";
import { loadAcademyProfile, saveAcademyProfile, type AcademyProfileResult } from "../actions";
import { refreshProfileShell } from "../refresh";
import { academyProfileSchema, PROFILE_LINK_KEYS, PROFILE_LINKS, sameProfileValues, type AcademyProfile, type AcademyProfileFields, type AcademyProfileInput, type ProfileLink } from "../validation";

type Notice = { kind: "error"; message: string } | { kind: "conflict"; current: AcademyProfile };

const MESSAGES = {
  invalid: "Check the highlighted fields.",
  sessionExpired: "Your session has ended. Sign in again.",
  forbidden: "You no longer have permission to edit this academy.",
  saveFailed: "Couldn’t save the academy profile. Try again.",
};

/** Contacts are stored as +201…; the phone input shows the national part after its +20 prefix. */
const national = (phone: string | null) => phone?.replace(/^\+20/, "") ?? "";
const toFields = (profile: AcademyProfile): AcademyProfileFields => ({
  name: profile.name, icon: profile.icon, subject: profile.subject, phone: national(profile.phone), whatsapp: national(profile.whatsapp),
  facebookUrl: profile.facebookUrl ?? "", instagramUrl: profile.instagramUrl ?? "", tiktokUrl: profile.tiktokUrl ?? "", locationUrl: profile.locationUrl ?? "",
  bannerArtwork: profile.bannerArtwork, bannerColor: profile.bannerColor,
});

export function AcademyProfileSettings({ profile }: { profile: AcademyProfile | null }) {
  const router = useRouter();
  if (profile) return <ProfileForm profile={profile} />;
  return (
    <Alert variant="destructive" className="items-center *:[svg]:translate-y-0">
      <IconAlertCircle aria-hidden="true" />
      <AlertDescription className="flex flex-wrap items-center gap-3">
        Couldn’t load the academy profile.
        <Button size="sm" variant="outline" onClick={() => router.refresh()}>Try again</Button>
      </AlertDescription>
    </Alert>
  );
}

function ProfileForm({ profile }: { profile: AcademyProfile }) {
  const router = useRouter();
  const { refreshAcademies } = useAuth();
  const isCurrentAcademy = useAcademyScope();
  // Server refreshes re-render this page with new props; the draft and baseline only change on deliberate actions.
  const [baseline, setBaseline] = useState(profile.updatedAt);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [added, setAdded] = useState<ProfileLink[]>([]);
  const form = useForm<AcademyProfileFields, unknown, AcademyProfileInput>({
    resolver: zodResolver(academyProfileSchema),
    defaultValues: toFields(profile),
  });

  function adopt(saved: AcademyProfile) {
    form.reset(toFields(saved));
    setAdded([]);
    setBaseline(saved.updatedAt);
    setNotice(null);
  }

  async function onSubmit(values: AcademyProfileInput) {
    const academyId = profile.id;
    setNotice(null);
    let result: AcademyProfileResult;
    try {
      result = await saveAcademyProfile(profile.slug, baseline, values);
    } catch {
      // The save may have committed before the response was lost: trust only the persisted state.
      const current = await loadAcademyProfile(profile.slug).catch(() => null);
      result = current && sameProfileValues(current, values) ? { ok: true, profile: current } : { ok: false, code: "saveFailed" };
    }
    if (!isCurrentAcademy(academyId)) return;

    if (result.ok) {
      adopt(result.profile);
      // A failed loader refresh cannot turn an already committed save into an error.
      void refreshProfileShell(() => router.refresh());
      toast.success("Academy profile saved");
      // The header and switcher read memberships too; a failed refresh does not undo the save.
      void refreshAcademies().catch(() => undefined);
      return;
    }
    if (result.code === "conflict") return setNotice({ kind: "conflict", current: result.current });
    if (result.code === "invalid") {
      for (const [field, message] of Object.entries(result.fieldErrors)) {
        if (message) form.setError(field as keyof AcademyProfileFields, { message });
      }
    }
    setNotice({ kind: "error", message: MESSAGES[result.code] });
  }

  const { errors, isSubmitting, isDirty } = form.formState;
  const readOnly = !profile.canEdit;
  const [name, subject, icon, bannerArtwork, bannerColor] = useWatch({ control: form.control, name: ["name", "subject", "icon", "bannerArtwork", "bannerColor"] });
  const preview = { icon, name, subject, slug: profile.slug };
  const links = useWatch({ control: form.control, name: PROFILE_LINK_KEYS });
  // Saved or typed links show as rows; Add contact adds an empty one, which goes away if it's still blank after a save or discard.
  const shown = PROFILE_LINK_KEYS.filter((key, index) => added.includes(key) || Boolean(links[index]?.trim()));
  function removeLink(key: ProfileLink) {
    form.setValue(key, "", { shouldDirty: true, shouldValidate: true });
    setAdded(current => current.filter(item => item !== key));
  }
  return (
    <form className={cn("flex flex-col gap-8", FILLED_INPUTS)} onSubmit={form.handleSubmit(onSubmit)} noValidate>
      {/* The card is the editor: name, icon and banner change in place; the rest are fields below. */}
      <div className="flex flex-col gap-2">
        <ProfileCard icon={icon} onIconChange={next => form.setValue("icon", next as AcademyProfileFields["icon"], { shouldDirty: true, shouldValidate: true })}
          nameInput={form.register("name")} nameError={errors.name?.message}
          banner={{ artwork: bannerArtwork, color: bannerColor ?? null }}
          onBannerChange={next => {
            form.setValue("bannerArtwork", next.artwork, { shouldDirty: true });
            form.setValue("bannerColor", next.color, { shouldDirty: true });
          }}
          bannerPreview={draft => <ProfilePreview {...preview} bannerArtwork={draft.artwork} bannerColor={draft.color} className="ring-1 ring-border" />}
          subject={subject} slug={profile.slug} disabled={isSubmitting} readOnly={readOnly} />
        {(errors.icon || errors.bannerArtwork || errors.bannerColor) && (
          <p role="alert" className="px-1 text-xs text-destructive">{errors.icon?.message ?? errors.bannerArtwork?.message ?? errors.bannerColor?.message}</p>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-8">
        <fieldset disabled={readOnly || isSubmitting} className="flex min-w-0 flex-col gap-10">
          {/* Settings list cards; their inputs are outlined so they read against the card's fill. */}
          <SettingsGroup title="Details">
            <FieldRow label="Subject" id="academy-subject">
              <TextInput id="academy-subject" dir="auto" required maxLength={60} error={errors.subject?.message} {...form.register("subject")} />
            </FieldRow>
          </SettingsGroup>
          <SettingsGroup title="Contact & links" action={!readOnly && shown.length < PROFILE_LINK_KEYS.length
            ? <AddContact available={PROFILE_LINK_KEYS.filter(key => !shown.includes(key))} onAdd={key => {
                setAdded(current => [...current, key]);
                requestAnimationFrame(() => form.setFocus(key));
              }} />
            : undefined}>
            <ContactRow label="Phone" icon={CONTACT_ICONS.phone} id="academy-phone">
              <PhoneInput id="academy-phone" aria-label="Phone" error={errors.phone?.message} {...form.register("phone")} />
            </ContactRow>
            <ContactRow label="WhatsApp" icon={CONTACT_ICONS.whatsapp} id="academy-whatsapp">
              <PhoneInput id="academy-whatsapp" aria-label="WhatsApp" autoComplete="off" error={errors.whatsapp?.message} {...form.register("whatsapp")} />
            </ContactRow>
            {shown.map(key => (
              <ContactRow key={key} label={PROFILE_LINKS[key].label} icon={LINK_ICONS[key]} id={`academy-${key}`}
                onRemove={readOnly ? undefined : () => removeLink(key)}>
                <TextInput id={`academy-${key}`} type="url" inputMode="url" dir="ltr" autoComplete="url" placeholder={PROFILE_LINKS[key].example}
                  error={errors[key]?.message} {...form.register(key)} />
              </ContactRow>
            ))}
          </SettingsGroup>
        </fieldset>

        {notice?.kind === "error" && <p role="alert" className="text-sm text-destructive">{notice.message}</p>}
        {notice?.kind === "conflict" && (
          <Alert>
            <IconAlertCircle aria-hidden="true" />
            <AlertDescription className="flex flex-col gap-3">
              Someone else changed this profile. Your edits haven’t been saved.
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => adopt(notice.current)}>Load latest</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => { setBaseline(notice.current.updatedAt); setNotice(null); }}>Keep my edits</Button>
              </div>
            </AlertDescription>
          </Alert>
        )}
      </div>
      {!readOnly && (isDirty || isSubmitting) && (
        <UnsavedBar pending={isSubmitting} saveDisabled={notice?.kind === "conflict"} onDiscard={() => { form.reset(); setAdded([]); setNotice(null); }} />
      )}
    </form>
  );
}


type ContactIcon = { Icon: ComponentType<{ className?: string }>; color: string };

/** The owner chose one monochrome style for contact marks (Simple Icons, see brands/README.md), so the list reads as one. */
const CONTACT_ICONS = {
  phone: { Icon: ({ className }) => <HugeiconsIcon icon={Call02Icon} className={className} strokeWidth={1.5} />, color: "text-muted-foreground" },
  whatsapp: { Icon: MonoWhatsapp, color: "text-muted-foreground" },
  facebook: { Icon: MonoFacebook, color: "text-muted-foreground" },
  instagram: { Icon: MonoInstagram, color: "text-muted-foreground" },
  tiktok: { Icon: MonoTiktok, color: "text-muted-foreground" },
  location: { Icon: MonoGooglemaps, color: "text-muted-foreground" },
} satisfies Record<string, ContactIcon>;

const LINK_ICONS: Record<ProfileLink, ContactIcon> = {
  facebookUrl: CONTACT_ICONS.facebook, instagramUrl: CONTACT_ICONS.instagram, tiktokUrl: CONTACT_ICONS.tiktok, locationUrl: CONTACT_ICONS.location,
};

/** A settings row: its label on the left, its outlined input on the right. */
function FieldRow({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className={cn("flex items-start justify-between gap-4 px-6 py-4", OUTLINED_INPUTS)}>
      <Label htmlFor={id} className="h-10 shrink-0 font-medium">{label}</Label>
      <div className="w-full max-w-80">{children}</div>
    </div>
  );
}

/** A contact settings row: the label with its icon on the left, its input (and an optional remove button) on the right. */
function ContactRow({ label, icon, id, onRemove, children }: { label: string; icon: ContactIcon; id: string; onRemove?: () => void; children: ReactNode }) {
  return (
    <div className={cn("flex items-start justify-between gap-4 px-6 py-4", OUTLINED_INPUTS)}>
      <Label htmlFor={id} className="h-10 shrink-0 gap-3 font-medium">
        <icon.Icon className={cn("size-5", icon.color)} aria-hidden="true" />{label}
      </Label>
      <div className="flex w-full max-w-80 items-start gap-2">
        <div className="min-w-0 flex-1">{children}</div>
        {onRemove && (
          <Tooltip delayDuration={400}>
            <TooltipTrigger asChild>
              <Button type="button" variant="ghost" size="icon-lg" className="shrink-0 text-muted-foreground" aria-label={`Remove ${label}`} onClick={onRemove}>
                <IconX aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Remove</TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  );
}

/** Adds a row for a link the academy doesn't have yet. */
function AddContact({ available, onAdd }: { available: ProfileLink[]; onAdd: (key: ProfileLink) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="-mr-2 text-muted-foreground"><IconPlus aria-hidden="true" />Add</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {available.map(key => {
          const icon = LINK_ICONS[key];
          return <DropdownMenuItem key={key} onSelect={() => onAdd(key)}><icon.Icon className={cn("size-4", icon.color)} aria-hidden="true" />{PROFILE_LINKS[key].label}</DropdownMenuItem>;
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
