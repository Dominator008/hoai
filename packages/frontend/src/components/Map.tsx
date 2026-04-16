import React, { useMemo, useState, useCallback, useRef, useEffect } from 'react';
import { TransformWrapper, TransformComponent } from "react-zoom-pan-pinch";
import { ComposableMap, Geographies, Geography } from "react-simple-maps";
import { geoMercator, geoContains, geoArea } from "d3-geo";
import { Crosshair } from 'lucide-react';

const WORLD_WIDTH = 800;
const WORLD_HEIGHT = 400;
const TILE_RADIUS = 1;
const INITIAL_SCALE = 2;
interface ProvinceInfo { id: string; owner: string | null; }

interface MapProps {
  provinces: Record<string, any>;
  countries: any[];
  battles: Record<string, any>;
  selectedProvinceId: string | null;
  onProvinceSelect: (id: string) => void;
  selectedUnitId: number | null;
  onUnitSelect: (id: number | null) => void;
  selectedBattleId: string | null;
  onBattleSelect: (id: string | null) => void;
}

const FACTION_COLORS: Record<string, string> = {
  USA: "#2563eb",
  Germany: "#991b1b",
  UK: "#059669",
  France: "#7c3aed",
  USSR: "#dc2626",
  Poland: "#f59e0b",
  China: "#ca8a04",
  Italy: "#15803d",
  Austria: "#9333ea",
  Neutral: "#1e293b",
};

const UNIT_SYMBOL_SOURCES: Record<string, string> = {
  INF: "/nato/infantry.svg",
  GARRISON: "/nato/infantry.svg",
  MECH: "/nato/mechanized.svg",
  TANK: "/nato/armor.svg",
  FLEET: "/nato/naval.svg",
};

const countryCode = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0] || "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

const UnitGlyph = ({ type, badge }: { type: string; badge?: React.ReactNode }) => {
  const src = UNIT_SYMBOL_SOURCES[type] || UNIT_SYMBOL_SOURCES.INF;
  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        pointerEvents: "none",
      }}
    >
      <img
        src={src}
        alt=""
        aria-hidden="true"
        draggable={false}
        style={{
          width: "100%",
          height: "100%",
          display: "block",
          userSelect: "none",
        }}
      />
      {badge}
    </div>
  );
};

const geoToHcKey = (geo: any): string | null => {
  const iso = geo?.properties?.iso_3166_2;
  if (iso && typeof iso === 'string') return iso.toLowerCase();
  const code = geo?.properties?.code_hasc;
  if (!code || typeof code !== 'string') return null;
  return code.toLowerCase().replace('.', '-');
};

const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

const getSeaProvinceId = (geo: any): string | null => {
  const provinceId = geo?.properties?.provinceId;
  if (provinceId && typeof provinceId === 'string') return provinceId;
  const name = geo?.properties?.NAME;
  return name ? `sea-${slugify(name)}` : null;
};

const KOREA_STRAIT_GEOMETRY = {
  type: 'Polygon',
  coordinates: [[
    [128.55, 33.35],
    [128.55, 35.55],
    [130.75, 35.55],
    [130.75, 33.35],
    [128.55, 33.35],
  ]],
};

export const normalizeSeaFeatureGeometry = (feature: any) => {
  const provinceId = getSeaProvinceId(feature);
  if (provinceId !== 'sea-korea-strait') return feature;

  return {
    ...feature,
    geometry: KOREA_STRAIT_GEOMETRY,
  };
};

const collectBounds = (coords: any, acc = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }) => {
  if (typeof coords?.[0] === 'number') {
    acc.minX = Math.min(acc.minX, coords[0]);
    acc.minY = Math.min(acc.minY, coords[1]);
    acc.maxX = Math.max(acc.maxX, coords[0]);
    acc.maxY = Math.max(acc.maxY, coords[1]);
    return acc;
  }
  for (const child of coords || []) collectBounds(child, acc);
  return acc;
};

