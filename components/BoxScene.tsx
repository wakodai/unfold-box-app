"use client";

import {
  useMemo,
  useRef,
  useEffect,
  useCallback,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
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
  /** 目標値（0=立体, 1=展開図）。変化するとアニメーション開始 */
  targetProgress: number;
  /** 手動操作中の値（nullならアニメーションモード） */
  manualProgress: number | null;
  showLabels: boolean;
  showEdgeLengths: boolean;
  /** アニメーション完了時 or 手動操作時に呼ばれる */
  onProgressChange: (progress: number, isAnimating: boolean) => void;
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
type InteractiveFaceName = Exclude<FaceName, "bottom">;
type HingeEdge = "top" | "bottom" | "left" | "right";

const FACE_LABELS: Record<FaceName, string> = {
  front: "まえ",
  back: "うしろ",
  top: "うえ",
  bottom: "した",
  left: "ひだり",
  right: "みぎ",
};

const ALL_FACES = ["bottom", "front", "back", "left", "right", "top"] as const;
const INTERACTIVE_FACES = ["front", "back", "left", "right", "top"] as const;
const HINGE_EDGES = ["top", "bottom", "left", "right"] as const;

const FACE_INDEX: Record<FaceName, number> = {
  bottom: 0,
  front: 1,
  back: 2,
  left: 3,
  right: 4,
  top: 5,
};

// 立方体を閉じた状態での面隣接（faceのedgeがどの面につながるか）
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

const DEFAULT_FACE_EDGES: Record<InteractiveFaceName, HingeEdge> = {
  front: "bottom",
  back: "bottom",
  left: "bottom",
  right: "bottom",
  top: "top",
};

type EdgeMap = Record<InteractiveFaceName, HingeEdge>;

type FacePose = {
  planeSize: [number, number];
  position: [number, number, number];
  rotation: [number, number, number];
};

type FaceMotion = {
  progress: number;
  from: number;
  to: number;
  startTime: number;
  active: boolean;
};

type LinkBasis = {
  parent: FaceName;
  foldMatrix: THREE.Matrix4;
  pivot: THREE.Vector3;
  axis: THREE.Vector3;
  openAngle: number;
};

const disableRaycast: THREE.Object3D["raycast"] = () => {};

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function getAverageProgress(faceStates: Record<InteractiveFaceName, FaceMotion>): number {
  let sum = 0;
  for (const face of INTERACTIVE_FACES) {
    sum += faceStates[face].progress;
  }
  return sum / INTERACTIVE_FACES.length;
}

function createInitialFaceStates(initialProgress: number): Record<InteractiveFaceName, FaceMotion> {
  const p = clamp01(initialProgress);
  return {
    front: { progress: p, from: p, to: p, startTime: 0, active: false },
    back: { progress: p, from: p, to: p, startTime: 0, active: false },
    left: { progress: p, from: p, to: p, startTime: 0, active: false },
    right: { progress: p, from: p, to: p, startTime: 0, active: false },
    top: { progress: p, from: p, to: p, startTime: 0, active: false },
  };
}

function buildChildrenMap(edgeMap: EdgeMap): Record<FaceName, FaceName[]> {
  const children: Record<FaceName, FaceName[]> = {
    bottom: [],
    front: [],
    back: [],
    left: [],
    right: [],
    top: [],
  };

  for (const face of INTERACTIVE_FACES) {
    const parent = ADJACENCY[face][edgeMap[face]];
    children[parent].push(face);
  }

  for (const face of ALL_FACES) {
    children[face].sort((a, b) => FACE_INDEX[a] - FACE_INDEX[b]);
  }

  return children;
}

function hasCycle(edgeMap: EdgeMap): boolean {
  for (const start of INTERACTIVE_FACES) {
    const seen = new Set<FaceName>();
    let current: FaceName = start;

    while (current !== "bottom") {
      if (seen.has(current)) {
        return true;
      }
      seen.add(current);
      current = ADJACENCY[current][edgeMap[current]];
    }
  }

  return false;
}

function getOppositeEdgeFromUv(uv: THREE.Vector2): HingeEdge {
  const x = uv.x - 0.5;
  const y = uv.y - 0.5;

  if (Math.abs(x) > Math.abs(y)) {
    return x >= 0 ? "left" : "right";
  }
  return y >= 0 ? "bottom" : "top";
}

function getEdgeLocalInfo(size: [number, number], edge: HingeEdge) {
  const [sx, sy] = size;

  switch (edge) {
    case "top":
      return {
        center: new THREE.Vector3(0, sy / 2, 0),
        axis: new THREE.Vector3(1, 0, 0),
      };
    case "bottom":
      return {
        center: new THREE.Vector3(0, -sy / 2, 0),
        axis: new THREE.Vector3(1, 0, 0),
      };
    case "left":
      return {
        center: new THREE.Vector3(-sx / 2, 0, 0),
        axis: new THREE.Vector3(0, 1, 0),
      };
    case "right":
      return {
        center: new THREE.Vector3(sx / 2, 0, 0),
        axis: new THREE.Vector3(0, 1, 0),
      };
  }
}

function createPoseMatrix(position: [number, number, number], rotation: [number, number, number]) {
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation));
  matrix.compose(new THREE.Vector3(...position), quaternion, new THREE.Vector3(1, 1, 1));
  return matrix;
}

