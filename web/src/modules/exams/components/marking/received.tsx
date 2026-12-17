import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { IconExternalLink } from "@/components/shared/icons";
import { Button } from "@/components/ui/button";
import { PREVIEWABLE_TYPES } from "@/modules/assignments/browser";
import { useAcademyScope } from "@/modules/auth";
import type { Exam } from "../../types";
import { listExamReceivedFiles, signExamReceivedFile } from "../../uploads";

/** Only accepted online work belongs in the marking sheet. Sign each file on demand. */
export function ReceivedExamFiles({ academyId, exam, recordId, submissionId }: {
  academyId: string; exam: Exam; recordId: string; submissionId: string;
}) {
  const isCurrentAcademy = useAcademyScope();
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["exams", academyId, exam.id, "received-files", recordId, submissionId],
    gcTime: 0,
    queryFn: async () => {
      const result = await listExamReceivedFiles({ academyId, examId: exam.id, recordId });
      if (!result.ok) throw new Error(result.message);
      return result.data.files;
    },
  });
  if (query.isError) return <Button type="button" className="self-start" variant="outline" onClick={() => void query.refetch()}>Retry submitted files</Button>;
  if (query.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading submitted files…</p>;
  if (!query.data.length) return null;

  async function open(fileId: string) {
    setError(null);
    setOpening(fileId);
    const target = window.open("", "_blank");
    try {
      if (!target) { setError("Allow pop-ups to open this file."); return; }
      target.opener = null;
      const result = await signExamReceivedFile({ academyId, fileId });
      if (!isCurrentAcademy(academyId)) { target.close(); return; }
      if (!result.ok) { target.close(); setError(result.message); return; }
      target.location.replace(result.data.url);
    } catch {
      target?.close();
      setError("Couldn’t open this file. Try again.");
    } finally { setOpening(null); }
  }

  return (
    <section aria-label="Submitted files" className="grid gap-3 text-sm">
      {exam.parts.map((part) => {
        const files = query.data.filter((file) => file.partId === part.id);
        if (!files.length) return null;
        return <div key={part.id} className="grid gap-1">
          <h4 className="font-medium wrap-anywhere">{part.title} · {files.length} {files.length === 1 ? "file" : "files"}</h4>
          <ul className="divide-y">
            {files.map((file) => {
              const action = PREVIEWABLE_TYPES.includes(file.mime) ? "Open" : "Download";
              return <li key={file.id} className="flex items-center justify-between gap-3 py-1">
                <span className="min-w-0 truncate" title={file.name}>{file.name}</span>
                <Button type="button" variant="outline" size="sm" disabled={opening !== null} aria-label={`${action} ${file.name}`} onClick={() => void open(file.id)}>
                  <IconExternalLink aria-hidden="true" />{opening === file.id ? "Opening…" : action}
                </Button>
              </li>;
            })}
          </ul>
        </div>;
      })}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </section>
  );
}
