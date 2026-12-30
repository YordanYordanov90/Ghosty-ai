"use client";

import { useMutation } from "@liveblocks/react";
import type { CanvasNodeColorPair } from "@/types/canvas";

export function useCanvasEditing() {
  const commitEdgeLabel = useMutation(
    ({ storage }, edgeId: string, label: string) => {
      const flow = storage.get("flow");
      if (!flow) return;
      const edges = (flow as unknown as { get: (k: "edges") => unknown }).get(
        "edges",
      ) as
        | {
            get: (id: string) => unknown;
          }
        | undefined;
      const edge = edges?.get(edgeId) as
        | {
            get: (k: "data") => unknown;
          }
        | undefined;
      const dataObj = edge?.get("data") as
        | {
            set: (k: "label", v: string) => void;
          }
        | undefined;
      dataObj?.set("label", label);
    },
    [],
  );

  const updateNodeLabel = useMutation(
    ({ storage }, nodeId: string, label: string) => {
      const flow = storage.get("flow");
      if (!flow) return;
      // `flow.nodes[id].data.label = label` (synced)
      const nodes = (flow as unknown as { get: (k: "nodes") => unknown }).get(
        "nodes",
      ) as
        | {
            get: (id: string) => unknown;
          }
        | undefined;
      const node = nodes?.get(nodeId) as
        | {
            get: (k: "data") => unknown;
          }
        | undefined;
      const dataObj = node?.get("data") as
        | {
            set: (k: "label", v: string) => void;
          }
        | undefined;
      dataObj?.set("label", label);
    },
    [],
  );

  const updateNodeColors = useMutation(
    ({ storage }, nodeId: string, pair: CanvasNodeColorPair) => {
      const flow = storage.get("flow");
      if (!flow) return;
      const nodes = (flow as unknown as { get: (k: "nodes") => unknown }).get(
        "nodes",
      ) as
        | {
            get: (id: string) => unknown;
          }
        | undefined;
      const node = nodes?.get(nodeId) as
        | {
            get: (k: "data") => unknown;
          }
        | undefined;
      const dataObj = node?.get("data") as
        | {
            set: (k: "color" | "textColor", v: string) => void;
          }
        | undefined;
      dataObj?.set("color", pair.fill);
      dataObj?.set("textColor", pair.text);
    },
    [],
  );

  return { commitEdgeLabel, updateNodeLabel, updateNodeColors };
}