const seaRenderSortArea = (feature: any) => {
  const { minX, minY, maxX, maxY } = collectBounds(feature?.geometry?.coordinates);
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return Number.POSITIVE_INFINITY;
  return (maxX - minX) * (maxY - minY);
};

const brightenColor = (color: string, whitePercent = 28) =>
  `color-mix(in srgb, ${color} ${100 - whitePercent}%, white)`;
const clampMapPoint = ([x, y]: [number, number], margin = 10): [number, number] => [
  Math.max(margin, Math.min(WORLD_WIDTH - margin, x)),
  Math.max(margin, Math.min(WORLD_HEIGHT - margin, y)),
];

const resolveProvinceFill = (province: ProvinceInfo | null, fallback: string) =>
  province?.owner ? (FACTION_COLORS[province.owner] || generateCountryColor(province.owner)) : fallback;
const resolveSeaFill = (province: ProvinceInfo | null) => {
  const base = "#0c1a2e";
  if (!province?.owner) return base;
  const ownerColor = FACTION_COLORS[province.owner] || generateCountryColor(province.owner);
  return `color-mix(in srgb, ${base} 82%, ${ownerColor})`;
};
const TileContent = React.memo(function TileContent({
  hcKeyInfo,
  seaKeyInfo,
  onGeographyClick,
  projection,
  selectedProvinceId,
  selectedBattleId,
  landGeoData,
  seaGeoData,
}: {
  hcKeyInfo: Map<string, ProvinceInfo>;
  seaKeyInfo: Map<string, ProvinceInfo>;
  onGeographyClick: (geo: any, event?: React.MouseEvent<SVGPathElement>) => void;
  projection: any;
  selectedProvinceId: string | null;
  selectedBattleId: string | null;
  landGeoData: any;
  seaGeoData: any;
}) {
  return (
    <ComposableMap
      projection={projection}
      width={WORLD_WIDTH}
      height={WORLD_HEIGHT}
      style={{ width: '100%', height: '100%' }}
    >
      <Geographies geography={seaGeoData}>
        {({ geographies }: { geographies: any[] }) =>
          [...geographies]
            .sort((a: any, b: any) => seaRenderSortArea(b) - seaRenderSortArea(a))
            .map((geo: any) => {
            const seaId = getSeaProvinceId(geo);
            const prov = seaId ? seaKeyInfo.get(seaId) : null;
            const fill = resolveSeaFill(prov ?? null);
            const isSelected = seaId === selectedProvinceId || seaId === selectedBattleId;
            const baseFill = isSelected ? brightenColor(fill, 18) : fill;
            return (
              <Geography
                key={geo.rsmKey}
                geography={geo}
                fill={baseFill}
                stroke={isSelected ? "#e2e8f0" : "#1e3a5f"}
                strokeWidth={isSelected ? 0.22 : 0.14}
                onClick={(event: React.MouseEvent<SVGPathElement>) => onGeographyClick(geo, event)}
                style={{
                  default: { outline: "none" },
                  hover: { fill: brightenColor(fill, 24), outline: "none", cursor: "crosshair" },
                  pressed: { fill: brightenColor(fill, 14), outline: "none" },
                }}
              />
            );
          })
        }
      </Geographies>
      <Geographies geography={landGeoData}>
        {({ geographies }: { geographies: any[] }) =>
          geographies.map((geo: any) => {
            const hc = geoToHcKey(geo);
            const prov = hc ? hcKeyInfo.get(hc) : null;
            const fill = resolveProvinceFill(prov ?? null, generateCountryColor(geo.properties.adm0_a3));
            const provinceId = prov?.id ?? hc;
            const isSelected = provinceId === selectedProvinceId || provinceId === selectedBattleId;
            const baseFill = isSelected ? brightenColor(fill, 18) : fill;
            return (
              <Geography
                key={geo.rsmKey}
                geography={geo}
                fill={baseFill}
                stroke="#020617"
                strokeWidth={0.1}
                onClick={(event: React.MouseEvent<SVGPathElement>) => onGeographyClick(geo, event)}
                style={{
                  default: { outline: "none" },
                  hover: { fill: brightenColor(fill, 24), outline: "none", cursor: "crosshair" },
                  pressed: { fill: brightenColor(fill, 14), outline: "none" },
                }}
              />
            );
          })
        }
      </Geographies>
    </ComposableMap>
  );
});

