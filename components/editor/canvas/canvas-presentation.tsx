"use client";

import type { Dispatch, SetStateAction } from "react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useAuth } from "@clerk/nextjs";
import { Handle, NodeResizer, Position, type NodeProps } from "@xyflow/react";
import { useFeedMessages, useOthers } from "@liveblocks/react";


import { Circle, Diamond, Hexagon, Loader2, Pill, RectangleHorizontal, Database, Sparkles } from "lucide-react";

import type { CanvasNode, CanvasNodeColorPair } from "@/types/canvas";
import { DEFAULT_NODE_COLOR_PAIR, NODE_COLORS } from "@/types/canvas";
import { CanvasShapeVisual } from "@/components/editor/canvas/canvas-shape-visual";


import { cn } from "@/lib/utils";



import { AI_STATUS_FEED_ID } from "@/lib/ai-status-feed-constants";
import { isAiGenerationActiveFromPayload, parseAiStatusFeedPayload } from "@/types/tasks";



const MIN_NODE_SIZE = { width: 120, height: 72 };
export const SHAPE_DND_MIME = "application/x-ghosty-shape";

function getInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase() || "?";
}

export function PresenceAvatarGroup() {
  const { userId } = useAuth();
  const others = useOthers();

  const collaborators = useMemo(() => {
    if (!userId) return [];
    return others.filter((other) => other.id !== userId);
  }, [others, userId]);

  if (!userId) return null;

  const visible = collaborators.slice(0, 5);
  const overflow = Math.max(0, collaborators.length - visible.length);

  if (visible.length === 0) return null;

  return (
    <div className="pointer-events-auto absolute right-5 top-5 z-20 flex items-center rounded-full border border-border/60 bg-background/70 px-2 py-2 shadow-[0_10px_30px_-18px_rgba(0,0,0,0.7)] backdrop-blur-md">
      <div className="flex items-center">
        <div className="flex items-center">
          {visible.map((other, idx) => {
            const name = other.info?.name ?? "User";
            const avatar = other.info?.avatar;
            return (
              <div
                key={other.connectionId}
                className="pointer-events-none relative"
                style={{ marginLeft: idx === 0 ? 0 : -10 }}
                aria-hidden
              >
                <div className="grid size-8 place-items-center overflow-hidden rounded-full bg-elevated text-[11px] font-semibold text-foreground ring-2 ring-background/70">
                  {avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={avatar}
                      alt=""
                      className="h-full w-full object-cover"
                      draggable={false}
                    />
                  ) : (
                    <span>{getInitials(name)}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {overflow > 0 ? (
          <div className="pointer-events-none relative ml-2" aria-hidden>
            <div className="grid h-8 min-w-8 place-items-center rounded-full border border-border/70 bg-elevated/70 px-2 text-[11px] font-semibold text-foreground ring-2 ring-background/70">
              +{overflow}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function PresenceCursors() {
  const { userId } = useAuth();
  const others = useOthers();

  const cursors = useMemo(() => {
    if (!userId) return [];
    const filtered = others.filter((o) => o.id !== userId);
    return filtered
      .map((o) => ({
        key: o.connectionId,
        name: o.info?.name ?? "User",
        color: o.info?.color ?? "#00c8d4",
        cursor: o.presence?.cursor ?? null,
        thinking: o.presence?.thinking === true,
      }))
      .filter((o) => o.cursor !== null);
  }, [others, userId]);

  if (!userId) return null;

  if (cursors.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      {cursors.map((c) => {
        const cursor = c.cursor!;
        return (
          <div
            key={c.key}
            className="absolute"
            style={{
              left: cursor.x,
              top: cursor.y,
              transform: "translate(-2px, -2px)",
            }}
          >
            <div className="relative">
              <svg
                width="14"
                height="14"
                viewBox="0 0 14 14"
                fill="none"
                aria-hidden
                className="drop-shadow-[0_6px_14px_rgba(0,0,0,0.55)]"
              >
                <path
                  d="M2 1.5L12.2 7.2L7.6 8.2L6 12.5L2 1.5Z"
                  fill={c.color}
                  stroke="rgba(0,0,0,0.35)"
                  strokeWidth="0.7"
                />
              </svg>
              <div
                className="absolute left-3 top-3 flex max-w-[14rem] items-center gap-1 truncate rounded-full px-2 py-1 text-[11px] font-medium text-background shadow-[0_10px_30px_-18px_rgba(0,0,0,0.7)]"
                style={{ backgroundColor: c.color }}
              >
                {c.thinking ? (
                  <Loader2
                    className="size-3 shrink-0 animate-spin text-background/95"
                    aria-hidden
                  />
                ) : null}
                <span className="min-w-0 truncate">{c.name}</span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Constellation dots for the AI generation overlay. Positions are tuned to frame
 * the center status card (avoiding the ~35–65% × 35–65% center band) so the dots
 * read as a backdrop, not collision noise.
 *
 * `driftX` / `driftY` are injected as CSS custom properties consumed by the
 * `ai-overlay-drift` keyframe in `globals.css`.
 */
const AI_OVERLAY_DOTS: ReadonlyArray<{
  top: string;
  left: string;
  driftX: string;
  driftY: string;
  delay: string;
  hue: "cyan" | "indigo";
}> = [
  { top: "12%", left: "14%", driftX: "6px", driftY: "-8px", delay: "0ms", hue: "cyan" },
  { top: "18%", left: "38%", driftX: "-7px", driftY: "5px", delay: "220ms", hue: "indigo" },
  { top: "14%", left: "64%", driftX: "9px", driftY: "6px", delay: "440ms", hue: "cyan" },
  { top: "22%", left: "86%", driftX: "-5px", driftY: "-7px", delay: "660ms", hue: "indigo" },
  { top: "38%", left: "10%", driftX: "7px", driftY: "4px", delay: "880ms", hue: "indigo" },
  { top: "42%", left: "92%", driftX: "-6px", driftY: "-5px", delay: "1100ms", hue: "cyan" },
  { top: "58%", left: "6%", driftX: "5px", driftY: "8px", delay: "1320ms", hue: "cyan" },
  { top: "62%", left: "94%", driftX: "-8px", driftY: "-6px", delay: "1540ms", hue: "indigo" },
  { top: "78%", left: "18%", driftX: "6px", driftY: "5px", delay: "1760ms", hue: "indigo" },
  { top: "82%", left: "42%", driftX: "-7px", driftY: "7px", delay: "1980ms", hue: "cyan" },
  { top: "74%", left: "68%", driftX: "8px", driftY: "-5px", delay: "2200ms", hue: "indigo" },
  { top: "86%", left: "88%", driftX: "-6px", driftY: "6px", delay: "2420ms", hue: "cyan" },
];

const AI_OVERLAY_LINES: ReadonlyArray<{
  x1: string;
  y1: string;
  x2: string;
  y2: string;
  delay: string;
  hue: "cyan" | "indigo";
}> = [
  { x1: "14%", y1: "12%", x2: "38%", y2: "18%", delay: "0ms", hue: "cyan" },
  { x1: "64%", y1: "14%", x2: "86%", y2: "22%", delay: "600ms", hue: "indigo" },
  { x1: "18%", y1: "78%", x2: "42%", y2: "82%", delay: "1200ms", hue: "indigo" },
  { x1: "68%", y1: "74%", x2: "88%", y2: "86%", delay: "1800ms", hue: "cyan" },
];

export function CanvasGenerationOverlay({ isCanvasEmpty }: { isCanvasEmpty: boolean }) {
  const { messages } = useFeedMessages(AI_STATUS_FEED_ID);

  const latestPayload = useMemo(() => {
    if (!messages?.length) return null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const parsed = parseAiStatusFeedPayload(messages[i].data);
      if (parsed) return parsed;
    }
    return null;
  }, [messages]);

  const show =
    isAiGenerationActiveFromPayload(latestPayload) &&
    (isCanvasEmpty || latestPayload?.taskKind === "design");
  
  const statusText =
    latestPayload?.text?.trim() || "Planning architecture\u2026";

  const dotAnim = show ? "ai-overlay-drift 6s ease-in-out infinite" : undefined;
  const lineAnim = show
    ? "ai-overlay-flicker 2.4s ease-in-out infinite"
    : undefined;
  const haloAnim = show ? "ai-overlay-pulse 2.2s ease-in-out infinite" : undefined;

  return (
    <div
      aria-hidden={!show}
      aria-live="polite"
      className={cn(
        "pointer-events-none absolute inset-0 z-15 flex items-center justify-center",
        "transition-opacity duration-300 ease-out motion-reduce:transition-none",
        show ? "opacity-100" : "opacity-0",
      )}
    >
      <svg
        className="absolute inset-0 h-full w-full"
        aria-hidden
        preserveAspectRatio="none"
      >
        {AI_OVERLAY_LINES.map((line, idx) => (
          <line
            key={`ai-overlay-line-${idx}`}
            x1={line.x1}
            y1={line.y1}
            x2={line.x2}
            y2={line.y2}
            strokeWidth={1}
            stroke={
              line.hue === "cyan" ? "var(--accent-primary)" : "var(--accent-ai)"
            }
            className="motion-reduce:animate-[none!important]"
            style={{
              animation: lineAnim,
              animationDelay: line.delay,
            }}
          />
        ))}
      </svg>

      {AI_OVERLAY_DOTS.map((dot, idx) => {
        const color =
          dot.hue === "cyan" ? "var(--accent-primary)" : "var(--accent-ai)";
        const glowColor =
          dot.hue === "cyan"
            ? "color-mix(in oklab, var(--accent-primary) 60%, transparent)"
            : "color-mix(in oklab, var(--accent-ai) 60%, transparent)";
        return (
          <span
            key={`ai-overlay-dot-${idx}`}
            aria-hidden
            className="absolute size-1.5 rounded-full motion-reduce:animate-[none!important]"
            style={{
              top: dot.top,
              left: dot.left,
              backgroundColor: color,
              boxShadow: `0 0 10px 1px ${glowColor}`,
              ["--drift-x" as string]: dot.driftX,
              ["--drift-y" as string]: dot.driftY,
              animation: dotAnim,
              animationDelay: dot.delay,
            }}
          />
        );
      })}

      <div className="relative flex items-center gap-3 rounded-2xl border border-border-default/70 bg-elevated/55 px-5 py-4 shadow-[0_24px_60px_-32px_rgba(0,0,0,0.85)] backdrop-blur-md">
        <span className="relative grid size-10 place-items-center rounded-xl border border-border-default/70 bg-base/60 text-ai-text">
          <Sparkles className="size-5" aria-hidden />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-xl motion-reduce:animate-[none!important]"
            style={{
              boxShadow:
                "0 0 0 1px color-mix(in oklab, var(--accent-primary) 35%, transparent), 0 0 22px 4px color-mix(in oklab, var(--accent-primary) 22%, transparent)",
              animation: haloAnim,
            }}
          />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-primary-text">
            Ghost AI is designing your canvas
          </p>
          <p className="mt-0.5 max-w-[18rem] truncate text-xs text-muted-text">
            {statusText}
          </p>
        </div>
      </div>
    </div>
  );
}

type ShapeName = CanvasNode["data"]["shape"];
export type ShapePayload = {
  shape: ShapeName;
  width: number;
  height: number;
};

const SHAPES: Array<{
  shape: ShapeName;
  label: string;
  Icon: typeof RectangleHorizontal;
  size: { width: number; height: number };
}> = [
  {
    shape: "rectangle",
    label: "Rectangle",
    Icon: RectangleHorizontal,
    size: { width: 220, height: 120 },
  },
  {
    shape: "diamond",
    label: "Diamond",
    Icon: Diamond,
    size: { width: 240, height: 160 },
  },
  {
    shape: "circle",
    label: "Circle",
    Icon: Circle,
    size: { width: 160, height: 160 },
  },
  {
    shape: "pill",
    label: "Pill",
    Icon: Pill,
    size: { width: 220, height: 110 },
  },
  {
    shape: "cylinder",
    label: "Cylinder",
    Icon: Database,
    size: { width: 220, height: 140 },
  },
  {
    shape: "hexagon",
    label: "Hexagon",
    Icon: Hexagon,
    size: { width: 220, height: 140 },
  },
];

export function parseShapeDrop(raw: string): ShapePayload | null {
  try {
    const payload: unknown = JSON.parse(raw);
    if (!payload || typeof payload !== "object" || !("shape" in payload)) return null;
    const match = SHAPES.find(({ shape }) => shape === payload.shape);
    return match ? { shape: match.shape, ...match.size } : null;
  } catch {
    return null;
  }
}

interface ShapeToolbarProps {
  onAddShape: (payload: ShapePayload) => void;
  getDragImageEl: () => HTMLImageElement | null;
  onDragPreviewChange: Dispatch<
    SetStateAction<null | { payload: ShapePayload; x: number; y: number }>
  >;
}

export function ShapeToolbar({
  onAddShape,
  getDragImageEl,
  onDragPreviewChange,
}: ShapeToolbarProps) {
  const onDragStart = useCallback(
    (e: React.DragEvent<HTMLButtonElement>, payload: ShapePayload) => {
      const dragImg = getDragImageEl();
      if (dragImg) {
        e.dataTransfer.setDragImage(dragImg, 0, 0);
      }
      e.dataTransfer.setData(SHAPE_DND_MIME, JSON.stringify(payload));
      e.dataTransfer.setData("text/plain", JSON.stringify(payload));
      e.dataTransfer.effectAllowed = "copy";
      onDragPreviewChange({
        payload,
        x: e.clientX,
        y: e.clientY,
      });
    },
    [getDragImageEl, onDragPreviewChange],
  );

  const onDrag = useCallback(
    (e: React.DragEvent<HTMLButtonElement>) => {
      onDragPreviewChange((prev) =>
        prev ? { ...prev, x: e.clientX, y: e.clientY } : prev,
      );
    },
    [onDragPreviewChange],
  );

  const onDragEnd = useCallback(() => {
    onDragPreviewChange(null);
  }, [onDragPreviewChange]);

  return (
    <div className="pointer-events-auto absolute bottom-5 left-1/2 z-10 -translate-x-1/2">
      <div className="flex items-center gap-1.5 rounded-full border border-border/70 bg-background/70 px-2 py-2 shadow-[0_10px_30px_-18px_rgba(0,0,0,0.7)] backdrop-blur-md">
        {SHAPES.map(({ shape, label, Icon, size }) => (
          <button
            key={shape}
            type="button"
            draggable
            onClick={() => onAddShape({ shape, ...size })}
            onDragStart={(e) => onDragStart(e, { shape, ...size })}
            onDrag={onDrag}
            onDragEnd={onDragEnd}
            className="inline-flex size-10 items-center justify-center rounded-full border border-border/60 bg-elevated/40 text-foreground/90 transition hover:bg-elevated/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
            aria-label={`Add ${label}`}
            title={`Add ${label} · Click or drag onto the canvas`}
          >
            <Icon className="size-4.5" aria-hidden />
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Connection UX notes:
 * - `@xyflow/react` defaults `.react-flow__handle { pointer-events: none }` — without overriding,
 *   clicks hit the node body (drag) instead of starting/finishing edges.
 * - One stacked pair per side: **target** under **source** at the same edge anchor. XYFlow prefers the
 *   opposite handle type when snapping, so finishing an edge still lands on **target**.
 * - Large transparent hit box (`32×32`) + visible dot via `::before` for affordance.
 */
function CanvasNodeHandles({ selected }: { selected: boolean }) {
  const cls = cn(
    "relative !z-30 !h-8 !w-8 !min-h-8 !min-w-8 !rounded-full !border-0 !bg-transparent",
    "before:pointer-events-none before:absolute before:left-1/2 before:top-1/2 before:h-3 before:w-3",
    "before:-translate-x-1/2 before:-translate-y-1/2 before:rounded-full before:bg-[var(--text-primary)]",
    "before:shadow-[0_0_0_1px_color-mix(in_oklab,var(--border-default)_72%,transparent)]",
    "!pointer-events-auto cursor-crosshair",
    "transition-opacity duration-150 ease-out",
    selected ? "opacity-100" : "opacity-0 group-hover:opacity-100",
  );

  return (
    <>
      <Handle
        type="target"
        position={Position.Top}
        id="top-t"
        className={cls}
      />
      <Handle
        type="source"
        position={Position.Top}
        id="top-s"
        className={cls}
      />
      <Handle
        type="target"
        position={Position.Bottom}
        id="bottom-t"
        className={cls}
      />
      <Handle
        type="source"
        position={Position.Bottom}
        id="bottom-s"
        className={cls}
      />
      <Handle
        type="target"
        position={Position.Left}
        id="left-t"
        className={cls}
      />
      <Handle
        type="source"
        position={Position.Left}
        id="left-s"
        className={cls}
      />
      <Handle
        type="target"
        position={Position.Right}
        id="right-t"
        className={cls}
      />
      <Handle
        type="source"
        position={Position.Right}
        id="right-s"
        className={cls}
      />
    </>
  );
}

function getNodeTextColor(data: CanvasNode["data"]) {
  if (typeof data.textColor === "string" && data.textColor.trim())
    return data.textColor;
  const match = NODE_COLORS.find(
    (pair) => pair.fill.toLowerCase() === data.color.toLowerCase(),
  );
  return match?.text ?? DEFAULT_NODE_COLOR_PAIR.text;
}

function getMinSizeForShape(shape: CanvasNode["data"]["shape"]) {
  switch (shape) {
    case "circle":
      return { width: 120, height: 120 };
    case "cylinder":
      return { width: 150, height: 96 };
    case "diamond":
      return { width: 140, height: 92 };
    case "pill":
      return { width: 150, height: 72 };
    case "hexagon":
      return { width: 150, height: 92 };
    case "rectangle":
    default:
      return MIN_NODE_SIZE;
  }
}

interface NodeColorToolbarProps {
  active: CanvasNodeColorPair;
  onSelect: (pair: CanvasNodeColorPair) => void;
}

function NodeColorToolbar({ active, onSelect }: NodeColorToolbarProps) {
  return (
    <div
      className={cn(
        "pointer-events-auto absolute left-1/2 top-0 z-40",
        "-translate-x-1/2 -translate-y-[calc(100%+12px)]",
        "transition-transform duration-150 ease-out",
      )}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div className="flex items-center gap-1.5 rounded-full border border-border/70 bg-background/70 px-2 py-2 shadow-[0_10px_30px_-18px_rgba(0,0,0,0.7)] backdrop-blur-md">
        {NODE_COLORS.map((pair) => {
          const isActive =
            pair.fill.toLowerCase() === active.fill.toLowerCase() &&
            pair.text.toLowerCase() === active.text.toLowerCase();

          return (
            <button
              key={`${pair.fill}-${pair.text}`}
              type="button"
              aria-label="Set node color"
              title="Set node color"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onSelect(pair);
              }}
              className={cn(
                "relative inline-flex size-7 items-center justify-center rounded-full border transition",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
                isActive
                  ? "border-border-subtle bg-elevated/55 shadow-[0_0_0_1px_color-mix(in_oklab,var(--border-default)_70%,transparent)]"
                  : "border-border/60 bg-elevated/35 hover:bg-elevated/55",
              )}
              style={{
                boxShadow: isActive
                  ? `0 0 0 2px color-mix(in oklab, ${pair.text} 42%, transparent)`
                  : undefined,
              }}
            >
              <span
                aria-hidden
                className={cn(
                  "block size-4.5 rounded-full",
                  "shadow-[0_0_0_1px_color-mix(in_oklab,var(--border-default)_65%,transparent)]",
                )}
                style={{
                  backgroundColor: pair.fill,
                }}
              />
              {isActive ? (
                <span
                  aria-hidden
                  className="absolute bottom-0.5 right-0.5 block size-2 rounded-full shadow-[0_0_0_1px_color-mix(in_oklab,var(--border-default)_70%,transparent)]"
                  style={{ backgroundColor: pair.text }}
                />
              ) : null}
              <span
                aria-hidden
                className={cn(
                  "pointer-events-none absolute inset-0 rounded-full opacity-0 transition-opacity duration-150",
                  "hover:opacity-100",
                )}
                style={{
                  boxShadow: `0 0 0 6px color-mix(in oklab, ${pair.text} 18%, transparent)`,
                }}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface CanvasNodeRendererProps extends NodeProps<CanvasNode> {
  editingNodeId: string | null;
  resizingNodeId: string | null;
  setResizingNodeId: Dispatch<SetStateAction<string | null>>;
  setEditingNodeId: Dispatch<SetStateAction<string | null>>;
  updateNodeLabel: (id: string, label: string) => void;
  updateNodeColors: (id: string, pair: CanvasNodeColorPair) => void;
}

export function CanvasNodeRenderer({
  id,
  data,
  selected,
  editingNodeId,
  resizingNodeId,
  setResizingNodeId,
  setEditingNodeId,
  updateNodeLabel,
  updateNodeColors,
}: CanvasNodeRendererProps) {
  const isEditing = editingNodeId === id;
  const isResizing = resizingNodeId === id;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const textColor = getNodeTextColor(data);
  const activeColorPair = useMemo<CanvasNodeColorPair>(() => {
    const fill =
      typeof data.color === "string" && data.color.trim()
        ? data.color
        : DEFAULT_NODE_COLOR_PAIR.fill;
    return { fill, text: textColor };
  }, [data.color, textColor]);
  const minSize = useMemo(() => getMinSizeForShape(data.shape), [data.shape]);

  useEffect(() => {
    if (!isEditing) return;
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [isEditing]);

  const onStartEditing = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setEditingNodeId(id);
    },
    [id, setEditingNodeId],
  );

  return (
    <div className="group relative h-full w-full overflow-visible [&_.react-flow__handle]:pointer-events-auto">
      <NodeResizer
        isVisible={selected && !isEditing}
        minWidth={minSize.width}
        minHeight={minSize.height}
        keepAspectRatio={data.shape === "circle"}
        onResizeStart={() => setResizingNodeId(id)}
        onResizeEnd={() => setResizingNodeId(null)}
        lineStyle={{
          borderColor: "color-mix(in oklab, var(--border) 55%, transparent)",
          opacity: 0.9,
        }}
        handleClassName={cn(
          // larger hit target; visible dot via ::after so it's still crisp
          "!h-6 !w-6 !rounded-md !border-0 !bg-transparent !shadow-none",
          "after:absolute after:left-1/2 after:top-1/2 after:h-2.5 after:w-2.5 after:-translate-x-1/2 after:-translate-y-1/2 after:rounded-[3px]",
          "after:bg-[color-mix(in_oklab,var(--background)_70%,transparent)]",
          "after:shadow-[0_0_0_1px_color-mix(in_oklab,var(--border-default)_65%,transparent),0_0_0_1px_color-mix(in_oklab,var(--accent-primary)_12%,transparent)]",
          "after:backdrop-blur-[6px]",
          "cursor-nwse-resize",
        )}
      />
      <CanvasShapeVisual
        shape={data.shape}
        label=""
        fill={data.color}
        selected={selected}
        variant="node"
      />
      {selected && !isEditing ? (
        <NodeColorToolbar
          active={activeColorPair}
          onSelect={(pair) => updateNodeColors(id, pair)}
        />
      ) : null}
      {/* pointer-events-none on the wrapper so resize borders receive events;
          pointer-events-auto only on the interactive inner element */}
      <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-3 text-center">
        {isEditing ? (
          <textarea
            ref={textareaRef}
            value={data.label}
            onChange={(e) => updateNodeLabel(id, e.target.value)}
            onBlur={() => setEditingNodeId(null)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setEditingNodeId(null);
              }
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            rows={1}
            className={cn(
              "pointer-events-auto h-auto w-full resize-none bg-transparent p-0",
              "text-center text-xs font-medium leading-snug outline-none",
              "placeholder:text-muted-foreground/65",
            )}
            style={{ color: textColor }}
            placeholder="Label…"
          />
        ) : (
          <div
            onDoubleClick={onStartEditing}
            className={cn(
              "pointer-events-auto w-full cursor-default select-none truncate text-xs font-medium leading-snug",
              data.label.trim() ? "" : "text-muted-foreground/65",
            )}
            style={data.label.trim() ? { color: textColor } : undefined}
          >
            {data.label.trim() ? data.label : "Label…"}
          </div>
        )}
      </div>
      {/* hide connection handles while resizing so resize is easier */}
      {!isResizing ? <CanvasNodeHandles selected={selected} /> : null}
    </div>
  );
}

