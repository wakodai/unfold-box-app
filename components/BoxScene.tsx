"use client";

import { useMemo, useRef, useEffect, useCallback, useState } from "react";
import { Canvas, useFrame, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls, Text } from "@react-three/drei";
import * as THREE from "three";

export interface BoxDimensions {
  width: number;
  height: number;
  depth: number;
}

export interface BoxSceneProps {
  dimensions: BoxDimensions;
  showLabels: boolean;
  showEdgeLengths: boolean;
  onProgressChange?: (progress: number, isAnimating: boolean) => void;
}

const FACE_COLORS = {
  front: "#FF6B6B",
  back: "#FF9F9F",
  top: "#4ECDC4",
  bottom: "#7BE8E2",
  left: "#45B7D1",
  right: "#7DCFE8",
} as const;

type FaceName = keyof typeof FACE_COLORS;
type HingeEdge = "top" | "bottom" | "left" | "right";
type FaceLayout = { x: number; z: number };
type LayoutState = Record<FaceName, FaceLayout>;
type DualGraphState = Record<FaceName, Record<HingeEdge, boolean>>;
type FaceSizes = Record<FaceName, [number, number]>;
type TreeState = {
  root: FaceName;
  edges: Record<FaceName, HingeEdge>;
};

type SnapCandidate = {
  edge: HingeEdge;
  target: FaceLayout;
  distance: number;
};

type DragState = {
  face: FaceName;
  pointerId: number;
  offsetX: number;
  offsetZ: number;
  snapEdge: HingeEdge | null;
};

type FaceFoldState = {
  progress: number;
  from: number;
  to: number;
  startTime: number;
  active: boolean;
};

const FACE_LABELS: Record<FaceName, string> = {
  front: "まえ",
  back: "うしろ",
  top: "うえ",
  bottom: "した",
  left: "ひだり",
  right: "みぎ",
};

const ALL_FACES = ["bottom", "front", "back", "left", "right", "top"] as const;
const HINGE_EDGES = ["top", "bottom", "left", "right"] as const;

const ADJACENCY: Record<FaceName, Record<HingeEdge, FaceName>> = {
  bottom: {
    top: "front",
    bottom: "back",
    left: "left",
    right: "right",
  },
  front: {
    top: "top",
    bottom: "bottom",
    left: "left",
    right: "right",
  },
  back: {
    top: "top",
    bottom: "bottom",
    left: "right",
    right: "left",
  },
  left: {
    top: "top",
    bottom: "bottom",
    left: "back",
    right: "front",
  },
  right: {
    top: "top",
    bottom: "bottom",
    left: "front",
    right: "back",
  },
  top: {
    top: "back",
    bottom: "front",
    left: "left",
    right: "right",
  },
};

const DEFAULT_TREE: TreeState = {
  root: "bottom",
  edges: {
    bottom: "top",
    front: "bottom",
    back: "bottom",
    left: "bottom",
    right: "bottom",
    top: "top",
  },
};

const FOLD_ANIM_MS = 500;

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

function createInitialFoldStates(): Record<FaceName, FaceFoldState> {
  return {
    bottom: { progress: 0, from: 0, to: 0, startTime: 0, active: false },
    front: { progress: 0, from: 0, to: 0, startTime: 0, active: false },
    back: { progress: 0, from: 0, to: 0, startTime: 0, active: false },
    left: { progress: 0, from: 0, to: 0, startTime: 0, active: false },
    right: { progress: 0, from: 0, to: 0, startTime: 0, active: false },
    top: { progress: 0, from: 0, to: 0, startTime: 0, active: false },
  };
}

function createEmptyDualGraph(): DualGraphState {
  return {
    bottom: { top: false, bottom: false, left: false, right: false },
    front: { top: false, bottom: false, left: false, right: false },
    back: { top: false, bottom: false, left: false, right: false },
    left: { top: false, bottom: false, left: false, right: false },
    right: { top: false, bottom: false, left: false, right: false },
    top: { top: false, bottom: false, left: false, right: false },
  };
}

