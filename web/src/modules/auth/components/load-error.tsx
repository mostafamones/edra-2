import { AlertRetry } from "@/components/shared/alert-retry";
import { IconAlertTriangle } from "@/components/shared/icons";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

export function AuthLoadError({ message, onRetry, retrying }: { message: string; onRetry: () => void; retrying: boolean }) {
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md items-center px-5">
      <Alert variant="destructive">
        <IconAlertTriangle aria-hidden="true" />
        <AlertTitle>We couldn’t load your account</AlertTitle>
        <AlertDescription className="flex flex-col items-start gap-3">
          <span>{message}</span>
          <AlertRetry onClick={onRetry} disabled={retrying} label="Try again" source="auth/components/load-error" />
        </AlertDescription>
      </Alert>
    </main>
  );
}
