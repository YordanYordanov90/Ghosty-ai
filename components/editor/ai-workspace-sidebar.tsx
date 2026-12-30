"use client";

import { Bot, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { ArchitectChatPanelLocal, ArchitectChatPanelRoom } from "@/components/editor/ai-architect-panel";
import { SpecsTab, SpecsTabRoom } from "@/components/editor/ai-specs-panel";
import type { CanvasEdge, CanvasNode } from "@/types/canvas";

export interface AiWorkspaceSidebarProps {
  open: boolean;
  onClose: () => void;
  /** Project room id — enables shared feeds + presence when inside `RoomProvider`. */
  roomId?: string;
  canvasNodes?: CanvasNode[];
  canvasEdges?: CanvasEdge[];
}

export function AiWorkspaceSidebar({
  open,
  onClose,
  roomId,
  canvasNodes = [],
  canvasEdges = [],
}: AiWorkspaceSidebarProps) {
  const roomConnected = Boolean(roomId);
  const [activeTab, setActiveTab] = useState<"architect" | "specs">("architect");

  return (
    <aside
      className={cn(
        "fixed top-14 right-0 z-40 flex h-[calc(100dvh-3.5rem)] w-[min(100vw,20rem)] flex-col overflow-hidden border border-surface-border bg-base/95 shadow-[0_24px_48px_-24px_rgba(0,0,0,0.85),inset_1px_0_0_0_color-mix(in_oklab,var(--border-default)_65%,transparent)] backdrop-blur-md supports-backdrop-filter:bg-base/90",
        "transition-transform duration-200 ease-out motion-reduce:transition-none",
        open ? "translate-x-0" : "pointer-events-none translate-x-full",
      )}
      aria-hidden={!open}
    >
      <div className="flex shrink-0 items-start gap-3 border-b border-surface-border px-4 py-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-surface-border bg-elevated text-ai-text">
          <Bot className="size-4 stroke-[1.75]" aria-hidden />
        </div>
        <div className="min-w-0 flex-1 pt-0.5">
          <h2 className="text-sm font-semibold tracking-tight text-primary-text">
            AI Workspace
          </h2>
          <p className="mt-0.5 text-xs text-muted-text">
            Collaborate with Ghost AI
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="shrink-0 text-muted-text hover:text-primary-text"
          aria-label="Close AI sidebar"
          title="Close"
          onClick={onClose}
        >
          <X className="size-4" />
        </Button>
      </div>

      <Tabs
        defaultValue="architect"
        onValueChange={(v) =>
          setActiveTab(v === "specs" ? "specs" : "architect")
        }
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        <TabsList
          variant="default"
          className="mx-3 mt-3 h-auto w-auto shrink-0 gap-1 rounded-xl bg-subtle/80 p-1"
        >
          <TabsTrigger
            value="architect"
            className={cn(
              "flex-1 rounded-lg px-3 py-2 text-xs font-medium text-muted-text transition-none",
              "data-active:bg-accent data-active:text-accent-foreground data-active:shadow-sm",
              "dark:data-active:border-transparent dark:data-active:bg-accent dark:data-active:text-accent-foreground",
            )}
          >
            AI Architect
          </TabsTrigger>
          <TabsTrigger
            value="specs"
            className={cn(
              "flex-1 rounded-lg px-3 py-2 text-xs font-medium text-muted-text transition-none",
              "data-active:bg-accent data-active:text-accent-foreground data-active:shadow-sm",
              "dark:data-active:border-transparent dark:data-active:bg-accent dark:data-active:text-accent-foreground",
            )}
          >
            Specs
          </TabsTrigger>
        </TabsList>

        <TabsContent
          keepMounted
          value="architect"
          className="mt-0 flex min-h-0 flex-1 flex-col px-0 pb-0 outline-none data-[orientation=horizontal]:flex-1"
        >
          {roomConnected && roomId ? (
            <ArchitectChatPanelRoom roomId={roomId} />
          ) : (
            <ArchitectChatPanelLocal />
          )}
        </TabsContent>

        <TabsContent keepMounted value="specs" className="mt-0 flex min-h-0 flex-1 flex-col outline-none">
          {roomConnected && roomId ? (
            <SpecsTabRoom
              projectId={roomId}
              nodes={canvasNodes}
              edges={canvasEdges}
              sidebarOpen={open}
              isActive={activeTab === "specs"}
            />
          ) : (
            <SpecsTab sidebarOpen={open} isActive={activeTab === "specs"} />
          )}
        </TabsContent>
      </Tabs>
    </aside>
  );
}