function computeOpenAngle(foldMatrix: THREE.Matrix4, axisInParent: THREE.Vector3) {
  const foldedNormal = new THREE.Vector3(0, 0, 1).transformDirection(foldMatrix).normalize();
  const plus = foldedNormal.clone().applyAxisAngle(axisInParent, Math.PI / 2);
  const minus = foldedNormal.clone().applyAxisAngle(axisInParent, -Math.PI / 2);

  // 親面ローカルの法線(+Z)に近づく向きを「開く向き」とする
  return plus.z >= minus.z ? Math.PI / 2 : -Math.PI / 2;
}

function BoxFace({
  name,
  planeSize,
  showLabels,
  onClick,
}: {
  name: FaceName;
  planeSize: [number, number];
  showLabels: boolean;
  onClick?: (event: ThreeEvent<MouseEvent>) => void;
}) {
  const [sx, sy] = planeSize;

  const planeGeo = useMemo(() => new THREE.PlaneGeometry(sx, sy), [sx, sy]);
  const edgesGeo = useMemo(() => new THREE.EdgesGeometry(planeGeo), [planeGeo]);

  useEffect(() => {
    return () => {
      planeGeo.dispose();
      edgesGeo.dispose();
    };
  }, [planeGeo, edgesGeo]);

  const color = FACE_COLORS[name];
  const label = FACE_LABELS[name];
  const fontSize = Math.min(sx, sy) * 0.2;

  return (
    <group>
      <mesh geometry={planeGeo} onClick={onClick}>
        <meshStandardMaterial
          color={color}
          side={THREE.DoubleSide}
          transparent
          opacity={0.88}
        />
      </mesh>
      <lineSegments geometry={edgesGeo} raycast={disableRaycast}>
        <lineBasicMaterial color="#222" linewidth={2} />
      </lineSegments>
      {showLabels && (
        <Text
          position={[0, 0, 0.02]}
          fontSize={fontSize}
          color="#1a1a2e"
          anchorX="center"
          anchorY="middle"
          outlineWidth={fontSize * 0.05}
          outlineColor="white"
          raycast={disableRaycast}
        >
          {label}
        </Text>
      )}
    </group>
  );
}

