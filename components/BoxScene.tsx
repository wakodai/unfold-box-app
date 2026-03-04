"use client";

import { useMemo, useRef, useEffect } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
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

const FACE_LABELS: Record<FaceName, string> = {
  front: "まえ",
  back: "うしろ",
  top: "うえ",
  bottom: "した",
  left: "ひだり",
  right: "みぎ",
};

function BoxFace({
  name,
  planeSize,
  position = [0, 0, 0],
  showLabels,
}: {
  name: FaceName;
  planeSize: [number, number];
  position?: [number, number, number];
  showLabels: boolean;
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
    <group position={position}>
      <mesh geometry={planeGeo}>
        <meshStandardMaterial
          color={color}
          side={THREE.DoubleSide}
          transparent
          opacity={0.88}
        />
      </mesh>
      <lineSegments geometry={edgesGeo}>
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
  progressRef: React.MutableRefObject<number>;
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
  progressRef: React.MutableRefObject<number>;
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

// ── Scene: 面ごとの独立補間ではなく、ヒンジ角だけを更新する ───────────────
function Scene({
  dimensions,
  targetProgress,
  manualProgress,
  showLabels,
  showEdgeLengths,
  onProgressChange,
}: BoxSceneProps) {
  const { width: w, height: h, depth: d } = dimensions;

  const frontHingeRef = useRef<THREE.Group>(null);
  const backHingeRef = useRef<THREE.Group>(null);
  const leftHingeRef = useRef<THREE.Group>(null);
  const rightHingeRef = useRef<THREE.Group>(null);
  const topHingeRef = useRef<THREE.Group>(null);

  const progressRef = useRef(targetProgress);
  const animState = useRef({
    from: targetProgress,
    to: targetProgress,
    startTime: 0,
    active: false,
  });

  useEffect(() => {
    if (manualProgress == null) {
      if (Math.abs(progressRef.current - targetProgress) < 1e-6) return;
      animState.current = {
        from: progressRef.current,
        to: targetProgress,
        startTime: performance.now(),
        active: true,
      };
      onProgressChange(progressRef.current, true);
    }
  }, [onProgressChange, targetProgress, manualProgress]);

  useEffect(() => {
    if (manualProgress != null) {
      progressRef.current = manualProgress;
      animState.current.active = false;
    }
  }, [manualProgress]);

  useFrame(() => {
    if (animState.current.active) {
      const elapsed = performance.now() - animState.current.startTime;
      const t = Math.min(elapsed / ANIM_DURATION, 1);
      const p =
        animState.current.from +
        (animState.current.to - animState.current.from) * easeInOut(t);
      progressRef.current = p;

      if (t >= 1) {
        progressRef.current = animState.current.to;
        animState.current.active = false;
        onProgressChange(animState.current.to, false);
      }
    }

    // p=0: 立体, p=1: 展開図（bottom固定）
    const p = progressRef.current;
    const quarterTurn = (Math.PI / 2) * p;

    if (frontHingeRef.current) frontHingeRef.current.rotation.x = quarterTurn;
    if (backHingeRef.current) backHingeRef.current.rotation.x = -quarterTurn;
    if (leftHingeRef.current) leftHingeRef.current.rotation.z = quarterTurn;
    if (rightHingeRef.current) rightHingeRef.current.rotation.z = -quarterTurn;
    if (topHingeRef.current) topHingeRef.current.rotation.x = (-Math.PI / 2) * (1 - p);
  });

  return (
    <>
      <ambientLight intensity={0.75} />
      <directionalLight position={[5, 8, 6]} intensity={0.7} />
      <directionalLight position={[-4, -2, -4]} intensity={0.25} />

      {/* bottomを基準面として固定 */}
      <group position={[0, -h / 2, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <BoxFace name="bottom" planeSize={[w, d]} showLabels={showLabels} />
      </group>

      <group ref={frontHingeRef} position={[0, -h / 2, d / 2]}>
        <BoxFace name="front" planeSize={[w, h]} position={[0, h / 2, 0]} showLabels={showLabels} />
      </group>

      <group ref={backHingeRef} position={[0, -h / 2, -d / 2]}>
        <group rotation={[0, Math.PI, 0]}>
          <BoxFace name="back" planeSize={[w, h]} position={[0, h / 2, 0]} showLabels={showLabels} />
          {/* topはback外周辺のヒンジで回転 */}
          <group ref={topHingeRef} position={[0, h, 0]}>
            <BoxFace name="top" planeSize={[w, d]} position={[0, d / 2, 0]} showLabels={showLabels} />
          </group>
        </group>
      </group>

      <group ref={leftHingeRef} position={[-w / 2, -h / 2, 0]}>
        <group rotation={[0, -Math.PI / 2, 0]}>
          <BoxFace name="left" planeSize={[d, h]} position={[0, h / 2, 0]} showLabels={showLabels} />
        </group>
      </group>

      <group ref={rightHingeRef} position={[w / 2, -h / 2, 0]}>
        <group rotation={[0, Math.PI / 2, 0]}>
          <BoxFace name="right" planeSize={[d, h]} position={[0, h / 2, 0]} showLabels={showLabels} />
        </group>
      </group>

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
