import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, Html, Line } from "@react-three/drei";
import * as d3 from "d3";
import type { GeoSummaryData, StateMetric } from "@/types/analytics";

export type GeoMetricKey = "gmv" | "orders" | "sellers" | "late_pct" | "avg_delivery_days";

const projectBrazil = d3.geoMercator().center([-53, -14.8]).scale(780).translate([0, 0]);

function projectToWorld(lng: number, lat: number): [number, number] {
  const pt = projectBrazil([lng, lat]);
  if (!pt) return [0, 0];
  // Scale down to clean [-10..10] Three.js world units; negate Y for world Z
  return [pt[0] / 36, pt[1] / 36];
}

function buildStateShapes(feature: GeoJSON.Feature): THREE.Shape[] {
  const shapes: THREE.Shape[] = [];
  const geom = feature.geometry;
  const polys =
    geom.type === "Polygon"
      ? [geom.coordinates]
      : geom.type === "MultiPolygon"
        ? geom.coordinates
        : [];

  for (const poly of polys) {
    const outer = poly[0];
    if (!outer || outer.length < 3) continue;
    const shape = new THREE.Shape();
    outer.forEach((coord, idx) => {
      const [wx, wy] = projectToWorld(coord[0], coord[1]);
      if (idx === 0) shape.moveTo(wx, -wy);
      else shape.lineTo(wx, -wy);
    });
    shapes.push(shape);
  }
  return shapes;
}