// ── 立体状態の辺ラベル（progressが小さい時のみ表示）──────────────────────
function SolidEdgeLabels({
  dims,
  progressRef,
}: {
  dims: BoxDimensions;
  progressRef: MutableRefObject<number>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  useFrame(() => {
    if (groupRef.current) {
      groupRef.current.visible = progressRef.current < 0.3;
    }
  });

  const { width: w, height: h, depth: d } = dims;
  return (
    <group ref={groupRef}>
      <Text
        position={[0, h / 2 + 0.2, d / 2 + 0.05]}
        fontSize={0.22}
        color={FACE_COLORS.front}
        anchorX="center"
        anchorY="middle"
        outlineWidth={0.02}
        outlineColor="white"
      >
        {`よこ: ${w}`}
      </Text>
      <Text
        position={[w / 2 + 0.2, 0, d / 2 + 0.05]}
        fontSize={0.22}
        color={FACE_COLORS.left}
        anchorX="center"
        anchorY="middle"
        outlineWidth={0.02}
        outlineColor="white"
      >
        {`たて: ${h}`}
      </Text>
      <Text
        position={[w / 2 + 0.2, -h / 2 - 0.05, 0]}
        fontSize={0.22}
        color={FACE_COLORS.top}
        anchorX="center"
        anchorY="middle"
        outlineWidth={0.02}
        outlineColor="white"
      >
        {`おく: ${d}`}
      </Text>
    </group>
  );
}

// ── 展開図状態の辺ラベル（progressが大きい時のみ表示）───────────────────
function NetEdgeLabels({
  dims,
  progressRef,
}: {
  dims: BoxDimensions;
  progressRef: MutableRefObject<number>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  useFrame(() => {
    if (groupRef.current) {
      groupRef.current.visible = progressRef.current > 0.7;
    }
  });

  const { width: w, height: h, depth: d } = dims;
  const off = 0.25;
  const fz = 0.2;
  const yPlane = -h / 2 + 0.01;
  const zFront = d / 2 + h / 2;

  return (
    <group ref={groupRef}>
      <Text
        position={[0, yPlane, zFront + h / 2 + off]}
        rotation={[-Math.PI / 2, 0, 0]}
        fontSize={fz}
        color={FACE_COLORS.front}
        anchorX="center"
        anchorY="middle"
        outlineWidth={0.02}
        outlineColor="white"
      >
        {`よこ: ${w}`}
      </Text>
      <Text
        position={[w / 2 + off, yPlane, zFront]}
        rotation={[-Math.PI / 2, 0, 0]}
        fontSize={fz}
        color={FACE_COLORS.left}
        anchorX="center"
        anchorY="middle"
        outlineWidth={0.02}
        outlineColor="white"
      >
        {`たて: ${h}`}
      </Text>
      <Text
        position={[w / 2 + off, yPlane, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        fontSize={fz}
        color={FACE_COLORS.top}
        anchorX="center"
        anchorY="middle"
        outlineWidth={0.02}
        outlineColor="white"
      >
        {`おく: ${d}`}
      </Text>
    </group>
  );
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

const ANIM_DURATION = 1000; // ms

function Scene({
  dimensions,
  targetProgress,
  manualProgress,
  showLabels,
  showEdgeLengths,
  onProgressChange,
}: BoxSceneProps) {
  const { width: w, height: h, depth: d } = dimensions;

  const facePoses = useMemo<Record<FaceName, FacePose>>(
    () => ({
      bottom: {
        planeSize: [w, d],
        position: [0, -h / 2, 0],
        rotation: [Math.PI / 2, 0, 0],
      },
      front: {
        planeSize: [w, h],
        position: [0, 0, d / 2],
        rotation: [0, 0, 0],
      },
      back: {
        planeSize: [w, h],
        position: [0, 0, -d / 2],
        rotation: [0, Math.PI, 0],
      },
      left: {
        planeSize: [d, h],
        position: [-w / 2, 0, 0],
        rotation: [0, -Math.PI / 2, 0],
      },
      right: {
        planeSize: [d, h],
        position: [w / 2, 0, 0],
        rotation: [0, Math.PI / 2, 0],
      },
      top: {
        planeSize: [w, d],
        position: [0, h / 2, 0],
        rotation: [-Math.PI / 2, 0, 0],
      },
    }),
    [w, h, d]
  );

  const closedMatrices = useMemo<Record<FaceName, THREE.Matrix4>>(() => {
    return {
      bottom: createPoseMatrix(facePoses.bottom.position, facePoses.bottom.rotation),
      front: createPoseMatrix(facePoses.front.position, facePoses.front.rotation),
      back: createPoseMatrix(facePoses.back.position, facePoses.back.rotation),
      left: createPoseMatrix(facePoses.left.position, facePoses.left.rotation),
      right: createPoseMatrix(facePoses.right.position, facePoses.right.rotation),
      top: createPoseMatrix(facePoses.top.position, facePoses.top.rotation),
    };
  }, [facePoses]);

  const linkBases = useMemo<Record<InteractiveFaceName, Record<HingeEdge, LinkBasis>>>(() => {
    const bases = {
      front: {} as Record<HingeEdge, LinkBasis>,
      back: {} as Record<HingeEdge, LinkBasis>,
      left: {} as Record<HingeEdge, LinkBasis>,
      right: {} as Record<HingeEdge, LinkBasis>,
      top: {} as Record<HingeEdge, LinkBasis>,
    };

    for (const face of INTERACTIVE_FACES) {
      for (const edge of HINGE_EDGES) {
        const parent = ADJACENCY[face][edge];
        const foldMatrix = new THREE.Matrix4()
          .copy(closedMatrices[parent])
          .invert()
          .multiply(closedMatrices[face]);

        const edgeInfo = getEdgeLocalInfo(facePoses[face].planeSize, edge);
        const pivot = edgeInfo.center.clone().applyMatrix4(foldMatrix);
        const axis = edgeInfo.axis.clone().transformDirection(foldMatrix).normalize();
        const openAngle = computeOpenAngle(foldMatrix, axis);

        bases[face][edge] = {
          parent,
          foldMatrix,
          pivot,
          axis,
          openAngle,
        };
      }
    }

    return bases;
  }, [closedMatrices, facePoses]);

  const [edgeMap, setEdgeMap] = useState<EdgeMap>({ ...DEFAULT_FACE_EDGES });
  const edgeMapRef = useRef<EdgeMap>({ ...DEFAULT_FACE_EDGES });

  useEffect(() => {
    edgeMapRef.current = edgeMap;
  }, [edgeMap]);

  const childrenMap = useMemo(() => buildChildrenMap(edgeMap), [edgeMap]);

  const faceGroupRefs = useRef<Record<FaceName, THREE.Group | null>>({
    bottom: null,
    front: null,
    back: null,
    left: null,
    right: null,
    top: null,
  });

  const faceStatesRef = useRef(createInitialFaceStates(targetProgress));
  const progressRef = useRef(clamp01(targetProgress));
  const lastReportedRef = useRef({ progress: clamp01(targetProgress), isAnimating: false });

  const tempMatricesRef = useRef({
    pivot: new THREE.Matrix4(),
    rotate: new THREE.Matrix4(),
    unpivot: new THREE.Matrix4(),
    local: new THREE.Matrix4(),
  });

  const reportProgress = useCallback(
    (progress: number, isAnimating: boolean) => {
      const p = clamp01(progress);
      const prev = lastReportedRef.current;
      if (Math.abs(prev.progress - p) < 1e-4 && prev.isAnimating === isAnimating) {
        return;
      }
      lastReportedRef.current = { progress: p, isAnimating };
      onProgressChange(p, isAnimating);
    },
    [onProgressChange]
  );

  const updateAllFaces = useCallback(
    (nextProgress: number, animate: boolean) => {
      const p = clamp01(nextProgress);
      const now = performance.now();
      const faceStates = faceStatesRef.current;

      let hasAnimatingFace = false;
      for (const face of INTERACTIVE_FACES) {
        const state = faceStates[face];

        if (animate && Math.abs(state.progress - p) > 1e-5) {
          state.from = state.progress;
          state.to = p;
          state.startTime = now;
          state.active = true;
          hasAnimatingFace = true;
          continue;
        }

        state.progress = p;
        state.from = p;
        state.to = p;
        state.active = false;
      }

      progressRef.current = getAverageProgress(faceStates);
      reportProgress(progressRef.current, hasAnimatingFace);
    },
    [reportProgress]
  );

  useEffect(() => {
    if (manualProgress == null) return;
    updateAllFaces(manualProgress, false);
  }, [manualProgress, updateAllFaces]);

  useEffect(() => {
    if (manualProgress != null) return;
    updateAllFaces(targetProgress, true);
  }, [targetProgress, manualProgress, updateAllFaces]);

  const tryUpdateEdge = useCallback((face: InteractiveFaceName, nextEdge: HingeEdge) => {
    setEdgeMap((prev) => {
      if (prev[face] === nextEdge) {
        return prev;
      }

      const next = {
        ...prev,
        [face]: nextEdge,
      };

      if (hasCycle(next)) {
        return prev;
      }

      edgeMapRef.current = next;
      return next;
    });
  }, []);

  const handleFaceClick = useCallback(
    (face: InteractiveFaceName, event: ThreeEvent<MouseEvent>) => {
      event.stopPropagation();

      const state = faceStatesRef.current[face];
      const isOpen = state.active ? state.to > 0.5 : state.progress > 0.5;

      if (!isOpen) {
        if (event.uv) {
          const nextEdge = getOppositeEdgeFromUv(event.uv);
          tryUpdateEdge(face, nextEdge);
        }
        state.from = state.progress;
        state.to = 1;
      } else {
        state.from = state.progress;
        state.to = 0;
      }

      state.startTime = performance.now();
      state.active = true;

      reportProgress(getAverageProgress(faceStatesRef.current), true);
    },
    [reportProgress, tryUpdateEdge]
  );

  useFrame(() => {
    const faceStates = faceStatesRef.current;
    const now = performance.now();

    let anyAnimating = false;
    let sum = 0;

    for (const face of INTERACTIVE_FACES) {
      const state = faceStates[face];

      if (state.active) {
        const elapsed = now - state.startTime;
        const t = Math.min(elapsed / ANIM_DURATION, 1);
        state.progress = state.from + (state.to - state.from) * easeInOut(t);

        if (t >= 1) {
          state.progress = state.to;
          state.active = false;
        } else {
          anyAnimating = true;
        }
      }

      sum += state.progress;
    }

    progressRef.current = sum / INTERACTIVE_FACES.length;
    reportProgress(progressRef.current, anyAnimating);

    const root = faceGroupRefs.current.bottom;
    if (root) {
      root.matrix.copy(closedMatrices.bottom);
      root.matrixWorldNeedsUpdate = true;
    }

    const temp = tempMatricesRef.current;
    const activeEdges = edgeMapRef.current;

    for (const face of INTERACTIVE_FACES) {
      const group = faceGroupRefs.current[face];
      if (!group) continue;

      const edge = activeEdges[face];
      const basis = linkBases[face][edge];
      const angle = basis.openAngle * faceStates[face].progress;

      temp.pivot.makeTranslation(basis.pivot.x, basis.pivot.y, basis.pivot.z);
      temp.rotate.makeRotationAxis(basis.axis, angle);
      temp.unpivot.makeTranslation(-basis.pivot.x, -basis.pivot.y, -basis.pivot.z);

      temp.local
        .copy(temp.pivot)
        .multiply(temp.rotate)
        .multiply(temp.unpivot)
        .multiply(basis.foldMatrix);

      group.matrix.copy(temp.local);
      group.matrixWorldNeedsUpdate = true;
    }
  });

  function renderFaceNode(face: FaceName): ReactNode {
    const onFaceClick =
      face === "bottom"
        ? undefined
        : (event: ThreeEvent<MouseEvent>) => handleFaceClick(face, event);

    return (
      <group
        key={face}
        matrixAutoUpdate={false}
        ref={(node) => {
          faceGroupRefs.current[face] = node;
        }}
      >
        <BoxFace
          name={face}
          planeSize={facePoses[face].planeSize}
          showLabels={showLabels}
          onClick={onFaceClick}
        />
        {childrenMap[face].map((child) => renderFaceNode(child))}
      </group>
    );
  }

  return (
    <>
      <ambientLight intensity={0.75} />
      <directionalLight position={[5, 8, 6]} intensity={0.7} />
      <directionalLight position={[-4, -2, -4]} intensity={0.25} />

      {renderFaceNode("bottom")}

      {showEdgeLengths && (
        <>
          <SolidEdgeLabels dims={dimensions} progressRef={progressRef} />
          <NetEdgeLabels dims={dimensions} progressRef={progressRef} />
        </>
      )}

      <OrbitControls
        enablePan={false}
        minDistance={1.5}
        maxDistance={22}
        enableDamping
        dampingFactor={0.12}
        touches={{
          ONE: THREE.TOUCH.ROTATE,
          TWO: THREE.TOUCH.DOLLY_PAN,
        }}
      />
    </>
  );
}

export default function BoxScene(props: BoxSceneProps) {
  return (
    <Canvas
      camera={{ position: [5, 4, 6], fov: 48 }}
      style={{ width: "100%", height: "100%", background: "transparent" }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
    >
      <Scene {...props} />
    </Canvas>
  );
}