function cloneDualGraph(graph: DualGraphState): DualGraphState {
  return {
    bottom: { ...graph.bottom },
    front: { ...graph.front },
    back: { ...graph.back },
    left: { ...graph.left },
    right: { ...graph.right },
    top: { ...graph.top },
  };
}

function getEdgeBetweenFaces(from: FaceName, to: FaceName): HingeEdge | null {
  for (const edge of HINGE_EDGES) {
    if (ADJACENCY[from][edge] === to) {
      return edge;
    }
  }
  return null;
}

function setDualConnection(graph: DualGraphState, face: FaceName, edge: HingeEdge, connected: boolean) {
  graph[face][edge] = connected;
  const neighbor = ADJACENCY[face][edge];
  const reverse = getEdgeBetweenFaces(neighbor, face);
  if (reverse) {
    graph[neighbor][reverse] = connected;
  }
}

function treeToDualGraph(tree: TreeState): DualGraphState {
  const graph = createEmptyDualGraph();
  for (const face of ALL_FACES) {
    if (face === tree.root) {
      continue;
    }
    setDualConnection(graph, face, tree.edges[face], true);
  }
  return graph;
}

function getConnectedEdgesForFace(graph: DualGraphState, face: FaceName): HingeEdge[] {
  return HINGE_EDGES.filter((edge) => graph[face][edge]);
}

function getFaceSizes(dimensions: BoxDimensions): FaceSizes {
  const { width: w, height: h, depth: d } = dimensions;
  return {
    bottom: [w, d],
    top: [w, d],
    front: [w, h],
    back: [w, h],
    left: [d, h],
    right: [d, h],
  };
}

function getEdgeOffset(size: [number, number], edge: HingeEdge): FaceLayout {
  const [sx, sz] = size;
  switch (edge) {
    case "top":
      return { x: 0, z: sz / 2 };
    case "bottom":
      return { x: 0, z: -sz / 2 };
    case "left":
      return { x: -sx / 2, z: 0 };
    case "right":
      return { x: sx / 2, z: 0 };
  }
}

function getFoldBasis(size: [number, number], edge: HingeEdge) {
  const [sx, sz] = size;
  const pivot =
    edge === "top"
      ? new THREE.Vector3(0, 0, sz / 2)
      : edge === "bottom"
      ? new THREE.Vector3(0, 0, -sz / 2)
      : edge === "left"
      ? new THREE.Vector3(-sx / 2, 0, 0)
      : new THREE.Vector3(sx / 2, 0, 0);

  const axis =
    edge === "top" || edge === "bottom"
      ? new THREE.Vector3(1, 0, 0)
      : new THREE.Vector3(0, 0, 1);

  const center = new THREE.Vector3(0, 0, 0);
  const plus = center
    .clone()
    .sub(pivot)
    .applyAxisAngle(axis, Math.PI / 2)
    .add(pivot);
  const minus = center
    .clone()
    .sub(pivot)
    .applyAxisAngle(axis, -Math.PI / 2)
    .add(pivot);

  const openAngle = plus.y >= minus.y ? Math.PI / 2 : -Math.PI / 2;
  return { pivot, axis, openAngle };
}

function buildLayoutFromGraph(graph: DualGraphState, sizes: FaceSizes, root: FaceName): LayoutState | null {
  const layout: Partial<LayoutState> = { [root]: { x: 0, z: 0 } };
  const stack: FaceName[] = [root];

  while (stack.length > 0) {
    const face = stack.pop();
    if (!face) {
      continue;
    }

    const facePos = layout[face];
    if (!facePos) {
      continue;
    }

    for (const edge of HINGE_EDGES) {
      if (!graph[face][edge]) {
        continue;
      }

      const neighbor = ADJACENCY[face][edge];
      if (layout[neighbor]) {
        continue;
      }

      const reverseEdge = getEdgeBetweenFaces(neighbor, face);
      if (!reverseEdge) {
        continue;
      }

      const edgeOffset = getEdgeOffset(sizes[face], edge);
      const reverseOffset = getEdgeOffset(sizes[neighbor], reverseEdge);

      layout[neighbor] = {
        x: facePos.x + edgeOffset.x - reverseOffset.x,
        z: facePos.z + edgeOffset.z - reverseOffset.z,
      };

      stack.push(neighbor);
    }
  }

  for (const face of ALL_FACES) {
    if (!layout[face]) {
      return null;
    }
  }

  return layout as LayoutState;
}

