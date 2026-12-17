"use client";

import { Download, Loader2 } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import type { ProjectSpecListItem } from "@/types/specs";

export function formatSpecCreatedAt(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.valueOf())) return iso;
  return d.toLocaleString([], {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function SpecMarkdown({ content }: { content: string }) {
  return (
    <div
      className={cn(
        "text-sm leading-relaxed text-copy-primary",
        "[&_h1]:text-lg [&_h1]:font-semibold [&_h1]:tracking-tight [&_h1]:text-primary-text",
        "[&_h2]:mt-5 [&_h2]:text-[1rem] [&_h2]:leading-6 [&_h2]:font-semibold [&_h2]:text-primary-text",
        "[&_h3]:mt-4 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-primary-text",
        "[&_p]:mt-3 [&_p:first-child]:mt-0",
        "[&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5",
        "[&_ol]:mt-3 [&_ol]:list-decimal [&_ol]:pl-5",
        "[&_li]:mt-1",
        "[&_code]:rounded-md [&_code]:bg-elevated/70 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[0.85em]",
        "[&_pre]:mt-3 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:border-surface-border [&_pre]:bg-elevated/60 [&_pre]:p-3",
        "[&_a]:underline [&_a]:underline-offset-4 [&_a:hover]:text-primary-text",
        "[&_blockquote]:mt-3 [&_blockquote]:border-l-2 [&_blockquote]:border-surface-border [&_blockquote]:pl-3 [&_blockquote]:text-muted-text",
        "[&_hr]:my-4 [&_hr]:border-surface-border",
      )}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </div>
  );
}

export function SpecPreviewDialog({ open, onClose, projectId, selected, content, loading, error }: {
  open: boolean; onClose: () => void; projectId?: string; selected: ProjectSpecListItem | null;
  content: string | null; loading: boolean; error: string | null;
}) {
  return (
      <Dialog open={open} onOpenChange={(v) => (v ? null : onClose())}>
        <DialogContent className="sm:max-w-176">
          <DialogHeader>
            <DialogTitle className="truncate">
              {selected?.filename ?? "Spec preview"}
            </DialogTitle>
            <DialogDescription className="flex items-center justify-between gap-3">
              <span className="truncate">
                {selected?.createdAt ? formatSpecCreatedAt(selected.createdAt) : null}
              </span>
              {projectId && selected ? (
                <a
                  href={`/api/projects/${projectId}/specs/${selected.id}/download`}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-lg border border-surface-border bg-elevated px-2 text-xs text-muted-text hover:text-primary-text",
                  )}
                >
                  <Download className="size-3.5" aria-hidden />
                  Download
                </a>
              ) : null}
            </DialogDescription>
          </DialogHeader>

          <ScrollArea className="h-[60vh] rounded-lg border border-surface-border bg-base/30">
            <div className="p-4">
              {loading ? (
                <div className="flex items-center gap-2 text-xs text-muted-text">
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  Loading preview…
                </div>
              ) : error ? (
                <div className="text-xs text-destructive">{error}</div>
              ) : content ? (
                <SpecMarkdown content={content} />
              ) : (
                <div className="text-xs text-muted-text">No preview available.</div>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>
  );
}
