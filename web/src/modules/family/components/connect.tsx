import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Loading03Icon } from "@hugeicons/core-free-icons";

import { TextInput } from "@/components/shared/app-input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

import { connectParentSender, type ConnectFields } from "../actions";
import type { SenderAccount } from "../sender.server";
import { useSettingsChange } from "./change";

type Errors = Partial<Record<keyof ConnectFields, string>>;

function validate(fields: ConnectFields): Errors {
  const errors: Errors = {};
  if (!/^\d{1,30}$/.test(fields.phoneNumberId.trim())) errors.phoneNumberId = "Enter the numeric phone number ID";
  if (!/^\d{1,30}$/.test(fields.businessAccountId.trim())) errors.businessAccountId = "Enter the numeric WhatsApp Business Account ID";
  if (fields.accessToken.trim().length < 20) errors.accessToken = "Enter the access token";
  if (!/^[0-9a-f]{32}$/i.test(fields.appSecret.trim())) errors.appSecret = "Enter the 32-character app secret";
  return errors;
}

/**
 * Connects (or replaces the credentials of) the academy's own WhatsApp Cloud API account. Secrets
 * are entered every time and never shown again; the IDs are prefilled when updating.
 */
export function ConnectDialog({ academyId, account, trigger }: { academyId: string; account: SenderAccount | null; trigger: string }) {
  const [open, setOpen] = useState(false);
  const empty = (): ConnectFields => ({ phoneNumberId: account?.phoneNumberId ?? "", businessAccountId: account?.businessAccountId ?? "", accessToken: "", appSecret: "" });
  const [fields, setFields] = useState(empty);
  const [errors, setErrors] = useState<Errors>({});
  const change = useSettingsChange(academyId);
  const set = (key: keyof ConnectFields) => (event: React.ChangeEvent<HTMLInputElement>) => setFields(current => ({ ...current, [key]: event.target.value }));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const found = validate(fields);
    setErrors(found);
    if (Object.keys(found).length) return;
    change.mutate(() => connectParentSender(academyId, {
      phoneNumberId: fields.phoneNumberId.trim(), businessAccountId: fields.businessAccountId.trim(),
      accessToken: fields.accessToken.trim(), appSecret: fields.appSecret.trim(),
    }), { onSuccess: () => setOpen(false) });
  }

  return (
    <Dialog open={open} onOpenChange={next => { if (change.isPending) return; setOpen(next); if (next) { setFields(empty()); setErrors({}); } }}>
      <DialogTrigger asChild><Button id={account ? undefined : "whatsapp-connect"} type="button" variant="outline" size="sm">{trigger}</Button></DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form className="flex flex-col gap-5" onSubmit={submit} noValidate>
          <DialogHeader><DialogTitle>{account ? "Update WhatsApp account" : "Connect WhatsApp account"}</DialogTitle></DialogHeader>
          <fieldset disabled={change.isPending} className="flex flex-col gap-4">
            <TextInput label="Phone number ID" inputMode="numeric" autoComplete="off" value={fields.phoneNumberId} onChange={set("phoneNumberId")} error={errors.phoneNumberId} />
            <TextInput label="WhatsApp Business Account ID" inputMode="numeric" autoComplete="off" value={fields.businessAccountId} onChange={set("businessAccountId")} error={errors.businessAccountId} />
            <TextInput label="Permanent access token" type="password" autoComplete="off" spellCheck={false} value={fields.accessToken} onChange={set("accessToken")} error={errors.accessToken} />
            <TextInput label="App secret" type="password" autoComplete="off" spellCheck={false} value={fields.appSecret} onChange={set("appSecret")} error={errors.appSecret} />
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={change.isPending} onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={change.isPending}>
              {change.isPending && <HugeiconsIcon icon={Loading03Icon} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />}
              {account ? "Save" : "Connect"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
