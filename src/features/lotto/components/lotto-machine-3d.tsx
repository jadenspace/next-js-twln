"use client";

import React, {
  Component,
  type ErrorInfo,
  type ReactNode,
  useRef,
  useMemo,
  Suspense,
  useState,
  useEffect,
} from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import {
  OrbitControls,
  Text,
  Environment,
  Lightformer,
  ContactShadows,
  PerspectiveCamera,
} from "@react-three/drei";
import {
  Physics,
  RigidBody,
  BallCollider,
  CuboidCollider,
  RapierRigidBody,
} from "@react-three/rapier";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { getLottoBallColor } from "@/features/lotto/lib/lotto-colors";

/**
 * 한국형 로또 추첨기 (비너스 모델, Air-mix 방식) 3D 시뮬레이션
 * - 구형 챔버 (해석적 구면 반사로 고비용 trimesh 충돌 제거)
 * - 바닥 에어 블로어 상승 기류
 * - 로컬 프로시저럴 스튜디오 조명 (외부 HDR CDN 무의존)
 * - WebGL 미지원 / 런타임 오류 시 2D 폴백 제공
 */

function getCryptoRandom(): number {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const array = new Uint32Array(1);
    crypto.getRandomValues(array);
    return array[0] / (0xffffffff + 1);
  }
  return Math.random();
}

function createInitialBallPosition(): [number, number, number] {
  // 반지름 1.7 이내 구 내부 좌표 생성 (유리 챔버 반지름 2.5 안쪽 안전 영역)
  for (let attempt = 0; attempt < 20; attempt++) {
    const x = (getCryptoRandom() - 0.5) * 2.8;
    const y = (getCryptoRandom() - 0.5) * 2.0 - 0.4;
    const z = (getCryptoRandom() - 0.5) * 2.8;
    if (x * x + y * y + z * z <= 2.9) {
      return [x, y, z];
    }
  }
  return [0, -0.8, 0];
}

function detectWebGLSupport(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2") ||
      canvas.getContext("webgl") ||
      canvas.getContext("experimental-webgl");
    return Boolean(gl);
  } catch {
    return false;
  }
}

class CanvasErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode; onError?: () => void },
  { hasError: boolean }
