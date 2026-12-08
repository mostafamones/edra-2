import { useRef, useState } from "react";
import { IconFileImport } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useImages } from "./images/context";
import { parseFixture, placeImages, type Fixture, type FixtureContext, type FixtureIssue } from "./fixture";

type Props = {
  context: FixtureContext;
  /** Fills the new draft; `place` turns image names into the uploaded images' tokens. */
  onLoad: (fixture: Fixture, place: (text: string) => string) => void;
};

/**
 * Development only: loads a full assessment fixture into a new draft for review. Validation runs before
 * anything changes; images upload before the draft is filled, and a failed upload leaves the draft untouched.
 */
export function FixtureImport({ context, onLoad }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const { upload } = useImages();
  const [issues, setIssues] = useState<FixtureIssue[] | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "loaded">("idle");

  async function load(file: File) {
    setState("loading");
    const result = parseFixture(await file.text(), context);
    if (!result.ok) { setIssues(result.issues); setState("idle"); return; }
    const uploads = result.fixture.images.map((image) => ({ name: image.name, upload: upload(new File([image.bytes as BlobPart], image.name, { type: image.type })) }));
    const done = await Promise.all(uploads.map((entry) => entry.upload?.done ?? false));
    if (!done.every(Boolean)) {
      setIssues([{ path: "images", message: "An image couldn’t be uploaded. Nothing was loaded; try again." }]);
      setState("idle");
      return;
    }
    const ids = new Map(uploads.map((entry) => [entry.name, entry.upload!.id]));
    onLoad(result.fixture, (text) => placeImages(text, ids));
    setState("loaded");
  }

  return (
    <>
      <input ref={input} type="file" accept="application/json,.json" className="hidden" aria-hidden="true" tabIndex={-1}
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void load(file); }} />
      <Button type="button" variant="outline" size="sm" disabled={state !== "idle"} onClick={() => input.current?.click()}>
        <IconFileImport />{state === "loaded" ? "Fixture loaded" : state === "loading" ? "Loading fixture" : "Import JSON"}
      </Button>
      <Dialog open={issues !== null} onOpenChange={(open) => { if (!open) setIssues(null); }}>
        <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Fix the fixture before loading it</DialogTitle>
            <DialogDescription className="sr-only">Problems found in the fixture, with their locations.</DialogDescription>
          </DialogHeader>
          <ul role="alert" className="flex flex-col gap-2 text-sm">
            {issues?.map((entry, index) => (
              <li key={index}><code className="rounded bg-muted px-1 py-0.5 text-xs">{entry.path}</code> {entry.message}</li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
