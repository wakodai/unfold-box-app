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

export type FoldSpeed = "fast" | "slow";
export type FoldActionKind = "open_all" | "close_all";

export interface FoldActionRequest {
  type: FoldActionKind;
  id: number;
}

export interface BoxSceneProps {
  dimensions: BoxDimensions;
  showLabels: boolean;
  showEdgeLengths: boolean;
  foldSpeed: FoldSpeed;
  actionRequest?: FoldActionRequest | null;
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
type QuarterTurn = 0 | 1 | 2 | 3;
type FaceLayout = { x: number; z: number };
type FacePose2D = FaceLayout & { turn: QuarterTurn };
type PoseState = Record<FaceName, FacePose2D>;
type FaceSizes = Record<FaceName, [number, number]>;
type NetTree = {
  root: FaceName;
  edgeToParent: Partial<Record<FaceName, HingeEdge>>;
};
type FaceFoldState = {
  progress: number;
  from: number;
  to: number;
  startTime: number;
  active: boolean;
};
type DragState = {
  face: FaceName;
  pointerId: number;
  offsetX: number;
  offsetZ: number;
  subtree: FaceName[];
  subtreeOffsets: Partial<Record<FaceName, FaceLayout>>;
  previewPoses: PoseState;
  snapTree: NetTree | null;
};
type SnapCandidate = {
  tree: NetTree;
  poses: PoseState;
  distance: number;
};
type OrderedChildren = Record<FaceName, FaceName[]>;
type RelationTurns = Record<FaceName, Record<HingeEdge, QuarterTurn>>;
type RelationPlacement = {
  axis: "x" | "z";
  childOffset: FaceLayout;
  closeAngle: number;
  parentEdge: HingeEdge;
  turn: QuarterTurn;
};
type CanonicalVec3 = { x: number; y: number; z: number };
type CanonicalFrame = {
  center: CanonicalVec3;
  u: CanonicalVec3;
  v: CanonicalVec3;
  size: [number, number];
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
const ROOT_FACE: FaceName = "bottom";
const INITIAL_ROOT_POSE: FacePose2D = { x: 0, z: 0, turn: 0 };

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

const DEFAULT_TREE: NetTree = {
  root: ROOT_FACE,
  edgeToParent: {
    front: "bottom",
    back: "bottom",
    left: "bottom",
    right: "bottom",
    top: "top",
  },
};

const FOLD_ANIM_MS = 500;

function createFaceRecord<T>(factory: (face: FaceName) => T): Record<FaceName, T> {
  return {
    bottom: factory("bottom"),
    front: factory("front"),
    back: factory("back"),
    left: factory("left"),
    right: factory("right"),
    top: factory("top"),
  };
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

function createInitialFoldStates(): Record<FaceName, FaceFoldState> {
  return createFaceRecord(() => ({
    progress: 0,
    from: 0,
    to: 0,
    startTime: 0,
    active: false,
  }));
}

function normalizeTurn(turn: number): QuarterTurn {
  const next = ((turn % 4) + 4) % 4;
  return next as QuarterTurn;
}

function quarterTurnToRadians(turn: QuarterTurn): number {
  return turn * (Math.PI / 2);
}

function rotatePointByTurn(point: FaceLayout, turn: QuarterTurn): FaceLayout {
  switch (turn) {
    case 0:
      return { x: point.x, z: point.z };
    case 1:
      return { x: point.z, z: -point.x };
    case 2:
      return { x: -point.x, z: -point.z };
    case 3:
      return { x: -point.z, z: point.x };
  }
}

function getRotatedSize(size: [number, number], turn: QuarterTurn): [number, number] {
  return turn % 2 === 0 ? size : [size[1], size[0]];
}

function getLocalEdgeCenter(size: [number, number], edge: HingeEdge): FaceLayout {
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

function getEdgeBetweenFaces(from: FaceName, to: FaceName): HingeEdge | null {
  for (const edge of HINGE_EDGES) {
    if (ADJACENCY[from][edge] === to) {
      return edge;
    }
  }
  return null;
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

function add3(a: CanonicalVec3, b: CanonicalVec3): CanonicalVec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function mul3(a: CanonicalVec3, scalar: number): CanonicalVec3 {
  return { x: a.x * scalar, y: a.y * scalar, z: a.z * scalar };
}

function dot3(a: CanonicalVec3, b: CanonicalVec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: CanonicalVec3, b: CanonicalVec3): CanonicalVec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function length3(a: CanonicalVec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

function normalize3(a: CanonicalVec3): CanonicalVec3 {
  const len = length3(a);
  return { x: a.x / len, y: a.y / len, z: a.z / len };
}

function approx3(a: CanonicalVec3, b: CanonicalVec3, eps = 1e-6): boolean {
  return Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) < eps && Math.abs(a.z - b.z) < eps;
}

function rotateAroundAxis(vector: CanonicalVec3, axis: CanonicalVec3, angle: number): CanonicalVec3 {
  const unitAxis = normalize3(axis);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return add3(
    add3(mul3(vector, cos), mul3(cross3(unitAxis, vector), sin)),
    mul3(unitAxis, dot3(unitAxis, vector) * (1 - cos))
  );
}

function getCanonicalFrame(face: FaceName): CanonicalFrame {
  const dims = { width: 2, height: 3, depth: 5 };
  const { width: w, height: h, depth: d } = dims;
  switch (face) {
    case "bottom":
      return {
        center: { x: 0, y: 0, z: 0 },
        u: { x: 1, y: 0, z: 0 },
        v: { x: 0, y: 0, z: 1 },
        size: [w, d],
      };
    case "front":
      return {
        center: { x: 0, y: h / 2, z: d / 2 },
        u: { x: 1, y: 0, z: 0 },
        v: { x: 0, y: 1, z: 0 },
        size: [w, h],
      };
    case "back":
      return {
        center: { x: 0, y: h / 2, z: -d / 2 },
        u: { x: -1, y: 0, z: 0 },
        v: { x: 0, y: 1, z: 0 },
        size: [w, h],
      };
    case "left":
      return {
        center: { x: -w / 2, y: h / 2, z: 0 },
        u: { x: 0, y: 0, z: 1 },
        v: { x: 0, y: 1, z: 0 },
        size: [d, h],
      };
    case "right":
      return {
        center: { x: w / 2, y: h / 2, z: 0 },
        u: { x: 0, y: 0, z: -1 },
        v: { x: 0, y: 1, z: 0 },
        size: [d, h],
      };
    case "top":
      return {
        center: { x: 0, y: h, z: 0 },
        u: { x: 1, y: 0, z: 0 },
        v: { x: 0, y: 0, z: -1 },
        size: [w, d],
      };
  }
}

function getCanonicalEdgeInfo(frame: CanonicalFrame, edge: HingeEdge) {
  const [sx, sz] = frame.size;
  switch (edge) {
    case "top":
      return {
        center: add3(frame.center, mul3(frame.v, sz / 2)),
        tangent: frame.u,
      };
    case "bottom":
      return {
        center: add3(frame.center, mul3(frame.v, -sz / 2)),
        tangent: frame.u,
      };
    case "left":
      return {
        center: add3(frame.center, mul3(frame.u, -sx / 2)),
        tangent: frame.v,
      };
    case "right":
      return {
        center: add3(frame.center, mul3(frame.u, sx / 2)),
        tangent: frame.v,
      };
  }
}

function findTurnFromBasis(
  childU: CanonicalVec3,
  childV: CanonicalVec3,
  parentU: CanonicalVec3,
  parentV: CanonicalVec3
): QuarterTurn {
  const candidates: Array<{ turn: QuarterTurn; u: CanonicalVec3; v: CanonicalVec3 }> = [
    { turn: 0, u: parentU, v: parentV },
    { turn: 1, u: mul3(parentV, -1), v: parentU },
    { turn: 2, u: mul3(parentU, -1), v: mul3(parentV, -1) },
    { turn: 3, u: parentV, v: mul3(parentU, -1) },
  ];

  const match = candidates.find((candidate) => approx3(childU, candidate.u) && approx3(childV, candidate.v));
  return match ? match.turn : 0;
}

function createRelationTurns(): RelationTurns {
  return createFaceRecord((parent) => {
    const parentFrame = getCanonicalFrame(parent);
    const parentNormal = cross3(parentFrame.u, parentFrame.v);

    return {
      top: (() => {
        const child = ADJACENCY[parent].top;
        const childFrame = getCanonicalFrame(child);
        const childNormal = cross3(childFrame.u, childFrame.v);
        const parentEdge = getCanonicalEdgeInfo(parentFrame, "top");
        const unfoldAngle = [Math.PI / 2, -Math.PI / 2].find((angle) =>
          approx3(rotateAroundAxis(childNormal, parentEdge.tangent, angle), parentNormal)
        );
        const angle = unfoldAngle ?? 0;
        return findTurnFromBasis(
          rotateAroundAxis(childFrame.u, parentEdge.tangent, angle),
          rotateAroundAxis(childFrame.v, parentEdge.tangent, angle),
          parentFrame.u,
          parentFrame.v
        );
      })(),
      bottom: (() => {
        const child = ADJACENCY[parent].bottom;
        const childFrame = getCanonicalFrame(child);
        const childNormal = cross3(childFrame.u, childFrame.v);
        const parentEdge = getCanonicalEdgeInfo(parentFrame, "bottom");
        const unfoldAngle = [Math.PI / 2, -Math.PI / 2].find((angle) =>
          approx3(rotateAroundAxis(childNormal, parentEdge.tangent, angle), parentNormal)
        );
        const angle = unfoldAngle ?? 0;
        return findTurnFromBasis(
          rotateAroundAxis(childFrame.u, parentEdge.tangent, angle),
          rotateAroundAxis(childFrame.v, parentEdge.tangent, angle),
          parentFrame.u,
          parentFrame.v
        );
      })(),
      left: (() => {
        const child = ADJACENCY[parent].left;
        const childFrame = getCanonicalFrame(child);
        const childNormal = cross3(childFrame.u, childFrame.v);
        const parentEdge = getCanonicalEdgeInfo(parentFrame, "left");
        const unfoldAngle = [Math.PI / 2, -Math.PI / 2].find((angle) =>
          approx3(rotateAroundAxis(childNormal, parentEdge.tangent, angle), parentNormal)
        );
        const angle = unfoldAngle ?? 0;
        return findTurnFromBasis(
          rotateAroundAxis(childFrame.u, parentEdge.tangent, angle),
          rotateAroundAxis(childFrame.v, parentEdge.tangent, angle),
          parentFrame.u,
          parentFrame.v
        );
      })(),
      right: (() => {
        const child = ADJACENCY[parent].right;
        const childFrame = getCanonicalFrame(child);
        const childNormal = cross3(childFrame.u, childFrame.v);
        const parentEdge = getCanonicalEdgeInfo(parentFrame, "right");
        const unfoldAngle = [Math.PI / 2, -Math.PI / 2].find((angle) =>
          approx3(rotateAroundAxis(childNormal, parentEdge.tangent, angle), parentNormal)
        );
        const angle = unfoldAngle ?? 0;
        return findTurnFromBasis(
          rotateAroundAxis(childFrame.u, parentEdge.tangent, angle),
          rotateAroundAxis(childFrame.v, parentEdge.tangent, angle),
          parentFrame.u,
          parentFrame.v
        );
      })(),
    };
  });
}

const RELATION_TURNS = createRelationTurns();

function buildChildrenMap(tree: NetTree): OrderedChildren {
  const children = createFaceRecord(() => [] as FaceName[]);

  for (const face of ALL_FACES) {
    if (face === tree.root) {
      continue;
    }

    const edge = tree.edgeToParent[face];
    if (!edge) {
      continue;
    }

    const parent = ADJACENCY[face][edge];
    children[parent].push(face);
  }

  return children;
}

function validateTree(tree: NetTree): boolean {
  if (tree.root !== ROOT_FACE) {
    return false;
  }

  for (const face of ALL_FACES) {
    if (face === tree.root) {
      continue;
    }
    if (!tree.edgeToParent[face]) {
      return false;
    }
  }

  const children = buildChildrenMap(tree);
  const visited = new Set<FaceName>();
  const stack: FaceName[] = [tree.root];

  while (stack.length > 0) {
    const face = stack.pop();
    if (!face) {
      continue;
    }
    if (visited.has(face)) {
      return false;
    }
    visited.add(face);
    for (const child of children[face]) {
      stack.push(child);
    }
  }

  return visited.size === ALL_FACES.length;
}

function getWorldEdgeCenter(pose: FacePose2D, size: [number, number], edge: HingeEdge): FaceLayout {
  const offset = rotatePointByTurn(getLocalEdgeCenter(size, edge), pose.turn);
  return {
    x: pose.x + offset.x,
    z: pose.z + offset.z,
  };
}

function buildFlatPosesFromTree(tree: NetTree, sizes: FaceSizes, rootPose: FacePose2D): PoseState | null {
  if (!validateTree(tree)) {
    return null;
  }

  const children = buildChildrenMap(tree);
  const poses: Partial<PoseState> = {
    [tree.root]: rootPose,
  };
  const stack: FaceName[] = [tree.root];

  while (stack.length > 0) {
    const parent = stack.pop();
    if (!parent) {
      continue;
    }

    const parentPose = poses[parent];
    if (!parentPose) {
      return null;
    }

    for (const child of children[parent]) {
      const parentEdge = getEdgeBetweenFaces(parent, child);
      const childEdge = tree.edgeToParent[child];

      if (!parentEdge || !childEdge) {
        return null;
      }

      const turn = normalizeTurn(parentPose.turn + RELATION_TURNS[parent][parentEdge]);
      const parentEdgeCenter = getWorldEdgeCenter(parentPose, sizes[parent], parentEdge);
      const childEdgeCenter = rotatePointByTurn(getLocalEdgeCenter(sizes[child], childEdge), turn);

      poses[child] = {
        x: parentEdgeCenter.x - childEdgeCenter.x,
        z: parentEdgeCenter.z - childEdgeCenter.z,
        turn,
      };

      stack.push(child);
    }
  }

  for (const face of ALL_FACES) {
    if (!poses[face]) {
      return null;
    }
  }

  return poses as PoseState;
}

function hasRectangleOverlap(
  aPose: FacePose2D,
  aSize: [number, number],
  bPose: FacePose2D,
  bSize: [number, number],
  eps = 1e-3
): boolean {
  const [aw, ah] = getRotatedSize(aSize, aPose.turn);
  const [bw, bh] = getRotatedSize(bSize, bPose.turn);
  const overlapX = Math.abs(aPose.x - bPose.x) < (aw + bw) / 2 - eps;
  const overlapZ = Math.abs(aPose.z - bPose.z) < (ah + bh) / 2 - eps;
  return overlapX && overlapZ;
}

function hasAnyOverlap(poses: PoseState, sizes: FaceSizes): boolean {
  for (let i = 0; i < ALL_FACES.length; i += 1) {
    for (let j = i + 1; j < ALL_FACES.length; j += 1) {
      const a = ALL_FACES[i];
      const b = ALL_FACES[j];
      if (hasRectangleOverlap(poses[a], sizes[a], poses[b], sizes[b])) {
        return true;
      }
    }
  }
  return false;
}

function measureBounds(poses: PoseState, sizes: FaceSizes) {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (const face of ALL_FACES) {
    const pose = poses[face];
    const [sx, sz] = getRotatedSize(sizes[face], pose.turn);
    minX = Math.min(minX, pose.x - sx / 2);
    maxX = Math.max(maxX, pose.x + sx / 2);
    minZ = Math.min(minZ, pose.z - sz / 2);
    maxZ = Math.max(maxZ, pose.z + sz / 2);
  }

  return { minX, maxX, minZ, maxZ };
}

function translatePoses(poses: PoseState, dx: number, dz: number): PoseState {
  return createFaceRecord((face) => ({
    x: poses[face].x + dx,
    z: poses[face].z + dz,
    turn: poses[face].turn,
  }));
}

function createCenteredRootPose(poses: PoseState, sizes: FaceSizes): FacePose2D {
  const bounds = measureBounds(poses, sizes);
  return {
    x: -((bounds.minX + bounds.maxX) / 2),
    z: -((bounds.minZ + bounds.maxZ) / 2),
    turn: 0,
  };
}

function createRandomTree(): NetTree {
  const edgeToParent: Partial<Record<FaceName, HingeEdge>> = {};
  const visited = new Set<FaceName>([ROOT_FACE]);

  while (visited.size < ALL_FACES.length) {
    const candidates: Array<{ parent: FaceName; child: FaceName; childEdge: HingeEdge }> = [];

    for (const parent of visited) {
      for (const parentEdge of HINGE_EDGES) {
        const child = ADJACENCY[parent][parentEdge];
        if (visited.has(child)) {
          continue;
        }

        const childEdge = getEdgeBetweenFaces(child, parent);
        if (!childEdge) {
          continue;
        }

        candidates.push({ parent, child, childEdge });
      }
    }

    if (candidates.length === 0) {
      break;
    }

    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    visited.add(pick.child);
    edgeToParent[pick.child] = pick.childEdge;
  }

  return {
    root: ROOT_FACE,
    edgeToParent,
  };
}

function createProblemFromTree(tree: NetTree, sizes: FaceSizes) {
  const posesAtOrigin = buildFlatPosesFromTree(tree, sizes, INITIAL_ROOT_POSE);
  if (!posesAtOrigin) {
    const fallbackAtOrigin = buildFlatPosesFromTree(DEFAULT_TREE, sizes, INITIAL_ROOT_POSE)!;
    const rootPose = createCenteredRootPose(fallbackAtOrigin, sizes);
    return {
      tree: DEFAULT_TREE,
      rootPose,
      poses: translatePoses(fallbackAtOrigin, rootPose.x, rootPose.z),
    };
  }

  const rootPose = createCenteredRootPose(posesAtOrigin, sizes);
  return {
    tree,
    rootPose,
    poses: translatePoses(posesAtOrigin, rootPose.x, rootPose.z),
  };
}

function generateRandomProblem(dimensions: BoxDimensions) {
  const sizes = getFaceSizes(dimensions);

  for (let attempt = 0; attempt < 240; attempt += 1) {
    const tree = createRandomTree();
    const posesAtOrigin = buildFlatPosesFromTree(tree, sizes, INITIAL_ROOT_POSE);
    if (!posesAtOrigin || hasAnyOverlap(posesAtOrigin, sizes)) {
      continue;
    }

    const rootPose = createCenteredRootPose(posesAtOrigin, sizes);
    return {
      tree,
      rootPose,
      poses: translatePoses(posesAtOrigin, rootPose.x, rootPose.z),
    };
  }

  return createProblemFromTree(DEFAULT_TREE, sizes);
}

function collectSubtreeFaces(tree: NetTree, root: FaceName): FaceName[] {
  const children = buildChildrenMap(tree);
  const stack = [root];
  const result: FaceName[] = [];

  while (stack.length > 0) {
    const face = stack.pop();
    if (!face) {
      continue;
    }
    result.push(face);
    for (const child of children[face]) {
      stack.push(child);
    }
  }

  return result;
}

function getPreviewPosesByTranslation(
  poses: PoseState,
  subtree: FaceName[],
  subtreeOffsets: Partial<Record<FaceName, FaceLayout>>,
  rootFace: FaceName,
  targetPos: FaceLayout
): PoseState {
  const next = createFaceRecord((face) => ({ ...poses[face] }));

  for (const face of subtree) {
    const offset = subtreeOffsets[face];
    if (!offset) {
      continue;
    }

    next[face] = {
      x: targetPos.x + offset.x,
      z: targetPos.z + offset.z,
      turn: poses[face].turn,
    };
  }

  next[rootFace] = {
    x: targetPos.x,
    z: targetPos.z,
    turn: poses[rootFace].turn,
  };

  return next;
}

function reattachSubtree(tree: NetTree, face: FaceName, edge: HingeEdge): NetTree {
  return {
    root: tree.root,
    edgeToParent: {
      ...tree.edgeToParent,
      [face]: edge,
    },
  };
}

function findSnapCandidate(
  face: FaceName,
  proposedPos: FaceLayout,
  tree: NetTree,
  sizes: FaceSizes,
  rootPose: FacePose2D,
  subtree: FaceName[]
): SnapCandidate | null {
  const threshold = Math.max(0.3, Math.min(sizes[face][0], sizes[face][1]) * 0.45);
  const subtreeSet = new Set(subtree);
  let best: SnapCandidate | null = null;

  for (const edge of HINGE_EDGES) {
    const neighbor = ADJACENCY[face][edge];
    if (subtreeSet.has(neighbor)) {
      continue;
    }

    const candidateTree = reattachSubtree(tree, face, edge);
    if (!validateTree(candidateTree)) {
      continue;
    }

    const candidatePoses = buildFlatPosesFromTree(candidateTree, sizes, rootPose);
    if (!candidatePoses || hasAnyOverlap(candidatePoses, sizes)) {
      continue;
    }

    const candidateRoot = candidatePoses[face];
    const distance = Math.hypot(candidateRoot.x - proposedPos.x, candidateRoot.z - proposedPos.z);
    if (distance > threshold) {
      continue;
    }

    if (!best || distance < best.distance) {
      best = {
        tree: candidateTree,
        poses: candidatePoses,
        distance,
      };
    }
  }

  return best;
}

function getConnectionPlacement(
  parent: FaceName,
  child: FaceName,
  tree: NetTree,
  sizes: FaceSizes
): RelationPlacement | null {
  const parentEdge = getEdgeBetweenFaces(parent, child);
  const childEdge = tree.edgeToParent[child];
  if (!parentEdge || !childEdge) {
    return null;
  }

  const turn = RELATION_TURNS[parent][parentEdge];
  const rotatedChildEdgeCenter = rotatePointByTurn(getLocalEdgeCenter(sizes[child], childEdge), turn);
  const childOffset = {
    x: -rotatedChildEdgeCenter.x,
    z: -rotatedChildEdgeCenter.z,
  };

  const axis = parentEdge === "top" || parentEdge === "bottom" ? "x" : "z";
  const closeAngle =
    axis === "x"
      ? childOffset.z >= 0
        ? -Math.PI / 2
        : Math.PI / 2
      : childOffset.x >= 0
      ? Math.PI / 2
      : -Math.PI / 2;

  return {
    axis,
    childOffset,
    closeAngle,
    parentEdge,
    turn,
  };
}

function FaceSurface({
  face,
  size,
  showLabels,
  showEdgeLengths,
  highlight,
  onClick,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: {
  face: FaceName;
  size: [number, number];
  showLabels: boolean;
  showEdgeLengths: boolean;
  highlight: boolean;
  onClick?: (event: ThreeEvent<MouseEvent>) => void;
  onPointerDown?: (event: ThreeEvent<PointerEvent>) => void;
  onPointerMove?: (event: ThreeEvent<PointerEvent>) => void;
  onPointerUp?: (event: ThreeEvent<PointerEvent>) => void;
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
    <>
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
          opacity={highlight ? 0.95 : 0.9}
          emissive={highlight ? "#fef08a" : "#000000"}
          emissiveIntensity={highlight ? 0.1 : 0}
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
    </>
  );
}

function FlatFaceTile({
  face,
  pose,
  size,
  showLabels,
  showEdgeLengths,
  highlight,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: {
  face: FaceName;
  pose: FacePose2D;
  size: [number, number];
  showLabels: boolean;
  showEdgeLengths: boolean;
  highlight: boolean;
  onPointerDown?: (event: ThreeEvent<PointerEvent>) => void;
  onPointerMove?: (event: ThreeEvent<PointerEvent>) => void;
  onPointerUp?: (event: ThreeEvent<PointerEvent>) => void;
}) {
  return (
    <group position={[pose.x, 0, pose.z]} rotation={[0, quarterTurnToRadians(pose.turn), 0]}>
      <FaceSurface
        face={face}
        size={size}
        showLabels={showLabels}
        showEdgeLengths={showEdgeLengths}
        highlight={highlight}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      />
    </group>
  );
}

function FoldFaceNode({
  face,
  tree,
  childMap,
  sizes,
  showLabels,
  showEdgeLengths,
  highlight,
  onFaceClick,
  setHingeRef,
}: {
  face: FaceName;
  tree: NetTree;
  childMap: OrderedChildren;
  sizes: FaceSizes;
  showLabels: boolean;
  showEdgeLengths: boolean;
  highlight: boolean;
  onFaceClick: (face: FaceName, event: ThreeEvent<MouseEvent>) => void;
  setHingeRef: (face: FaceName, node: THREE.Group | null) => void;
}) {
  return (
    <group>
      <FaceSurface
        face={face}
        size={sizes[face]}
        showLabels={showLabels}
        showEdgeLengths={showEdgeLengths}
        highlight={highlight}
        onClick={(event) => onFaceClick(face, event)}
      />

      {childMap[face].map((child) => {
        const placement = getConnectionPlacement(face, child, tree, sizes);
        if (!placement) {
          return null;
        }

        const pivot = getLocalEdgeCenter(sizes[face], placement.parentEdge);

        return (
          <group key={child} position={[pivot.x, 0, pivot.z]}>
            <group
              ref={(node) => {
                setHingeRef(child, node);
              }}
            >
              <group
                position={[placement.childOffset.x, 0, placement.childOffset.z]}
                rotation={[0, quarterTurnToRadians(placement.turn), 0]}
              >
                <FoldFaceNode
                  face={child}
                  tree={tree}
                  childMap={childMap}
                  sizes={sizes}
                  showLabels={showLabels}
                  showEdgeLengths={showEdgeLengths}
                  highlight={false}
                  onFaceClick={onFaceClick}
                  setHingeRef={setHingeRef}
                />
              </group>
            </group>
          </group>
        );
      })}
    </group>
  );
}

function Scene({
  dimensions,
  showLabels,
  showEdgeLengths,
  foldSpeed,
  actionRequest,
  onProgressChange,
  isEditMode,
}: BoxSceneProps & {
  isEditMode: boolean;
}) {
  const faceSizes = useMemo(() => getFaceSizes(dimensions), [dimensions]);
  const initialProblem = useMemo(() => generateRandomProblem(dimensions), [dimensions]);
  const rootPose = initialProblem.rootPose;
  const [tree, setTree] = useState<NetTree>(initialProblem.tree);
  const [dragState, setDragState] = useState<DragState | null>(null);

  const dragStateRef = useRef<DragState | null>(null);
  const foldStatesRef = useRef(createInitialFoldStates());
  const hingeRefs = useRef<Record<FaceName, THREE.Group | null>>(createFaceRecord(() => null));
  const lastProgressReportRef = useRef({ progress: 0, isAnimating: false });
  const handledActionIdRef = useRef(0);

  const foldAnimMs = foldSpeed === "slow" ? FOLD_ANIM_MS * 2 : FOLD_ANIM_MS;

  const flatPoses = useMemo(
    () => buildFlatPosesFromTree(tree, faceSizes, rootPose) ?? initialProblem.poses,
    [tree, faceSizes, rootPose, initialProblem.poses]
  );

  const childMap = useMemo(() => buildChildrenMap(tree), [tree]);

  const updateDragState = useCallback((next: DragState | null) => {
    dragStateRef.current = next;
    setDragState(next);
  }, []);

  useEffect(() => {
    onProgressChange?.(0, false);
    lastProgressReportRef.current = { progress: 0, isAnimating: false };
  }, [onProgressChange]);

  useEffect(() => {
    dragStateRef.current = null;
    const dragResetId = window.setTimeout(() => {
      setDragState(null);
    }, 0);

    const foldStates = foldStatesRef.current;
    for (const face of ALL_FACES) {
      foldStates[face].progress = 0;
      foldStates[face].from = 0;
      foldStates[face].to = 0;
      foldStates[face].active = false;
    }

    for (const face of ALL_FACES) {
      const hinge = hingeRefs.current[face];
      if (hinge) {
        hinge.rotation.set(0, 0, 0);
      }
    }

    onProgressChange?.(0, false);
    lastProgressReportRef.current = { progress: 0, isAnimating: false };

    return () => {
      window.clearTimeout(dragResetId);
    };
  }, [isEditMode, tree, onProgressChange, updateDragState]);

  useEffect(() => {
    if (!actionRequest || isEditMode || handledActionIdRef.current === actionRequest.id) {
      return;
    }

    handledActionIdRef.current = actionRequest.id;

    const target = actionRequest.type === "open_all" ? 0 : 1;
    const now = performance.now();
    const foldStates = foldStatesRef.current;

    for (const face of ALL_FACES) {
      if (face === tree.root) {
        continue;
      }

      const state = foldStates[face];
      state.from = state.progress;
      state.to = target;
      state.startTime = now;
      state.active = Math.abs(state.from - state.to) > 1e-5;

      if (!state.active) {
        state.progress = target;
      }
    }
  }, [actionRequest, isEditMode, tree.root]);

  const handlePointerDown = useCallback(
    (face: FaceName, event: ThreeEvent<PointerEvent>) => {
      if (!isEditMode || face === tree.root) {
        return;
      }

      event.stopPropagation();
      const target = event.target as
        | {
            setPointerCapture?: (pointerId: number) => void;
          }
        | null;
      target?.setPointerCapture?.(event.pointerId);

      const subtree = collectSubtreeFaces(tree, face);
      const anchor = flatPoses[face];
      const subtreeOffsets: Partial<Record<FaceName, FaceLayout>> = {};

      for (const subtreeFace of subtree) {
        subtreeOffsets[subtreeFace] = {
          x: flatPoses[subtreeFace].x - anchor.x,
          z: flatPoses[subtreeFace].z - anchor.z,
        };
      }

      updateDragState({
        face,
        pointerId: event.pointerId,
        offsetX: anchor.x - event.point.x,
        offsetZ: anchor.z - event.point.z,
        subtree,
        subtreeOffsets,
        previewPoses: flatPoses,
        snapTree: null,
      });
    },
    [flatPoses, isEditMode, tree, updateDragState]
  );

  const handlePointerMove = useCallback(
    (face: FaceName, event: ThreeEvent<PointerEvent>) => {
      if (!isEditMode) {
        return;
      }

      const drag = dragStateRef.current;
      if (!drag || drag.face !== face || drag.pointerId !== event.pointerId) {
        return;
      }

      event.stopPropagation();

      const proposedRootPos = {
        x: event.point.x + drag.offsetX,
        z: event.point.z + drag.offsetZ,
      };

      const translated = getPreviewPosesByTranslation(
        flatPoses,
        drag.subtree,
        drag.subtreeOffsets,
        face,
        proposedRootPos
      );

      const snap = findSnapCandidate(face, proposedRootPos, tree, faceSizes, rootPose, drag.subtree);

      updateDragState({
        ...drag,
        previewPoses: snap ? snap.poses : translated,
        snapTree: snap ? snap.tree : null,
      });
    },
    [faceSizes, flatPoses, isEditMode, rootPose, tree, updateDragState]
  );

  const handlePointerUp = useCallback(
    (face: FaceName, event: ThreeEvent<PointerEvent>) => {
      if (!isEditMode) {
        return;
      }

      const drag = dragStateRef.current;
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

      if (drag.snapTree) {
        setTree(drag.snapTree);
      }

      updateDragState(null);
    },
    [isEditMode, updateDragState]
  );

  const handleFaceClick = useCallback(
    (face: FaceName, event: ThreeEvent<MouseEvent>) => {
      if (isEditMode || face === tree.root) {
        return;
      }

      event.stopPropagation();

      const state = foldStatesRef.current[face];
      const isOpen = state.active ? state.to > 0.5 : state.progress > 0.5;
      state.from = state.progress;
      state.to = isOpen ? 0 : 1;
      state.startTime = performance.now();
      state.active = true;
    },
    [isEditMode, tree.root]
  );

  const setHingeRef = useCallback((face: FaceName, node: THREE.Group | null) => {
    hingeRefs.current[face] = node;
  }, []);

  useFrame(() => {
    if (isEditMode) {
      return;
    }

    const now = performance.now();
    const foldStates = foldStatesRef.current;
    let anyAnimating = false;
    let sum = 0;
    let count = 0;

    for (const face of ALL_FACES) {
      if (face === tree.root) {
        continue;
      }

      const state = foldStates[face];
      if (state.active) {
        const elapsed = now - state.startTime;
        const t = Math.min(elapsed / foldAnimMs, 1);
        state.progress = state.from + (state.to - state.from) * easeInOut(t);

        if (t >= 1) {
          state.progress = state.to;
          state.active = false;
        } else {
          anyAnimating = true;
        }
      }

      const edge = tree.edgeToParent[face];
      const parent = edge ? ADJACENCY[face][edge] : null;
      const placement = parent ? getConnectionPlacement(parent, face, tree, faceSizes) : null;
      const hinge = hingeRefs.current[face];
      if (placement && hinge) {
        const angle = placement.closeAngle * state.progress;
        hinge.rotation.set(placement.axis === "x" ? angle : 0, 0, placement.axis === "z" ? angle : 0);
      }

      sum += state.progress;
      count += 1;
    }

    const avg = count > 0 ? sum / count : 0;
    const prev = lastProgressReportRef.current;
    if (Math.abs(prev.progress - avg) > 1e-4 || prev.isAnimating !== anyAnimating) {
      lastProgressReportRef.current = { progress: avg, isAnimating: anyAnimating };
      onProgressChange?.(avg, anyAnimating);
    }
  }, -1);

  const displayPoses = dragState?.previewPoses ?? flatPoses;

  return (
    <>
      <ambientLight intensity={0.85} />
      <directionalLight position={[6, 9, 5]} intensity={0.6} />
      <directionalLight position={[-5, 4, -6]} intensity={0.35} />

      <gridHelper args={[24, 24, "#94a3b8", "#cbd5e1"]} position={[0, -0.02, 0]} />

      {isEditMode ? (
        ALL_FACES.map((face) => (
          <FlatFaceTile
            key={face}
            face={face}
            pose={displayPoses[face]}
            size={faceSizes[face]}
            showLabels={showLabels}
            showEdgeLengths={showEdgeLengths}
            highlight={face !== tree.root}
            onPointerDown={face === tree.root ? undefined : (event) => handlePointerDown(face, event)}
            onPointerMove={face === tree.root ? undefined : (event) => handlePointerMove(face, event)}
            onPointerUp={face === tree.root ? undefined : (event) => handlePointerUp(face, event)}
          />
        ))
      ) : (
        <group position={[rootPose.x, 0, rootPose.z]} rotation={[0, quarterTurnToRadians(rootPose.turn), 0]}>
          <FoldFaceNode
            face={tree.root}
            tree={tree}
            childMap={childMap}
            sizes={faceSizes}
            showLabels={showLabels}
            showEdgeLengths={showEdgeLengths}
            highlight={false}
            onFaceClick={handleFaceClick}
            setHingeRef={setHingeRef}
          />
        </group>
      )}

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
  const [editModeState, setEditModeState] = useState({
    enabled: false,
    baselineActionId: 0,
  });
  const currentActionId = props.actionRequest?.id ?? 0;
  const isEditMode = editModeState.enabled && currentActionId <= editModeState.baselineActionId;
  const sceneKey = `${problemVersion}-${props.dimensions.width}-${props.dimensions.height}-${props.dimensions.depth}`;

  const handleNextProblem = useCallback(() => {
    setProblemVersion((prev) => prev + 1);
    setEditModeState({ enabled: false, baselineActionId: currentActionId });
  }, [currentActionId]);

  const handleToggleEdit = useCallback(() => {
    setEditModeState({
      enabled: !isEditMode,
      baselineActionId: currentActionId,
    });
  }, [currentActionId, isEditMode]);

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