> {
  constructor(props: {
    children: ReactNode;
    fallback: ReactNode;
    onError?: () => void;
  }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("LottoMachine3D render error:", error, info);
    this.props.onError?.();
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

// 바닥 에어 블로어 (시각적 표현)
function AirBlower({ isActive }: { isActive: boolean }) {
  const ringRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (ringRef.current && isActive) {
      const scale = 1 + Math.sin(state.clock.getElapsedTime() * 8) * 0.1;
      ringRef.current.scale.set(scale, scale, 1);
    }
  });

  return (
    <group position={[0, -2.25, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.5, 0.7, 24]} />
        <meshStandardMaterial
          color={isActive ? "#444" : "#333"}
          metalness={0.7}
          side={THREE.DoubleSide}
        />
      </mesh>

      {isActive && (
        <mesh
          ref={ringRef}
          position={[0, 0.1, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <ringGeometry args={[0.5, 0.6, 24]} />
          <meshBasicMaterial
            color="#88ccff"
            transparent
            opacity={0.3}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </group>
  );
}

// 개별 로또 볼 컴포넌트
function LottoBall({
  number,
  color,
  initialPosition,
  isSpinning,
  isCaptured,
  captureIndex,
  isTargeted,
  isMobile,
}: {
  number: number;
  color: string;
  initialPosition: [number, number, number];
  isSpinning: boolean;
  isCaptured: boolean;
  captureIndex: number;
  isTargeted: boolean;
  isMobile: boolean;
}) {
  const rigidBody = useRef<RapierRigidBody>(null);
  const startTime = useRef<number>(0);

  const mass = 0.01;
  const restitution = 0.4;
  const friction = 0.15;
  const sphereSegments = isMobile ? 12 : 16;

  useFrame((state) => {
    if (!rigidBody.current || isCaptured) return;

    const pos = rigidBody.current.translation();
    const vel = rigidBody.current.linvel();
    const t = state.clock.getElapsedTime();
    const distFromCenter = Math.sqrt(pos.x ** 2 + pos.z ** 2);

    if (isSpinning) {
      if (startTime.current === 0) {
        startTime.current = t;
      }

      const elapsed = t - startTime.current;
      const windRampUp = Math.min(elapsed / 4.0, 1.0);

      const isInWindZone = pos.y < 0.5 && distFromCenter < 1.0;

      if (isInWindZone) {
        const centerFactor = Math.max(0, 1.0 - distFromCenter / 1.0);
        const heightFactor = Math.max(0, 1.0 - (pos.y + 2.0) / 2.5);

        const baseLift = 60.0 * centerFactor * heightFactor * windRampUp;
        const randomLift = getCryptoRandom() * 32.0 * windRampUp;
        const totalLift = (baseLift + randomLift) * mass;

        rigidBody.current.applyImpulse(
          {
            x: (getCryptoRandom() - 0.5) * 0.5 * mass * windRampUp,
            y: totalLift,
            z: (getCryptoRandom() - 0.5) * 0.5 * mass * windRampUp,
          },
          true,
        );
      } else {
        const outsideFactor = Math.max(0, (distFromCenter - 1.0) / 1.5);
        const heightGravity = Math.max(0, pos.y + 1.0) * 0.5;
        const gravityBoost =
          (outsideFactor + heightGravity) * 3.0 * mass * windRampUp;

        rigidBody.current.applyImpulse({ x: 0, y: -gravityBoost, z: 0 }, true);

        if (distFromCenter > 1.2) {
          rigidBody.current.applyImpulse(
            {
              x: -pos.x * 0.15 * mass,
              y: 0,
              z: -pos.z * 0.15 * mass,
            },
            true,
          );
        }
      }

      const turbulenceStrength = isInWindZone
        ? pos.y < -1.0
          ? 0.15
          : 0.08
        : 0.03;
      rigidBody.current.applyImpulse(
        {
          x:
            Math.sin(t * 8 + number * 0.7) *
            turbulenceStrength *
            mass *
            windRampUp,
          y: getCryptoRandom() * 0.15 * mass * windRampUp,
          z:
            Math.cos(t * 7 + number * 0.5) *
            turbulenceStrength *
            mass *
            windRampUp,
        },
        true,
      );

      if (distFromCenter < 1.5 && pos.y < 0.5) {
        const swirlStrength =
          0.15 * windRampUp * Math.max(0, 1.0 - distFromCenter / 1.5);
        rigidBody.current.applyImpulse(
          {
            x: -pos.z * swirlStrength * mass,
            y: 0,
            z: pos.x * swirlStrength * mass,
          },
          true,
        );
      }

      // 타겟 공: 상단으로 유도
      if (isTargeted) {
        rigidBody.current.applyImpulse(
          {
            x: -pos.x * 0.5 * mass,
            y: 3.0 * mass,
            z: -pos.z * 0.5 * mass,
          },
          true,
        );
      }
    } else {
      rigidBody.current.setLinearDamping(3);
      rigidBody.current.setAngularDamping(3);
      startTime.current = 0;
    }

    // 구형 챔버 해석적 봉쇄 (챔버 반지름 2.5 - 볼 반지름 0.18 = 2.32)
    const maxRadius = 2.32;
    const dist = Math.sqrt(pos.x ** 2 + pos.y ** 2 + pos.z ** 2);
    if (dist > maxRadius) {
      const nx = pos.x / dist;
      const ny = pos.y / dist;
      const nz = pos.z / dist;
      rigidBody.current.setTranslation(
        {
          x: nx * (maxRadius - 0.02),
          y: ny * (maxRadius - 0.02),
          z: nz * (maxRadius - 0.02),
        },
        true,
      );
      const vn = vel.x * nx + vel.y * ny + vel.z * nz;
      if (vn > 0) {
        rigidBody.current.setLinvel(
          {
            x: vel.x - 1.55 * vn * nx,
            y: vel.y - 1.55 * vn * ny,
            z: vel.z - 1.55 * vn * nz,
          },
          true,
        );
      }
    }

    // 속도 제한
    const speed = Math.sqrt(vel.x ** 2 + vel.y ** 2 + vel.z ** 2);
    const maxSpeed = isSpinning ? 26 : 12;
    if (speed > maxSpeed) {
      rigidBody.current.setLinvel(
        {
          x: (vel.x / speed) * maxSpeed,
          y: (vel.y / speed) * maxSpeed,
          z: (vel.z / speed) * maxSpeed,
        },
        true,
      );
    }
  });

  // 추출된 공 - 상단 레일에 배치
  if (isCaptured) {
    const targetX = -1.2 + captureIndex * 0.48;
    const targetY = 3.5;
    const targetZ = 0;

    return (
      <group position={[targetX, targetY, targetZ]}>
        <mesh castShadow={!isMobile}>
          <sphereGeometry args={[0.2, 20, 20]} />
          <meshStandardMaterial
            color={color}
            metalness={0.4}
            roughness={0.2}
            emissive={color}
            emissiveIntensity={0.3}
          />
        </mesh>
        <Text
          position={[0, 0, 0.22]}
          fontSize={0.16}
          color="#000"
          anchorX="center"
          anchorY="middle"
          outlineWidth={0.01}
          outlineColor="#fff"
        >
          {number}
        </Text>
        <mesh position={[0, -0.25, 0]}>
          <boxGeometry args={[0.4, 0.05, 0.4]} />
          <meshStandardMaterial color="#444" metalness={1} roughness={0.1} />
        </mesh>
      </group>
    );
  }

  return (
    <RigidBody
      ref={rigidBody}
      colliders={false}
      position={initialPosition}
      restitution={restitution}
      friction={friction}
      mass={mass}
      canSleep={false}
      linearDamping={isSpinning ? 0.15 : 2}
      angularDamping={isSpinning ? 0.3 : 2}
      userData={{ ballNumber: number }}
    >
      <BallCollider args={[0.18]} />
      <mesh castShadow={!isMobile}>
        <sphereGeometry args={[0.18, sphereSegments, sphereSegments]} />
        <meshStandardMaterial
          color={color}
          roughness={0.18}
          metalness={0.45}
          emissive={color}
          emissiveIntensity={0.12}
        />
      </mesh>
      <Text
        position={[0, 0, 0.195]}
        fontSize={0.13}
        color="#111"
        anchorX="center"
        anchorY="middle"
        outlineWidth={0.015}
        outlineColor="#fff"
      >
        {number}
      </Text>
      {!isMobile && (
        <Text
          position={[0, 0, -0.195]}
          rotation={[0, Math.PI, 0]}
          fontSize={0.13}
          color="#111"
          anchorX="center"
          anchorY="middle"
          outlineWidth={0.015}
          outlineColor="#fff"
        >
          {number}
        </Text>
      )}
    </RigidBody>
  );
}

// 구형 챔버 및 기계 본체 (경량 지오메트리 + 단패스 클리어코트 유리)
function VenusMachineBody({ isMobile }: { isMobile: boolean }) {
  const segs = isMobile ? 24 : 32;

  return (
    <group>
      {/* 바닥 충돌체만 Rapier 에 두고 구면 경계는 볼 해석 반사로 처리 */}
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider
          position={[0, -2.3, 0]}
          args={[1.2, 0.1, 1.2]}
          restitution={0.2}
        />
      </RigidBody>

      {/* 1. 구형 유리 챔버 (2패스 transmission 대신 단패스 clearcoat 사용) */}
      <mesh renderOrder={2}>
        <sphereGeometry args={[2.5, segs, segs]} />
        <meshPhysicalMaterial
          transparent
          opacity={0.15}
          roughness={0.06}
          metalness={0.05}
          clearcoat={1}
          clearcoatRoughness={0.06}
          depthWrite={false}
          color="#dff2ff"
        />
      </mesh>

      {/* 2. 상단 추출 튜브 */}
      <group position={[0, 2.5, 0]}>
        <mesh>
          <cylinderGeometry args={[0.5, 0.5, 0.2, 24]} />
          <meshStandardMaterial color="#222" metalness={0.9} roughness={0.2} />
        </mesh>
        <mesh position={[0, 0.4, 0]}>
          <cylinderGeometry args={[0.4, 0.4, 0.8, 24]} />
          <meshPhysicalMaterial
            transparent
            opacity={0.22}
            roughness={0.1}
            clearcoat={0.8}
            depthWrite={false}
            color="#e8f4ff"
          />
        </mesh>
      </group>

      {/* 3. 하단 베이스 */}
      <group position={[0, -2.5, 0]}>
        <mesh position={[0, -0.2, 0]}>
          <cylinderGeometry args={[0.8, 1.2, 0.6, 24]} />
          <meshStandardMaterial color="#333" metalness={0.9} roughness={0.2} />
        </mesh>
        <mesh position={[0, -2.5, 0]} receiveShadow={!isMobile}>
          <cylinderGeometry args={[1.5, 2, 4, 24]} />
          <meshStandardMaterial color="#111" metalness={0.9} roughness={0.15} />
        </mesh>
        <mesh position={[0, -4.5, 0]} receiveShadow={!isMobile}>
          <cylinderGeometry args={[6, 7, 0.8, 32]} />
          <meshStandardMaterial color="#050505" />
        </mesh>
      </group>

      {/* 4. 상단 드로잉 레일 */}
      <group position={[0, 3.4, 0]}>
        <mesh position={[0, -0.1, 0]}>
          <boxGeometry args={[3.2, 0.05, 0.6]} />
          <meshStandardMaterial transparent opacity={0.3} color="#fff" />
        </mesh>
        <mesh position={[0, 0.1, 0.3]}>
          <boxGeometry args={[3.2, 0.4, 0.02]} />
          <meshStandardMaterial color="#888" transparent opacity={0.12} />
        </mesh>
        <mesh position={[0, 0.1, -0.3]}>
          <boxGeometry args={[3.2, 0.4, 0.02]} />
          <meshStandardMaterial color="#888" transparent opacity={0.12} />
        </mesh>
      </group>
    </group>
  );
}

// 인트로 카메라 (Vector3 재사용으로 프레임당 GC 할당 제거)
function IntroCamera({ onComplete }: { onComplete: () => void }) {
  const [active, setActive] = useState(true);
  const targetPosRef = useRef(new THREE.Vector3());

  useFrame((state) => {
    if (!active) return;

    const isMobile = state.size.width < 768;
    const targetZ = isMobile ? 24 : 18;
    const targetY = isMobile ? 4 : 5;
    const targetPos = targetPosRef.current.set(0, targetY, targetZ);

    state.camera.position.lerp(targetPos, 0.04);
    state.camera.lookAt(0, 0, 0);

    if (state.camera.position.distanceTo(targetPos) < 0.05) {
      state.camera.position.copy(targetPos);
      state.camera.lookAt(0, 0, 0);
      state.camera.updateProjectionMatrix();
      setActive(false);
      onComplete();
    }
  });

  return null;
}

// WebGL 미지원 또는 3D 오류 시 사용하는 경량 2D 폴백 화면
function Fallback2DMachine({
  isSpinning,
  visualExtracted,
}: {
  isSpinning: boolean;
  visualExtracted: number[];
}) {
  return (
    <div className="relative w-full h-[450px] md:h-[700px] bg-gradient-to-b from-slate-950 via-slate-900 to-black rounded-2xl md:rounded-3xl overflow-hidden shadow-edge border border-white/10 flex flex-col items-center justify-center p-6 text-center">
      <div className="mb-6">
        <p className="text-xs text-slate-400 mb-2">
          현재 환경에서는 2D 경량 추첨 모드로 동작합니다.
        </p>
        <div
          className={`mx-auto w-44 h-44 md:w-56 md:h-56 rounded-full border-2 border-sky-400/30 bg-sky-500/5 flex items-center justify-center relative ${
            isSpinning ? "animate-pulse" : ""
          }`}
        >
          <span className="text-sm font-medium text-sky-200">
            {isSpinning
              ? "추첨 볼 회전 중..."
              : visualExtracted.length >= 6
                ? "추첨 완료"
                : "대기 중"}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap justify-center gap-2.5 min-h-[48px]">
        {visualExtracted.map((num) => (
          <div
            key={num}
            className="w-11 h-11 rounded-full flex items-center justify-center text-white font-bold text-base shadow-lg ring-2 ring-white/15 animate-in zoom-in duration-300"
            style={{ backgroundColor: getLottoBallColor(num) }}
          >
            {num}
          </div>
        ))}
      </div>

      <div className="absolute top-4 left-1/2 -translate-x-1/2 rounded-full bg-white/10 px-4 py-1.5 text-sm font-bold text-white backdrop-blur">
        {visualExtracted.length} / 6
      </div>
    </div>
  );
}

export function LottoMachine3D({
  isSpinning,
  drawnNumbers,
  onBallDrawn,
  onReady,
}: {
  isSpinning: boolean;
  drawnNumbers: number[];
  onBallDrawn?: (num: number) => void;
  onReady?: () => void;
}) {
  const [visualExtracted, setVisualExtracted] = useState<number[]>([]);
  const [isIntroDone, setIsIntroDone] = useState(false);
  const [webglFailed, setWebglFailed] = useState(() => !detectWebGLSupport());
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : false,
  );
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // 각 볼의 초기 좌표를 마운트 시 단 한 번만 고정해 리렌더 시 순간이동 방지
  const ballsData = useMemo(() => {
    return Array.from({ length: 45 }, (_, i) => ({
      id: i + 1,
      color: getLottoBallColor(i + 1),
      initialPosition: createInitialBallPosition(),
    }));
  }, []);

  // 자동 추출 타이머
  useEffect(() => {
    if (!isSpinning || drawnNumbers.length === 0) return;
    if (visualExtracted.length >= drawnNumbers.length) return;

    const timer = setTimeout(() => {
      const nextBall = drawnNumbers.find(
        (num) => !visualExtracted.includes(num),
      );

      if (nextBall !== undefined) {
        setVisualExtracted((prev) => [...prev, nextBall]);
        onBallDrawn?.(nextBall);
      }
    }, 1500);

    return () => clearTimeout(timer);
  }, [isSpinning, drawnNumbers, visualExtracted, onBallDrawn]);

  useEffect(() => {
    if (drawnNumbers.length === 0) {
      setVisualExtracted([]);
    }
  }, [drawnNumbers.length]);

  useEffect(() => {
    if (isSpinning) {
      setVisualExtracted([]);
    }
  }, [isSpinning]);

  useEffect(() => {
    if (isIntroDone || webglFailed) {
      onReady?.();
    }
  }, [isIntroDone, webglFailed, onReady]);

  const resetCameraToFront = () => {
    const camera = cameraRef.current;
    if (!camera) return;

    const mobile = window.innerWidth < 768;
    const targetZ = mobile ? 24 : 18;
    const targetY = mobile ? 4 : 5;

    camera.position.set(0, targetY, targetZ);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    controlsRef.current?.target.set(0, 0, 0);
    controlsRef.current?.update();
  };

  if (webglFailed) {
    return (
      <Fallback2DMachine
        isSpinning={isSpinning}
        visualExtracted={visualExtracted}
      />
    );
  }

  const nextTarget = drawnNumbers.find((n) => !visualExtracted.includes(n));

  return (
    <CanvasErrorBoundary
      fallback={
        <Fallback2DMachine
          isSpinning={isSpinning}
          visualExtracted={visualExtracted}
        />
      }
      onError={() => setWebglFailed(true)}
    >
      <div className="relative w-full h-[450px] md:h-[700px] bg-gradient-to-b from-slate-950 via-slate-900 to-black rounded-2xl md:rounded-3xl overflow-hidden shadow-edge border border-white/5">
        <Canvas
          shadows={!isMobile}
          dpr={isMobile ? [1, 1.25] : [1, 1.75]}
          gl={{
            antialias: !isMobile,
            powerPreference: "high-performance",
          }}
          camera={{ position: [15, 15, 20], fov: 35 }}
          onCreated={({ gl }) => {
            gl.domElement.addEventListener("webglcontextlost", (e) => {
              e.preventDefault();
              setWebglFailed(true);
            });
          }}
        >
          <PerspectiveCamera
            ref={cameraRef}
            makeDefault
            position={[15, 15, 20]}
            fov={35}
          />
          <IntroCamera onComplete={() => setIsIntroDone(true)} />
          <ambientLight intensity={0.6} />
          <spotLight
            position={[10, 25, 15]}
            angle={0.25}
            penumbra={1}
            intensity={2200}
            castShadow={!isMobile}
          />
          <pointLight position={[-8, 10, -5]} intensity={750} color="#00ffff" />
          <pointLight position={[8, 10, -5]} intensity={750} color="#ff3366" />

          <Suspense fallback={null}>
            <Physics gravity={[0, -15, 0]}>
              <VenusMachineBody isMobile={isMobile} />
              <AirBlower isActive={isSpinning} />

              {ballsData.map((ball) => {
                const capIndex = visualExtracted.indexOf(ball.id);
                const isCaptured = capIndex !== -1;
                const isTargeted = nextTarget === ball.id;

                return (
                  <LottoBall
                    key={ball.id}
                    number={ball.id}
                    color={ball.color}
                    initialPosition={ball.initialPosition}
                    isSpinning={isSpinning}
                    isCaptured={isCaptured}
                    captureIndex={capIndex}
                    isTargeted={isTargeted}
                    isMobile={isMobile}
                  />
                );
              })}
            </Physics>

            {/* 외부 CDN 없이 로컬 프로시저럴 스튜디오 반사 환경 구성 */}
            <Environment resolution={128} frames={1}>
              <Lightformer
                form="rect"
                intensity={2.4}
                position={[0, 8, 6]}
                scale={[10, 4, 1]}
                color="#ffffff"
              />
              <Lightformer
                form="ring"
                intensity={1.5}
                position={[-7, 4, 4]}
                scale={6}
                color="#bae6fd"
              />
              <Lightformer
                form="rect"
                intensity={1.4}
                position={[7, 3, -5]}
                scale={[8, 4, 1]}
                color="#fbcfe8"
              />
            </Environment>

            <ContactShadows
              position={[0, -7, 0]}
              opacity={0.45}
              scale={28}
              blur={2}
              frames={1}
              resolution={isMobile ? 128 : 256}
            />
          </Suspense>

          <OrbitControls
            ref={controlsRef}
            enabled={isIntroDone}
            enableZoom={true}
            enablePan={false}
            maxPolarAngle={Math.PI / 1.5}
            minPolarAngle={Math.PI / 6}
            minDistance={10}
            maxDistance={35}
            target={[0, 0, 0]}
          />
        </Canvas>

        {/* 상태 표시 */}
        <div className="absolute top-4 left-4 flex items-center gap-2">
          {isSpinning && visualExtracted.length < 6 && (
            <div className="rounded-full bg-emerald-500/20 px-3 py-1 text-[11px] font-medium text-emerald-400 backdrop-blur animate-pulse">
              추첨 중...
            </div>
          )}
          {visualExtracted.length >= 6 && (
            <div className="rounded-full bg-amber-500/20 px-3 py-1 text-[11px] font-medium text-amber-400 backdrop-blur">
              추첨 완료
            </div>
          )}
        </div>

        {/* 카운터 */}
        <div className="absolute top-4 left-1/2 -translate-x-1/2 rounded-full bg-white/10 px-4 py-1.5 text-sm font-bold text-white backdrop-blur">
          {visualExtracted.length} / 6
        </div>

        <button
          type="button"
          onClick={resetCameraToFront}
          className="absolute top-4 right-4 rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-white/80 shadow-md backdrop-blur transition hover:bg-white/20"
        >
          정면 보기
        </button>
      </div>
    </CanvasErrorBoundary>
  );
}
