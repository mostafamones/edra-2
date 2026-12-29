import { useState } from "react";
import { UnsavedBar } from "@/components/shared/unsaved-bar";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { SettingsRow } from "@/components/shared/settings-row";
import { Input } from "@/components/ui/input";
import { PREVIEW_STATUS_KEY } from "@/modules/development";

import { saveProfile } from "../actions";
import { accountQueryKeys, type AccountProfile } from "../queries";
import { profileSchema, type ProfileFields, type ProfileInput } from "../validation";

export function ProfileNames({ userId, profile }: { userId: string; profile: AccountProfile }) {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ProfileFields, unknown, ProfileInput>({
    resolver: zodResolver(profileSchema),
    defaultValues: { fullName: profile.fullName ?? "", displayName: profile.displayName ?? "" },
  });

  async function onSubmit(values: ProfileInput) {
    setFormError(null);
    const result = await saveProfile(values).catch(() => ({ ok: false as const, message: "Couldn’t save your profile. Try again.", fieldErrors: undefined }));
    if (!result.ok) {
      if (result.fieldErrors?.fullName) form.setError("fullName", { message: result.fieldErrors.fullName });
      if (result.fieldErrors?.displayName) form.setError("displayName", { message: result.fieldErrors.displayName });
      setFormError(result.message);
      return;
    }
    const saved = { fullName: result.fullName, displayName: result.displayName ?? "" };
    form.reset(saved);
    queryClient.setQueryData<AccountProfile>(accountQueryKeys.profile(userId), (previous) => previous && { ...previous, fullName: result.fullName, displayName: result.displayName });
    void queryClient.invalidateQueries({ queryKey: accountQueryKeys.profile(userId) });
    void queryClient.invalidateQueries({ queryKey: PREVIEW_STATUS_KEY });
    toast.success("Profile saved");
  }

  const pending = form.formState.isSubmitting;
  const { errors, isDirty } = form.formState;
  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
      {/* The rows alone carry the dividers, so the pinned bar never adds a border under the last row. */}
      <div className="divide-y divide-border/60">
        <NameRow id="full-name" title="Full name" description="Your name on records and reports." error={errors.fullName?.message}>
          <Input id="full-name" dir="auto" autoComplete="name" required className="h-8 w-48 sm:w-64" aria-invalid={Boolean(errors.fullName)} aria-describedby={errors.fullName ? "full-name-error" : undefined} {...form.register("fullName")} />
        </NameRow>
        <NameRow id="display-name" title="Display name" description="Shown instead of your full name." error={errors.displayName?.message}>
          <Input id="display-name" dir="auto" autoComplete="nickname" className="h-8 w-48 sm:w-64" aria-invalid={Boolean(errors.displayName)} aria-describedby={errors.displayName ? "display-name-error" : undefined} {...form.register("displayName")} />
        </NameRow>
      </div>
      {(isDirty || formError) && (
        <UnsavedBar pending={pending} error={formError} saveDisabled={!isDirty} onDiscard={() => { form.reset(); setFormError(null); }} />
      )}
    </form>
  );
}

function NameRow({ id, title, description, error, children }: { id: string; title: string; description: string; error?: string; children: React.ReactNode }) {
  return (
    <SettingsRow id={id} title={title} description={description}>
      <div className="flex flex-col items-end gap-1">
        {children}
        {error && <span id={`${id}-error`} role="alert" className="text-xs text-destructive">{error}</span>}
      </div>
    </SettingsRow>
  );
}