const StatePrism: React.FC<{
  feature: GeoJSON.Feature;
  uf: string;
  stat: StateMetric | undefined;
  height: number;
  color: string;
  selected: boolean;
  hovered: boolean;
  onHover: (uf: string | null) => void;
  onSelect: (uf: string) => void;
}> = ({ feature, uf, height, color, selected, hovered, onHover, onSelect }) => {
  const { geometry, edgePoints } = useMemo(() => {
    const shapes = buildStateShapes(feature);
    const geom = new THREE.ExtrudeGeometry(shapes, {
      depth: height,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    geom.rotateX(-Math.PI / 2);

    // Top outline of primary ring for sharp luxury edges
    const pts: Array<[number, number, number]> = [];
    const g = feature.geometry;
    const ring = g.type === "Polygon" ? g.coordinates[0] : g.type === "MultiPolygon" ? g.coordinates[0][0] : [];
    for (const c of ring) {
      const [wx, wy] = projectToWorld(c[0], c[1]);
      pts.push([wx, height + 0.055, wy]);
    }
    return { geometry: geom, edgePoints: pts };
  }, [feature, height]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  const emissive = selected ? "#ECADC0" : hovered ? "#C9A45C" : "#150F19";
  const emissiveIntensity = selected ? 0.55 : hovered ? 0.42 : 0.14;

  return (
    <group>
      <mesh
        geometry={geometry}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover(uf);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          onHover(null);
          document.body.style.cursor = "auto";
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(uf);
        }}
      >
        <meshStandardMaterial
          color={color}
          roughness={0.34}
          metalness={0.45}
          emissive={emissive}
          emissiveIntensity={emissiveIntensity}
        />
      </mesh>
      {edgePoints.length > 2 && (
        <Line
          points={edgePoints}
          color={selected ? "#ECADC0" : "#E8D2A0"}
          lineWidth={selected ? 2 : 0.9}
          transparent
          opacity={selected || hovered ? 0.95 : 0.45}
        />
      )}
    </group>
  );
};

const AnimatedFlowArc: React.FC<{
  origin: [number, number];
  dest: [number, number];
  originY: number;
  destY: number;
  orders: number;
  maxOrders: number;
  reducedMotion: boolean;
}> = ({ origin, dest, originY, destY, orders, maxOrders, reducedMotion }) => {
  const particleRef = useRef<THREE.Mesh>(null);

  const { curve, points } = useMemo(() => {
    const p0 = new THREE.Vector3(origin[0], originY + 0.12, origin[1]);
    const p2 = new THREE.Vector3(dest[0], destY + 0.12, dest[1]);
    const dist = p0.distanceTo(p2);
    const mid = p0.clone().add(p2).multiplyScalar(0.5);
    mid.y += Math.max(1.2, dist * 0.42);
    const c = new THREE.QuadraticBezierCurve3(p0, mid, p2);
    return { curve: c, points: c.getPoints(32).map((v) => [v.x, v.y, v.z] as [number, number, number]) };
  }, [origin, dest, originY, destY]);

  useFrame(({ clock }) => {
    if (reducedMotion || !particleRef.current) return;
    const speed = 0.25 + (orders / Math.max(1, maxOrders)) * 0.35;
    const t = (clock.getElapsedTime() * speed + (orders % 7) * 0.13) % 1;
    const pos = curve.getPoint(t);
    particleRef.current.position.copy(pos);
  });

  const opacity = 0.28 + (orders / Math.max(1, maxOrders)) * 0.65;

  return (
    <group>
      <Line points={points} color="#D88FA6" lineWidth={1.2} transparent opacity={opacity} />
      {!reducedMotion && (
        <mesh ref={particleRef}>
          <sphereGeometry args={[0.095, 10, 10]} />
          <meshBasicMaterial color="#E8D2A0" />
        </mesh>
      )}
    </group>
  );
};

export const BrazilMap3D: React.FC<{
  geojson: GeoJSON.FeatureCollection;
  geoData: GeoSummaryData;
  metric: GeoMetricKey;
  selectedState: string | null;
  onSelectState: (uf: string) => void;
  showFlows: boolean;
  reducedMotion: boolean;
  theme: "obsidian" | "pearl";
}> = ({ geojson, geoData, metric, selectedState, onSelectState, showFlows, reducedMotion, theme }) => {
  const [hoveredUf, setHoveredUf] = useState<string | null>(null);

  const stateMap = useMemo(() => new Map(geoData.states.map((s) => [s.state, s])), [geoData]);

  const maxVal = useMemo(() => {
    const vals = geoData.states.map((s) => Number(s[metric] ?? 0));
    return Math.max(...vals, 1);
  }, [geoData.states, metric]);

  const statePositions = useMemo(() => {
    const pos = new Map<string, { world: [number, number]; y: number }>();
    for (const s of geoData.states) {
      const val = Number(s[metric] ?? 0);
      const h = 0.22 + (val / maxVal) * 2.15;
      pos.set(s.state, { world: projectToWorld(s.lng, s.lat), y: h });
    }
    return pos;
  }, [geoData.states, metric, maxVal]);

  const hoveredStat = hoveredUf ? stateMap.get(hoveredUf) : null;
  const topFlows = geoData.flows.slice(0, 22);
  const maxFlowOrders = Math.max(...topFlows.map((f) => f.orders), 1);

  const getColor = (uf: string, val: number) => {
    if (selectedState === uf) return "#ECADC0";
    const ratio = Math.min(1, val / maxVal);
    if (metric === "late_pct" || metric === "avg_delivery_days") {
      // Rose warning intensity for delay hotspots
      return d3.interpolateRgb("#2B2230", "#D88FA6")(0.2 + ratio * 0.8);
    }
    return d3.interpolateRgb("#27202D", "#C9A45C")(0.18 + ratio * 0.82);
  };

  return (
    <div className="relative h-[500px] w-full overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[#09090B]">
      <Canvas
        dpr={[1, 2]}
        frameloop={reducedMotion || !showFlows ? "demand" : "always"}
        camera={{ position: [0, 12.5, 11.5], fov: 42 }}
      >
        <color attach="background" args={[theme === "obsidian" ? "#09090B" : "#1B1620"]} />
        <ambientLight intensity={0.7} />
        <directionalLight position={[12, 18, 10]} intensity={1.45} color="#F8F5F0" />
        <pointLight position={[-10, 8, -8]} intensity={1.2} color="#D88FA6" />
        <pointLight position={[8, 6, 8]} intensity={1.1} color="#C9A45C" />

        {/* Subtle reference base grid */}
        <gridHelper args={[28, 28, "#3B2F42", "#1B1622"]} position={[0, -0.02, 0]} />

        <group position={[0, 0, 0]}>
          {geojson.features.map((feat) => {
            const uf = String(feat.properties?.uf || feat.id || "");
            const stat = stateMap.get(uf);
            const val = Number(stat?.[metric] ?? 0);
            const h = 0.22 + (val / maxVal) * 2.15;
            return (
              <StatePrism
                key={uf}
                feature={feat}
                uf={uf}
                stat={stat}
                height={h}
                color={getColor(uf, val)}
                selected={selectedState === uf}
                hovered={hoveredUf === uf}
                onHover={setHoveredUf}
                onSelect={onSelectState}
              />
            );
          })}

          {showFlows &&
            topFlows.map((f, idx) => {
              const o = statePositions.get(f.origin);
              const d = statePositions.get(f.destination);
              if (!o || !d) return null;
              return (
                <AnimatedFlowArc
                  key={`${f.origin}-${f.destination}-${idx}`}
                  origin={o.world}
                  dest={d.world}
                  originY={o.y}
                  destY={d.y}
                  orders={f.orders}
                  maxOrders={maxFlowOrders}
                  reducedMotion={reducedMotion}
                />
              );
            })}

          {hoveredStat && statePositions.get(hoveredStat.state) && (
            <Html
              position={[
                statePositions.get(hoveredStat.state)!.world[0],
                statePositions.get(hoveredStat.state)!.y + 0.8,
                statePositions.get(hoveredStat.state)!.world[1],
              ]}
              center
              style={{ pointerEvents: "none" }}
            >
              <div className="w-48 rounded-xl border border-[#C9A45C]/45 bg-[#100D12]/95 p-2.5 text-[11px] text-[#F8F5F0] shadow-2xl backdrop-blur-md">
                <div className="font-semibold text-[#E8D2A0]">
                  {hoveredStat.name} ({hoveredStat.state})
                </div>
                <div className="mt-1 space-y-0.5 tabular-nums text-[#D4CED4]">
                  <div>Orders: {hoveredStat.orders.toLocaleString()}</div>
                  <div>GMV: R$ {(hoveredStat.gmv / 1000).toFixed(1)}K</div>
                  <div>Sellers: {hoveredStat.sellers}</div>
                  <div>Late SLA: {hoveredStat.late_pct}%</div>
                </div>
              </div>
            </Html>
          )}
        </group>

        <OrbitControls
          enablePan
          enableZoom
          enableRotate
          maxPolarAngle={Math.PI / 2.2}
          minDistance={7}
          maxDistance={24}
        />
      </Canvas>

      <div className="pointer-events-none absolute bottom-3 left-3 rounded-xl border border-[#C9A45C]/30 bg-[#100D12]/80 px-3 py-1.5 text-[11px] text-[#D4CED4] backdrop-blur-md">
        Drag to rotate · Scroll to zoom · Click any Brazilian state prism to filter & inspect
      </div>
    </div>
  );
};

export default BrazilMap3D;