function hasRectangleOverlap(
  aPos: FaceLayout,
  aSize: [number, number],
  bPos: FaceLayout,
  bSize: [number, number],
  eps = 1e-3
): boolean {
  const overlapX = Math.abs(aPos.x - bPos.x) < (aSize[0] + bSize[0]) / 2 - eps;
  const overlapZ = Math.abs(aPos.z - bPos.z) < (aSize[1] + bSize[1]) / 2 - eps;
  return overlapX && overlapZ;
}

function hasAnyOverlap(layout: LayoutState, sizes: FaceSizes): boolean {
  for (let i = 0; i < ALL_FACES.length; i += 1) {
    for (let j = i + 1; j < ALL_FACES.length; j += 1) {
      const a = ALL_FACES[i];
      const b = ALL_FACES[j];
      if (hasRectangleOverlap(layout[a], sizes[a], layout[b], sizes[b])) {
        return true;
      }
    }
  }
  return false;
}

function normalizeLayout(layout: LayoutState, sizes: FaceSizes): LayoutState {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (const face of ALL_FACES) {
    const [sx, sz] = sizes[face];
    const pos = layout[face];
    minX = Math.min(minX, pos.x - sx / 2);
    maxX = Math.max(maxX, pos.x + sx / 2);
    minZ = Math.min(minZ, pos.z - sz / 2);
    maxZ = Math.max(maxZ, pos.z + sz / 2);
  }

  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;

  return {
    bottom: { x: layout.bottom.x - cx, z: layout.bottom.z - cz },
    front: { x: layout.front.x - cx, z: layout.front.z - cz },
    back: { x: layout.back.x - cx, z: layout.back.z - cz },
    left: { x: layout.left.x - cx, z: layout.left.z - cz },
    right: { x: layout.right.x - cx, z: layout.right.z - cz },
    top: { x: layout.top.x - cx, z: layout.top.z - cz },
  };
}

function createRandomTreeGraph(): { graph: DualGraphState; root: FaceName } {
  const graph = createEmptyDualGraph();
  const root = ALL_FACES[Math.floor(Math.random() * ALL_FACES.length)];
  const visited = new Set<FaceName>([root]);

  while (visited.size < ALL_FACES.length) {
    const candidates: Array<{ face: FaceName; edge: HingeEdge; neighbor: FaceName }> = [];

    for (const face of visited) {
      for (const edge of HINGE_EDGES) {
        const neighbor = ADJACENCY[face][edge];
        if (!visited.has(neighbor)) {
          candidates.push({ face, edge, neighbor });
        }
      }
    }

    if (candidates.length === 0) {
      break;
    }

    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    setDualConnection(graph, pick.face, pick.edge, true);
    visited.add(pick.neighbor);
  }

  return { graph, root };
}

function createProblemFromTree(tree: TreeState, sizes: FaceSizes): { layout: LayoutState; graph: DualGraphState } {
  const graph = treeToDualGraph(tree);
  const layout = buildLayoutFromGraph(graph, sizes, tree.root);

  if (!layout) {
    const fallback: LayoutState = {
      bottom: { x: 0, z: 0 },
      front: { x: 0, z: 2 },
      back: { x: 0, z: -2 },
      left: { x: -2, z: 0 },
      right: { x: 2, z: 0 },
      top: { x: 0, z: -4 },
    };
    return { layout: fallback, graph };
  }

  return { layout: normalizeLayout(layout, sizes), graph };
}

