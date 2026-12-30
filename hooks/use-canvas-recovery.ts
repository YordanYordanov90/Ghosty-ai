"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation } from "@liveblocks/react";
import type { OnEdgesChange, OnNodesChange } from "@xyflow/react";
import type { CanvasEdge, CanvasNode, CanvasSnapshot } from "@/types/canvas";
import {
  canApplyRecovery,
  recoverySnapshotToOffer,
  shouldProbeSavedCanvas,
} from "@/lib/canvas-recovery-policy";
import type { SaveStatus } from "./use-canvas-autosave";

interface Options extends CanvasSnapshot {
  roomId: string;
  onNodesChange: OnNodesChange<CanvasNode>;
  onEdgesChange: OnEdgesChange<CanvasEdge>;
  onSaveStatusChange?: (status: SaveStatus) => void;
  onRestored: () => void;
}

export function useCanvasRecovery(options: Options) {
  const { roomId, nodes, edges, onNodesChange, onEdgesChange, onSaveStatusChange, onRestored } = options;
  const [recoverySnapshot, setRecoverySnapshot] = useState<CanvasSnapshot | null>(null);
  const [recoveryChecked, setRecoveryChecked] = useState(false);
  const [recoveryFailed, setRecoveryFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const version = useRef(0);
  useEffect(() => { version.current += 1; }, [nodes, edges]);

  const isLiveCanvasEmpty = useMutation(({ storage }) => {
    const flow = storage.get("flow");
    if (!flow) return true;
    const maps = flow as unknown as { get: (key: "nodes" | "edges") => { size: number } | undefined };
    return !(maps.get("nodes")?.size || maps.get("edges")?.size);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const initialVersion = version.current;
    void (async () => {
      try {
        await Promise.resolve();
        if (controller.signal.aborted) return;
        if (!shouldProbeSavedCanvas(nodes.length, edges.length)) {
          setRecoveryChecked(true);
          return;
        }
        const res = await fetch(`/api/projects/${roomId}/canvas`, { signal: controller.signal });
        if (!res.ok) throw new Error("Canvas recovery unavailable");
        const data = await res.json();
        if (controller.signal.aborted) return;
        const offer = recoverySnapshotToOffer({
          snapshot: data,
          graphVersionAtStart: initialVersion,
          graphVersionNow: version.current,
          liveRoomEmpty: isLiveCanvasEmpty(),
        });
        if (offer) setRecoverySnapshot(offer);
        setRecoveryChecked(true);
      } catch {
        if (!controller.signal.aborted) { setRecoveryFailed(true); onSaveStatusChange?.("error"); }
      }
    })();
    return () => controller.abort();
    // Recovery uses the initial graph for this attempt and rechecks live storage before restoring.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, attempt]);

  const restoreCanvas = () => {
    const snapshot = recoverySnapshot;
    if (!snapshot || !canApplyRecovery(isLiveCanvasEmpty(), snapshot)) {
      setRecoverySnapshot(null);
      return;
    }
    onNodesChange(snapshot.nodes.map(item => ({ type: "add", item })));
    onEdgesChange(snapshot.edges.map(item => ({ type: "add", item })));
    setRecoverySnapshot(null);
    onRestored();
  };
  return {
    recoverySnapshot, recoveryChecked, recoveryFailed, restoreCanvas,
    dismissRecovery: () => setRecoverySnapshot(null),
    retryRecovery: () => { setRecoveryFailed(false); setAttempt(value => value + 1); },
  };
}