const MapComponent: React.FC<MapProps> = ({ provinces, countries, battles, onProvinceSelect, selectedProvinceId, selectedUnitId, onUnitSelect, selectedBattleId, onBattleSelect }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [cameraK, setCameraK] = useState(0);
  const transformRef = useRef({ scale: INITIAL_SCALE, positionX: 0, positionY: 0 });
  const [landGeoData, setLandGeoData] = useState<any | null>(null);
  const [seaGeoData, setSeaGeoData] = useState<any | null>(null);
  const [renderSettled, setRenderSettled] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      const [landRes, seaRes] = await Promise.all([fetch('/map.json'), fetch('/sea.json')]);
      const [landJson, seaJson] = await Promise.all([landRes.json(), seaRes.json()]);
      if (!cancelled) {
        setRenderSettled(false);
        setLandGeoData(landJson);
        setSeaGeoData({
          ...seaJson,
          features: (seaJson.features || []).map((feature: any) => normalizeSeaFeatureGeometry(feature)),
        });
      }
    };

    load().catch(() => {
      if (!cancelled) {
        setLandGeoData({ type: 'FeatureCollection', features: [] });
        setSeaGeoData({ type: 'FeatureCollection', features: [] });
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (landGeoData === null || seaGeoData === null) return;

    let cancelled = false;
    let timeoutId = 0;
    let raf1 = 0;
    let raf2 = 0;

    // Keep the loading overlay visible until after the heavy SVG work has had
    // a couple paint frames to settle.
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        timeoutId = window.setTimeout(() => {
          if (!cancelled) setRenderSettled(true);
        }, 120);
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.clearTimeout(timeoutId);
    };
  }, [landGeoData, seaGeoData]);

  useEffect(() => {
    const update = () => {
      if (containerRef.current) {
        setViewport({
          width: containerRef.current.clientWidth,
          height: containerRef.current.clientHeight,
        });
      }
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const projection = useMemo(() =>
    geoMercator()
      .scale(127.32)
      .translate([WORLD_WIDTH / 2, WORLD_HEIGHT / 2])
      .center([0, 0]),
  []);

  const allUnits = useMemo(() =>
    countries.flatMap((country: any) => (country.units || []).map((unit: any) => ({ ...unit, country: country.name }))),
  [countries]);

  const hcKeyInfo = useMemo(() => {
    const map = new Map<string, ProvinceInfo>();
    Object.entries(provinces).forEach(([id, province]: [string, any]) => {
      if (province?.type === "LAND") map.set(id, { id, owner: province.owner ?? null });
    });
    return map;
  }, [provinces]);

  const seaKeyInfo = useMemo(() => {
    const map = new Map<string, ProvinceInfo>();
    Object.entries(provinces).forEach(([id, province]: [string, any]) => {
      if (province?.type === "SEA") map.set(id, { id, owner: province.owner ?? null });
    });
    return map;
  }, [provinces]);

  const positionedUnits = useMemo(() => {
    const offsets = new Map<number, { dx: number; dy: number; battleSide?: "attacker" | "defender" }>();
    const stationaryGroups = new Map<string, any[]>();
    const battleGroupKey = (unit: any) => (unit.status === "engaged" && unit.battleId ? `battle:${unit.battleId}` : unit.location);
    const battleSides = new Map<number, "attacker" | "defender">();

    Object.values(battles).forEach((battle: any) => {
      (battle.attackers || []).forEach((unitId: number) => battleSides.set(unitId, "attacker"));
      (battle.defenders || []).forEach((unitId: number) => battleSides.set(unitId, "defender"));
    });

    for (const unit of allUnits) {
      const isMoving = unit.status === "moving" && unit.target && provinces[unit.target];
      if (isMoving) {
        offsets.set(unit.id, { dx: 0, dy: 0 });
        continue;
      }
      const key = battleGroupKey(unit);
      if (!stationaryGroups.has(key)) stationaryGroups.set(key, []);
      stationaryGroups.get(key)!.push(unit);
    }

    for (const units of stationaryGroups.values()) {
      const orderedUnits = [...units].sort((a, b) => {
        if (a.country !== b.country) return a.country.localeCompare(b.country);
        return a.id - b.id;
      });
      const isSingleUnit = orderedUnits.length === 1;
      const isBattleGroup = orderedUnits.some((unit) => unit.status === "engaged" && unit.battleId);

      if (isBattleGroup) {
        const attackers = orderedUnits.filter((unit) => battleSides.get(unit.id) === "attacker");
        const defenders = orderedUnits.filter((unit) => battleSides.get(unit.id) === "defender");
        const assignBattleLane = (laneUnits: any[], side: "attacker" | "defender") => {
          const sideSign = side === "attacker" ? -1 : 1;
          laneUnits.forEach((unit, index) => {
            const row = index % 3;
            const column = Math.floor(index / 3);
            offsets.set(unit.id, {
              dx: sideSign * (18 + (column * 12)),
              dy: (row - 1) * 9,
              battleSide: side,
            });
          });
        };

        assignBattleLane(attackers, "attacker");
        assignBattleLane(defenders, "defender");

        const neutralUnits = orderedUnits.filter((unit) => !battleSides.has(unit.id));
        neutralUnits.forEach((unit, index) => {
          offsets.set(unit.id, {
            dx: 0,
            dy: (index - ((neutralUnits.length - 1) / 2)) * 8,
          });
        });
        continue;
      }

      orderedUnits.forEach((unit, index) => {
        if (isSingleUnit) {
          offsets.set(unit.id, { dx: 0, dy: 0 });
          return;
        }
        const ring = Math.floor(index / 6);
        const ringUnits = orderedUnits.slice(ring * 6, ring * 6 + 6);
        const ringIndex = index - ring * 6;
        const angle = (Math.PI * 2 * ringIndex) / ringUnits.length;
        const baseRadius = 16;
        const radius = baseRadius * (1 + ring * 0.55);
        offsets.set(unit.id, {
          dx: Math.cos(angle) * radius,
          dy: Math.sin(angle) * radius * 0.7,
        });
      });
    }

    return allUnits.map((unit) => ({ ...unit, offset: offsets.get(unit.id) || { dx: 0, dy: 0 } }));
  }, [allUnits, battles, provinces]);

  const onProvinceSelectRef = useRef(onProvinceSelect);
  onProvinceSelectRef.current = onProvinceSelect;
  const hcKeyInfoRef = useRef(hcKeyInfo);
  hcKeyInfoRef.current = hcKeyInfo;

  const resolveSeaAtEventPoint = useCallback((event?: React.MouseEvent<SVGPathElement>) => {
    if (!event || !containerRef.current || !seaGeoData?.features?.length || typeof projection.invert !== "function") return null;

    const rect = containerRef.current.getBoundingClientRect();
    const { scale, positionX, positionY } = transformRef.current;
    const rawX = (event.clientX - rect.left - positionX) / scale;
    const rawY = (event.clientY - rect.top - positionY) / scale;
    const canonicalX = ((rawX % WORLD_WIDTH) + WORLD_WIDTH) % WORLD_WIDTH;
    const lonLat = projection.invert([canonicalX, rawY]);
    if (!lonLat) return null;

    const containingFeatures = seaGeoData.features
      .filter((feature: any) => {
        try {
          return geoContains(feature, lonLat);
        } catch {
          return false;
        }
      })
      .sort((a: any, b: any) => geoArea(a) - geoArea(b));

    if (containingFeatures.length > 0) {
      return getSeaProvinceId(containingFeatures[0]);
    }

    const fallbackCandidates = Object.entries(provinces)
      .filter(([, province]) => province?.type === "SEA")
      .map(([provinceId, province]) => {
        const projected = projection([province.x, province.y]);
        if (!projected) return null;
        const [px, py] = projected;
        const dxOptions = [
          Math.abs(canonicalX - px),
          Math.abs(canonicalX - (px + WORLD_WIDTH)),
          Math.abs(canonicalX - (px - WORLD_WIDTH)),
        ];
        const dx = Math.min(...dxOptions);
        const dy = Math.abs(rawY - py);
        return { provinceId, distance: (dx * dx) + (dy * dy) };
      })
      .filter(Boolean)
      .sort((a: any, b: any) => a.distance - b.distance);

    return fallbackCandidates[0]?.provinceId ?? null;
  }, [seaGeoData, projection, provinces]);

  const handleGeographyClick = useCallback((geo: any, event?: React.MouseEvent<SVGPathElement>) => {
    const hc = geoToHcKey(geo);
    if (hc) {
      const prov = hcKeyInfoRef.current.get(hc);
      if (prov) {
        if (battles[prov.id]) return onBattleSelect(prov.id);
        return onProvinceSelectRef.current(prov.id);
      }
    }

    const seaId = getSeaProvinceId(geo) ?? resolveSeaAtEventPoint(event);
    if (seaId) {
      if (battles[seaId]) return onBattleSelect(seaId);
      return onProvinceSelectRef.current(seaId);
    }

    onProvinceSelectRef.current(`GEO_${geo?.properties?.name ?? 'unknown'}`);
  }, [battles, onBattleSelect, resolveSeaAtEventPoint]);

  const handleTransform = useCallback((ref: any) => {
    if (!ref) return;
    const state = ref.state || ref.instance?.transformState;
    if (!state) return;
    const { scale, positionX, positionY } = state;
    transformRef.current = { scale, positionX, positionY };

    const el = containerRef.current;
    if (el) {
      el.style.setProperty('--inv-scale', String(1 / scale));
      el.style.setProperty('--stack-spread', String(Math.max(0, Math.min(1.8, (scale - 1) / 4))));
    }

    const scaledWorld = WORLD_WIDTH * scale;
    if (scaledWorld <= 0) return;
    const centerX = -positionX + (el?.clientWidth ?? 0) / 2;
    const k = Math.floor(centerX / scaledWorld);
    setCameraK((prev) => (prev === k ? prev : k));
  }, []);

  const slots: { idx: number; offset: number }[] = [];
  for (let idx = -TILE_RADIUS; idx <= TILE_RADIUS; idx++) {
    slots.push({ idx, offset: (cameraK + idx) * WORLD_WIDTH });
  }

  const dynamicMinScale = viewport.width > 0 ? Math.max(1, viewport.width / WORLD_WIDTH) : 1;
  const mapReady = landGeoData !== null && seaGeoData !== null;
  const showLoadingOverlay = !mapReady || !renderSettled;

  return (
    <div
      ref={containerRef}
      data-testid="map-container"
      style={{ ['--inv-scale' as any]: 1 / INITIAL_SCALE, ['--stack-spread' as any]: 0.25 }}
      className="relative w-full h-full bg-[#020617] border-2 border-slate-800 rounded-[2.5rem] overflow-hidden shadow-2xl font-mono"
    >
      <div className="absolute top-8 left-8 z-[60] flex flex-col gap-3 pointer-events-none text-white">
        <div className="bg-slate-900/95 backdrop-blur-xl px-5 py-3 rounded-2xl border border-slate-700 flex items-center gap-3 shadow-2xl">
          <Crosshair className="w-4 h-4 text-blue-500 animate-pulse" />
          <span className="text-[10px] font-black uppercase tracking-[0.2em]">Theater Command v10.0</span>
        </div>
      </div>

      {showLoadingOverlay && (
        <div className="absolute inset-0 z-[80] flex flex-col items-center justify-center bg-slate-950/85 text-slate-200">
          <div className="text-sm font-black uppercase tracking-[0.25em]">
            {mapReady ? 'Rendering Theater Map' : 'Loading Theater Map'}
          </div>
          <div className="mt-4 h-2 w-64 overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full rounded-full bg-blue-500 transition-all duration-300 ${mapReady ? 'w-full' : 'w-1/2 animate-pulse'}`}
            />
          </div>
        </div>
      )}

      <TransformWrapper
        initialScale={INITIAL_SCALE}
        initialPositionX={0}
        initialPositionY={0}
        minScale={dynamicMinScale}
        maxScale={50}
        limitToBounds={false}
        centerOnInit
        onTransform={handleTransform}
        onInit={handleTransform}
      >
        <TransformComponent wrapperClass="!w-full !h-full" contentClass="!w-full !h-full">
          <div style={{ position: 'relative', width: WORLD_WIDTH, height: WORLD_HEIGHT }}>
            {mapReady && slots.map(({ idx, offset }) => (
              <div
                key={`tile-slot-${idx}`}
                style={{
                  position: 'absolute',
                  left: offset,
                  top: 0,
                  width: WORLD_WIDTH,
                  height: WORLD_HEIGHT,
                }}
              >
                <TileContent
                  hcKeyInfo={hcKeyInfo}
                  seaKeyInfo={seaKeyInfo}
                  onGeographyClick={handleGeographyClick}
                  projection={projection}
                  selectedProvinceId={selectedProvinceId}
                  selectedBattleId={selectedBattleId}
                  landGeoData={landGeoData}
                  seaGeoData={seaGeoData}
                />
              </div>
            ))}

            {slots.map(({ idx, offset: slotOffset }) => positionedUnits.map((unit: any) => {
              const anchorProvinceId = unit.status === "engaged" && unit.battleId ? unit.battleId : unit.location;
              const province = provinces[anchorProvinceId];
              if (!province) return null;

              let lng = province.x;
              let lat = province.y;
              if (unit.status === "moving" && unit.target && provinces[unit.target]) {
                const sourceProvince = provinces[unit.location];
                const targetProvince = provinces[unit.target];
                if (!sourceProvince) return null;
                const progress = (unit.progress || 0) / 100;
                lng = sourceProvince.x + (targetProvince.x - sourceProvince.x) * progress;
                lat = sourceProvince.y + (targetProvince.y - sourceProvince.y) * progress;
              }

              const projected = projection([lng, lat]);
              if (!projected) return null;

              const [px, py] = clampMapPoint(projected as [number, number]);
              const color = FACTION_COLORS[unit.country] || generateCountryColor(unit.country);
              const isSelected = selectedUnitId === unit.id;
              const engaged = unit.status === "engaged";
              const spreadExpr = engaged ? 'var(--inv-scale, 0.5)' : 'var(--stack-spread, 1)';
              const strength = typeof unit.strength === 'number' ? unit.strength : 100;
              const strengthRatio = Math.max(0.2, Math.min(1, strength / 100));
              const badgeFillHeight = Math.max(3, Math.round(13 * strengthRatio));
              const badgeFillTop = 13 - badgeFillHeight;
              const badge = (
                <span
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    top: -6,
                    right: -6,
                    width: 13,
                    height: 13,
                    borderRadius: '50%',
                    backgroundColor: '#f8fafc',
                    color: '#020617',
                    fontSize: 7,
                    lineHeight: '13px',
                    textAlign: 'center',
                    fontWeight: 900,
                    letterSpacing: '0.02em',
                    boxShadow: '0 0 0 1px rgba(15,23,42,0.28)',
                    overflow: 'hidden',
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      insetInline: 0,
                      top: badgeFillTop,
                      height: badgeFillHeight,
                      backgroundColor: color,
                    }}
                  />
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'relative',
                      zIndex: 1,
                    }}
                  >
                  {countryCode(unit.country)}
                  </span>
                </span>
              );

              return (
                <div
                  key={`unit-${unit.id}-tile-${idx}`}
                  data-testid="unit-icon"
                  data-country={unit.country}
                  data-status={unit.status}
                  onClick={(event) => {
                    event.stopPropagation();
                    onUnitSelect(unit.id);
                  }}
                  style={{
                    position: 'absolute',
                    left: px + slotOffset,
                    top: py,
                    width: 32,
                    height: 22,
                    marginLeft: `calc(-16px + ${unit.offset.dx}px * ${spreadExpr})`,
                    marginTop: `calc(-11px + ${unit.offset.dy}px * ${spreadExpr})`,
                    backgroundColor: '#f8fafc',
                    border: `1px solid ${isSelected ? '#ffffff' : 'rgba(15,23,42,0.28)'}`,
                    borderRadius: 4,
                    boxShadow: engaged
                      ? `0 0 12px ${color}88, 0 0 0 1px ${color}55`
                      : (isSelected ? '0 0 8px rgba(255,255,255,0.6)' : '0 1px 3px rgba(2,6,23,0.28), 0 0 0 1px rgba(15,23,42,0.18)'),
                    padding: 1,
                    overflow: 'visible',
                    transform: 'scale(var(--inv-scale, 0.5))',
                    transformOrigin: 'center center',
                    pointerEvents: 'auto',
                    cursor: 'pointer',
                    zIndex: isSelected ? 30 : (engaged ? 22 : 10),
                  }}
                >
                  <UnitGlyph type={unit.type} badge={badge} />
                </div>
              );
            }))}

            {slots.map(({ idx, offset: slotOffset }) => Object.entries(battles).map(([provinceId, battle]: [string, any]) => {
              const province = provinces[provinceId];
              if (!province) return null;
              const projected = projection([province.x, province.y]);
              if (!projected) return null;
              const [px, py] = clampMapPoint(projected as [number, number]);
              return (
                <div
                  key={`battle-${provinceId}-tile-${idx}`}
                  data-testid="battle-marker"
                  onClick={(event) => { event.stopPropagation(); onBattleSelect(provinceId); }}
                  className="animate-pulse"
                  title={`${battle.attacker} vs ${battle.defender}`}
                  style={{
                    position: 'absolute',
                    left: px + slotOffset,
                    top: py,
                    width: 14,
                    height: 14,
                    marginLeft: -7,
                    marginTop: -7,
                    borderRadius: '50%',
                    backgroundColor: '#ef4444',
                    border: '1px solid white',
                    transform: 'scale(var(--inv-scale, 0.5))',
                    transformOrigin: 'center center',
                    pointerEvents: 'auto',
                    cursor: 'pointer',
                    zIndex: 25,
                  }}
                />
              );
            }))}
          </div>
        </TransformComponent>
      </TransformWrapper>
    </div>
  );
};

const generateCountryColor = (iso: string) => {
  if (iso === "USA") return "#1e3a8a";
  if (iso === "DEU" || iso === "AUT") return "#374151";
  if (iso === "GBR") return "#064e3b";
  if (iso === "FRA") return "#4c1d95";
  if (iso === "RUS") return "#7f1d1d";
  if (iso === "CHN") return "#854d0e";
  let hash = 0;
  for (let i = 0; i < iso.length; i++) hash = iso.charCodeAt(i) + ((hash << 5) - hash);
  return `hsl(${Math.abs(hash % 360)}, 40%, 20%)`;
};

export default MapComponent;