function generateRandomProblem(dimensions: BoxDimensions): { layout: LayoutState; graph: DualGraphState } {
  const sizes = getFaceSizes(dimensions);

  for (let attempt = 0; attempt < 240; attempt += 1) {
    const { graph, root } = createRandomTreeGraph();
    const layout = buildLayoutFromGraph(graph, sizes, root);

    if (!layout) {
      continue;
    }

    const normalized = normalizeLayout(layout, sizes);
    if (!hasAnyOverlap(normalized, sizes)) {
      return { layout: normalized, graph };
    }
  }

  return createProblemFromTree(DEFAULT_TREE, sizes);
}

function canPlaceWithoutOverlap(
  face: FaceName,
  nextPos: FaceLayout,
  layout: LayoutState,
  sizes: FaceSizes,
  ignoreFaces: FaceName[] = []
): boolean {
  const ignore = new Set(ignoreFaces);

  for (const other of ALL_FACES) {
    if (other === face || ignore.has(other)) {
      continue;
    }

    if (hasRectangleOverlap(nextPos, sizes[face], layout[other], sizes[other])) {
      return false;
    }
  }

  return true;
}

function findSnapCandidate(
  face: FaceName,
  proposedPos: FaceLayout,
  layout: LayoutState,
  graph: DualGraphState,
  sizes: FaceSizes
): SnapCandidate | null {
  const [sx, sz] = sizes[face];
  const threshold = Math.max(0.3, Math.min(sx, sz) * 0.45);
  let best: SnapCandidate | null = null;

  for (const edge of HINGE_EDGES) {
    if (graph[face][edge]) {
      continue;
    }

    const neighbor = ADJACENCY[face][edge];
    const reverseEdge = getEdgeBetweenFaces(neighbor, face);

    if (!reverseEdge) {
      continue;
    }

    const neighborPos = layout[neighbor];
    const edgeOffset = getEdgeOffset(sizes[face], edge);
    const reverseOffset = getEdgeOffset(sizes[neighbor], reverseEdge);

    const target = {
      x: neighborPos.x + reverseOffset.x - edgeOffset.x,
      z: neighborPos.z + reverseOffset.z - edgeOffset.z,
    };

    const distance = Math.hypot(target.x - proposedPos.x, target.z - proposedPos.z);
    if (distance > threshold) {
      continue;
    }

    if (!canPlaceWithoutOverlap(face, target, layout, sizes, [neighbor])) {
      continue;
    }

    if (!best || distance < best.distance) {
      best = { edge, target, distance };
    }
  }

  return best;
}

