"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CanvasEdge, CanvasNode } from "@/types/canvas";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

interface Options {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  projectId: string;
  enabled: boolean;
  onStatusChange?: (status: SaveStatus) => void;
}

export function useCanvasAutosave({ nodes, edges, projectId, enabled, onStatusChange }: Options) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const latest = useRef({ nodes, edges });
  const revision = useRef<number | null>(null);
  const dirty = useRef(false);
  const running = useRef(false);
  const generation = useRef(0);
  const retries = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const notify = useRef(onStatusChange);

  useEffect(() => { notify.current = onStatusChange; }, [onStatusChange]);

  const update = useCallback((next: SaveStatus) => {
    setStatus(next);
    notify.current?.(next);
  }, []);

  const getRevision = useCallback(async () => {
    const response = await fetch(`/api/projects/${projectId}/canvas?metadata=1`, { cache: "no-store" });
    if (!response.ok) throw new Error("Canvas metadata unavailable");
    const result = await response.json();
    if (!Number.isInteger(result.revision)) throw new Error("Invalid canvas revision");
    return result.revision as number;
  }, [projectId]);

  const save = useCallback(async function saveLatest() {
    if (!enabled || running.current || !dirty.current || revision.current === null) return;
    const currentGeneration = generation.current;
    running.current = true;
    dirty.current = false;
    update("saving");
    try {
      const response = await fetch(`/api/projects/${projectId}/canvas`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...latest.current, expectedRevision: revision.current }),
      });
      if (currentGeneration !== generation.current) return;
      if (response.status === 409) {
        const next = await getRevision();
        if (currentGeneration !== generation.current) return;
        revision.current = next;
        dirty.current = true;
        retries.current += 1;
        if (retries.current > 4) { dirty.current = false; update("error"); }
      } else {
        if (!response.ok) throw new Error("Canvas save unavailable");
        const result = await response.json();
        if (currentGeneration !== generation.current) return;
        if (!Number.isInteger(result.revision)) throw new Error("Invalid canvas revision");
        revision.current = result.revision;
        retries.current = 0;
        update("saved");
      }
    } catch {
      if (currentGeneration === generation.current) {
        retries.current += 1;
        dirty.current = retries.current <= 4;
        update("error");
      }
    } finally {
      if (currentGeneration === generation.current) {
        running.current = false;
        if (dirty.current) {
          clearTimeout(timer.current);
          timer.current = setTimeout(() => void saveLatest(), 1500);
        }
      }
    }
  }, [enabled, getRevision, projectId, update]);

  useEffect(() => {
    const currentGeneration = ++generation.current;
    revision.current = null;
    running.current = false;
    let retry: ReturnType<typeof setTimeout>;
    const initialize = async () => {
      try {
        const value = await getRevision();
        if (currentGeneration !== generation.current) return;
        revision.current = value;
        if (dirty.current) void save();
      } catch {
        if (currentGeneration !== generation.current) return;
        update("error");
        retry = setTimeout(initialize, 5000);
      }
    };
    void initialize();
    return () => {
      generation.current += 1;
      clearTimeout(retry);
      clearTimeout(timer.current);
    };
  }, [getRevision, save, update]);

  useEffect(() => {
    const changed = latest.current.nodes !== nodes || latest.current.edges !== edges;
    if (changed) {
      latest.current = { nodes, edges };
      dirty.current = enabled || nodes.length > 0 || edges.length > 0;
      retries.current = 0;
    }
    if (!enabled || !dirty.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 1500);
    return () => clearTimeout(timer.current);
  }, [nodes, edges, enabled, save]);

  const retry = useCallback(() => {
    retries.current = 0;
    dirty.current = true;
    void save();
  }, [save]);

  return { status, retry };
}