function FaceTile({
  face,
  size,
  position,
  showLabels,
  showEdgeLengths,
  isEditMode,
  setFoldRef,
  onClick,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: {
  face: FaceName;
  size: [number, number];
  position: FaceLayout;
  showLabels: boolean;
  showEdgeLengths: boolean;
  isEditMode: boolean;
  setFoldRef: (node: THREE.Group | null) => void;
  onClick: (event: ThreeEvent<MouseEvent>) => void;
  onPointerDown: (event: ThreeEvent<PointerEvent>) => void;
  onPointerMove: (event: ThreeEvent<PointerEvent>) => void;
  onPointerUp: (event: ThreeEvent<PointerEvent>) => void;
}) {
  const [sx, sz] = size;
  const planeGeo = useMemo(() => new THREE.PlaneGeometry(sx, sz), [sx, sz]);
  const edgeGeo = useMemo(() => new THREE.EdgesGeometry(planeGeo), [planeGeo]);

  useEffect(() => {
    return () => {
      planeGeo.dispose();
      edgeGeo.dispose();
    };
  }, [planeGeo, edgeGeo]);

  const labelSize = Math.min(sx, sz) * 0.2;

  return (
    <group position={[position.x, 0, position.z]}>
      <group
        ref={setFoldRef}
        matrixAutoUpdate={false}
      >
        <mesh
          geometry={planeGeo}
          rotation={[-Math.PI / 2, 0, 0]}
          onClick={onClick}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
        >
          <meshStandardMaterial
            color={FACE_COLORS[face]}
            transparent
            opacity={isEditMode ? 0.95 : 0.9}
            emissive={isEditMode ? "#fef08a" : "#000000"}
            emissiveIntensity={isEditMode ? 0.1 : 0}
            side={THREE.DoubleSide}
          />
        </mesh>

        <lineSegments geometry={edgeGeo} rotation={[-Math.PI / 2, 0, 0]}>
          <lineBasicMaterial color="#1f2937" />
        </lineSegments>

        {showLabels && (
          <Text
            position={[0, 0.035, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            fontSize={labelSize}
            color="#111827"
            anchorX="center"
            anchorY="middle"
            outlineWidth={labelSize * 0.06}
            outlineColor="white"
          >
            {FACE_LABELS[face]}
          </Text>
        )}

        {showEdgeLengths && (
          <>
            <Text
              position={[0, 0.03, sz / 2 + 0.16]}
              rotation={[-Math.PI / 2, 0, 0]}
              fontSize={0.16}
              color="#0f172a"
              anchorX="center"
              anchorY="middle"
              outlineWidth={0.012}
              outlineColor="white"
            >
              {`${sx}`}
            </Text>
            <Text
              position={[sx / 2 + 0.16, 0.03, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
              fontSize={0.16}
              color="#0f172a"
              anchorX="center"
              anchorY="middle"
              outlineWidth={0.012}
              outlineColor="white"
            >
              {`${sz}`}
            </Text>
          </>
        )}
      </group>
    </group>
  );
}

function Scene({
  dimensions,
  showLabels,
  showEdgeLengths,
  onProgressChange,
  isEditMode,
}: BoxSceneProps & {
  isEditMode: boolean;
}) {
  const faceSizes = useMemo(() => getFaceSizes(dimensions), [dimensions]);
  const initialProblem = useMemo(() => generateRandomProblem(dimensions), [dimensions]);
  const [layout, setLayout] = useState<LayoutState>(initialProblem.layout);
  const [connections, setConnections] = useState<DualGraphState>(initialProblem.graph);

  const layoutRef = useRef(layout);
  const connectionsRef = useRef(connections);
  const dragRef = useRef<DragState | null>(null);
  const foldStatesRef = useRef(createInitialFoldStates());
  const foldGroupRefs = useRef<Record<FaceName, THREE.Group | null>>({
    bottom: null,
    front: null,
    back: null,
    left: null,
    right: null,
    top: null,
  });
  const tempMatricesRef = useRef({
    pivot: new THREE.Matrix4(),
    rotate: new THREE.Matrix4(),
    unpivot: new THREE.Matrix4(),
    local: new THREE.Matrix4(),
    identity: new THREE.Matrix4().identity(),
  });
  const lastProgressReportRef = useRef({ progress: 0, isAnimating: false });

  useEffect(() => {
    layoutRef.current = layout;
  }, [layout]);

  useEffect(() => {
    connectionsRef.current = connections;
  }, [connections]);

  useEffect(() => {
    onProgressChange?.(0, false);
    lastProgressReportRef.current = { progress: 0, isAnimating: false };
  }, [onProgressChange]);

  useEffect(() => {
    if (!isEditMode) {
      return;
    }

    const foldStates = foldStatesRef.current;
    for (const face of ALL_FACES) {
      foldStates[face].progress = 0;
      foldStates[face].from = 0;
      foldStates[face].to = 0;
      foldStates[face].active = false;
    }
    onProgressChange?.(0, false);
  }, [isEditMode, onProgressChange]);

  const handlePointerDown = useCallback(
    (face: FaceName, event: ThreeEvent<PointerEvent>) => {
      if (!isEditMode) {
        return;
      }

      event.stopPropagation();
      const target = event.target as
        | {
            setPointerCapture?: (pointerId: number) => void;
          }
        | null;
      target?.setPointerCapture?.(event.pointerId);

      const facePos = layoutRef.current[face];
      const connectedEdges = getConnectedEdgesForFace(connectionsRef.current, face);

      if (connectedEdges.length > 0) {
        setConnections((prev) => {
          const next = cloneDualGraph(prev);
          for (const edge of connectedEdges) {
            setDualConnection(next, face, edge, false);
          }
          connectionsRef.current = next;
          return next;
        });
      }

      dragRef.current = {
        face,
        pointerId: event.pointerId,
        offsetX: facePos.x - event.point.x,
        offsetZ: facePos.z - event.point.z,
        snapEdge: null,
      };
    },
    [isEditMode]
  );

  const handlePointerMove = useCallback(
    (face: FaceName, event: ThreeEvent<PointerEvent>) => {
      if (!isEditMode) {
        return;
      }

      const drag = dragRef.current;
      if (!drag || drag.face !== face || drag.pointerId !== event.pointerId) {
        return;
      }

      event.stopPropagation();

      const proposed = {
        x: event.point.x + drag.offsetX,
        z: event.point.z + drag.offsetZ,
      };

      const snap = findSnapCandidate(face, proposed, layoutRef.current, connectionsRef.current, faceSizes);
      const nextPos = snap ? snap.target : proposed;

      if (!canPlaceWithoutOverlap(face, nextPos, layoutRef.current, faceSizes)) {
        return;
      }

      drag.snapEdge = snap ? snap.edge : null;

      setLayout((prev) => {
        const next = {
          ...prev,
          [face]: nextPos,
        };
        layoutRef.current = next;
        return next;
      });
    },
    [isEditMode, faceSizes]
  );

  const handlePointerUp = useCallback(
    (face: FaceName, event: ThreeEvent<PointerEvent>) => {
      if (!isEditMode) {
        return;
      }

      const drag = dragRef.current;
      if (!drag || drag.face !== face || drag.pointerId !== event.pointerId) {
        return;
      }

      event.stopPropagation();
      const target = event.target as
        | {
            releasePointerCapture?: (pointerId: number) => void;
          }
        | null;
      target?.releasePointerCapture?.(event.pointerId);

      if (drag.snapEdge) {
        setConnections((prev) => {
          const next = cloneDualGraph(prev);
          setDualConnection(next, face, drag.snapEdge!, true);
          connectionsRef.current = next;
          return next;
        });
      }

      dragRef.current = null;
    },
    [isEditMode]
  );

  const handleFaceClick = useCallback(
    (face: FaceName, event: ThreeEvent<MouseEvent>) => {
      if (isEditMode) {
        return;
      }

      event.stopPropagation();
      const connected = getConnectedEdgesForFace(connectionsRef.current, face);
      if (connected.length === 0) {
        return;
      }

      const state = foldStatesRef.current[face];
      const isOpen = state.active ? state.to > 0.5 : state.progress > 0.5;
      state.from = state.progress;
      state.to = isOpen ? 0 : 1;
      state.startTime = performance.now();
      state.active = true;
    },
    [isEditMode]
  );

  useFrame(() => {
    const now = performance.now();
    const foldStates = foldStatesRef.current;
    const temp = tempMatricesRef.current;
    const bases: Record<FaceName, ReturnType<typeof getFoldBasis> | null> = {
      bottom: null,
      front: null,
      back: null,
      left: null,
      right: null,
      top: null,
    };

    for (const face of ALL_FACES) {
      const connected = getConnectedEdgesForFace(connectionsRef.current, face);
      const edge = connected[0] ?? null;
      bases[face] = edge ? getFoldBasis(faceSizes[face], edge) : null;
    }

    let anyAnimating = false;
    let sum = 0;

    for (const face of ALL_FACES) {
      const state = foldStates[face];
      if (state.active) {
        const elapsed = now - state.startTime;
        const t = Math.min(elapsed / FOLD_ANIM_MS, 1);
        state.progress = state.from + (state.to - state.from) * easeInOut(t);

        if (t >= 1) {
          state.progress = state.to;
          state.active = false;
        } else {
          anyAnimating = true;
        }
      }

      const basis = bases[face];
      const group = foldGroupRefs.current[face];
      if (!group) {
        sum += state.progress;
        continue;
      }

      if (!basis || state.progress < 1e-5) {
        group.matrix.copy(temp.identity);
        group.matrixWorldNeedsUpdate = true;
        sum += 0;
        continue;
      }

      const angle = basis.openAngle * state.progress;
      temp.pivot.makeTranslation(basis.pivot.x, basis.pivot.y, basis.pivot.z);
      temp.rotate.makeRotationAxis(basis.axis, angle);
      temp.unpivot.makeTranslation(-basis.pivot.x, -basis.pivot.y, -basis.pivot.z);
      temp.local.copy(temp.pivot).multiply(temp.rotate).multiply(temp.unpivot);

      group.matrix.copy(temp.local);
      group.matrixWorldNeedsUpdate = true;
      sum += state.progress;
    }

    const avg = sum / ALL_FACES.length;
    const prev = lastProgressReportRef.current;
    if (Math.abs(prev.progress - avg) > 1e-4 || prev.isAnimating !== anyAnimating) {
      lastProgressReportRef.current = { progress: avg, isAnimating: anyAnimating };
      onProgressChange?.(avg, anyAnimating);
    }
  });

  return (
    <>
      <ambientLight intensity={0.85} />
      <directionalLight position={[6, 9, 5]} intensity={0.6} />
      <directionalLight position={[-5, 4, -6]} intensity={0.35} />

      <gridHelper args={[24, 24, "#94a3b8", "#cbd5e1"]} position={[0, -0.02, 0]} />

      {ALL_FACES.map((face) => (
        <FaceTile
          key={face}
          face={face}
          size={faceSizes[face]}
          position={layout[face]}
          showLabels={showLabels}
          showEdgeLengths={showEdgeLengths}
          isEditMode={isEditMode}
          setFoldRef={(node) => {
            foldGroupRefs.current[face] = node;
          }}
          onClick={(event) => handleFaceClick(face, event)}
          onPointerDown={(event) => handlePointerDown(face, event)}
          onPointerMove={(event) => handlePointerMove(face, event)}
          onPointerUp={(event) => handlePointerUp(face, event)}
        />
      ))}

      <OrbitControls
        enableRotate={!isEditMode}
        enablePan={!isEditMode}
        minDistance={6}
        maxDistance={28}
        enableDamping
        dampingFactor={0.12}
      />
    </>
  );
}

export default function BoxScene(props: BoxSceneProps) {
  const [problemVersion, setProblemVersion] = useState(0);
  const [isEditMode, setIsEditMode] = useState(false);
  const sceneKey = `${problemVersion}-${props.dimensions.width}-${props.dimensions.height}-${props.dimensions.depth}`;

  const handleNextProblem = useCallback(() => {
    setProblemVersion((prev) => prev + 1);
    setIsEditMode(false);
  }, []);

  const handleToggleEdit = useCallback(() => {
    setIsEditMode((prev) => !prev);
  }, []);

  return (
    <div className="relative h-full w-full">
      <Canvas
        camera={{ position: [8, 8, 8], fov: 48 }}
        style={{ width: "100%", height: "100%", background: "transparent" }}
        gl={{ antialias: true, powerPreference: "high-performance" }}
      >
        <Scene
          key={sceneKey}
          {...props}
          isEditMode={isEditMode}
        />
      </Canvas>

      <div className="pointer-events-none absolute right-3 bottom-3 z-20 flex flex-col items-end gap-3">
        <button
          onClick={handleNextProblem}
          className="pointer-events-auto rounded-2xl border-2 border-sky-600 bg-sky-500 px-5 py-3 text-base font-black text-white shadow-lg transition-all active:scale-95"
        >
          つぎのもんだい
        </button>
        <button
          onClick={handleToggleEdit}
          className={`pointer-events-auto rounded-2xl border-2 px-5 py-3 text-base font-black text-white shadow-lg transition-all active:scale-95 ${
            isEditMode
              ? "border-emerald-700 bg-emerald-600"
              : "border-orange-600 bg-orange-500"
          }`}
        >
          {isEditMode ? "てんかいずをかくてい" : "てんかいずをへんしゅう"}
        </button>
      </div>
    </div>
  );
}
