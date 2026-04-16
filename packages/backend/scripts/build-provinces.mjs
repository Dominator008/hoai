/**
 * build-provinces.mjs
 *
 * Reads Natural Earth admin-1 GeoJSON (land) + IHO Sea Areas GeoJSON (sea),
 * derives full adjacency (land-land, sea-sea, land-sea), annotates sea features
 * with canonical province IDs, and writes the runtime provinces.json consumed by
 * the game engine.
 *
 * Usage: node packages/backend/scripts/build-provinces.mjs
 */

import { readFileSync, writeFileSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";
import * as topojsonServer from "topojson-server";
import * as topojsonClient from "topojson-client";
import booleanIntersects from "@turf/boolean-intersects";
import bbox from "@turf/bbox";
import pointOnFeature from "@turf/point-on-feature";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAND_PATH = path.resolve(__dirname, "../../frontend/public/map.json");
const SEA_PATH = path.resolve(__dirname, "../../frontend/public/sea.json");
const OUT_PATH = path.resolve(__dirname, "../data/provinces.json");

const ADMIN_TO_GAME = {
  "United States of America": "USA",
  "Russia": "USSR",
  "United Kingdom": "UK",
};
const SEA_POINT_OVERRIDES = {
  "sea-korea-strait": [129.15, 34.2],
};

const normalizeOwner = (admin) => ADMIN_TO_GAME[admin] || admin || null;
const slugify = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

function bboxOverlaps(a, b) {
  return !(a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]);
}

function addNeighbor(map, from, to) {
  if (!from || !to || from === to) return false;
  if (!map.has(from)) map.set(from, new Set());
  const set = map.get(from);
  const before = set.size;
  set.add(to);
  return set.size !== before;
}

function addBidirectionalNeighbor(map, a, b) {
  const changedA = addNeighbor(map, a, b);
  const changedB = addNeighbor(map, b, a);
  return changedA || changedB;
}

function connectedComponents(ids, neighbors) {
  const unseen = new Set(ids);
  const components = [];

  while (unseen.size > 0) {
    const start = unseen.values().next().value;
    const queue = [start];
    unseen.delete(start);
    let size = 0;

    while (queue.length > 0) {
      const current = queue.shift();
      size++;
      for (const next of neighbors.get(current) || []) {
        if (unseen.has(next)) {
          unseen.delete(next);
          queue.push(next);
        }
      }
    }

    components.push(size);
  }

  return components.sort((a, b) => b - a);
}

console.log("Loading land data...");
const landGeo = JSON.parse(readFileSync(LAND_PATH, "utf-8"));
console.log(`  ${landGeo.features.length} land features`);

console.log("Loading sea data...");
const seaGeo = JSON.parse(readFileSync(SEA_PATH, "utf-8"));
console.log(`  ${seaGeo.features.length} sea features`);

const landFeatures = [];
const seenLandIds = new Set();
for (const feature of landGeo.features) {
  const iso = feature?.properties?.iso_3166_2;
  if (!iso) continue;
  const id = iso.toLowerCase();
  if (seenLandIds.has(id)) continue;
  seenLandIds.add(id);
  landFeatures.push({ id, feature });
}
console.log(`  ${landFeatures.length} unique land provinces by iso_3166_2`);

const seaFeatures = [];
const seenSeaIds = new Set();
for (const feature of seaGeo.features) {
  const rawName = feature?.properties?.NAME || feature?.properties?.name || feature?.properties?.name_en;
  const name = typeof rawName === "string" ? rawName.trim() : null;
  if (!name) continue;
  const provinceId = `sea-${slugify(name)}`;
  if (seenSeaIds.has(provinceId)) continue;
  seenSeaIds.add(provinceId);
  feature.properties = { ...feature.properties, NAME: name, provinceId };
  seaFeatures.push({ id: provinceId, name, feature });
}
console.log(`  ${seaFeatures.length} unique sea zones`);

const neighbors = new Map();

console.log("\nDeriving land-land neighbors via topology...");
const landCollection = {
  type: "GeometryCollection",
  geometries: landFeatures.map(({ feature }) => feature.geometry),
};
const landTopo = topojsonServer.topology({ land: landCollection }, 1e5);
const landNeighborIndexes = topojsonClient.neighbors(landTopo.objects.land.geometries);

for (let i = 0; i < landFeatures.length; i++) {
  const id = landFeatures[i].id;
  if (!neighbors.has(id)) neighbors.set(id, new Set());
  for (const j of landNeighborIndexes[i]) {
    addBidirectionalNeighbor(neighbors, id, landFeatures[j].id);
  }
}

console.log("Deriving sea-sea neighbors via topology...");
const seaCollection = {
  type: "GeometryCollection",
  geometries: seaFeatures.map(({ feature }) => feature.geometry),
};
const seaTopo = topojsonServer.topology({ sea: seaCollection }, 1e5);
const seaNeighborIndexes = topojsonClient.neighbors(seaTopo.objects.sea.geometries);

for (let i = 0; i < seaFeatures.length; i++) {
  const id = seaFeatures[i].id;
  if (!neighbors.has(id)) neighbors.set(id, new Set());
  for (const j of seaNeighborIndexes[i]) {
    addBidirectionalNeighbor(neighbors, id, seaFeatures[j].id);
  }
}

console.log("Deriving land-sea neighbors via bbox + intersection...");
const landBboxes = landFeatures.map(({ feature }) => bbox(feature));
const seaBboxes = seaFeatures.map(({ feature }) => bbox(feature));

let intersectionChecks = 0;
let landSeaEdges = 0;
for (let li = 0; li < landFeatures.length; li++) {
  const lid = landFeatures[li].id;
  for (let si = 0; si < seaFeatures.length; si++) {
    if (!bboxOverlaps(landBboxes[li], seaBboxes[si])) continue;
    intersectionChecks++;
    try {
      if (booleanIntersects(landFeatures[li].feature, seaFeatures[si].feature)) {
        if (addBidirectionalNeighbor(neighbors, lid, seaFeatures[si].id)) {
          landSeaEdges++;
        }
      }
    } catch {
      // Skip degenerate geometry pairs.
    }
  }
  if ((li + 1) % 500 === 0) {
    console.log(`  processed ${li + 1}/${landFeatures.length} land features...`);
  }
}
console.log(`  ${intersectionChecks} intersection checks, ${landSeaEdges} land-sea edges`);

console.log("\nAnnotating sea GeoJSON with canonical province IDs...");
writeFileSync(SEA_PATH, JSON.stringify(seaGeo, null, 2), "utf-8");

console.log("Building provinces.json...");
const provinces = {};
let selfNeighborCount = 0;
let invalidRepresentativePoints = 0;

for (const { id, feature } of landFeatures) {
  const properties = feature.properties || {};
  const dedupedNeighbors = [...(neighbors.get(id) || [])].filter((neighborId) => neighborId !== id);
  selfNeighborCount += (neighbors.get(id)?.has(id) ? 1 : 0);
  const representativePoint = pointOnFeature(feature);
  const [x, y] = representativePoint.geometry.coordinates;
  provinces[id] = {
    name: properties.name || properties.name_en || id,
    type: "LAND",
    owner: normalizeOwner(properties.admin),
    neighbors: dedupedNeighbors.sort(),
    x,
    y,
  };
}

for (const { id, name, feature } of seaFeatures) {
  const dedupedNeighbors = [...(neighbors.get(id) || [])].filter((neighborId) => neighborId !== id);
  selfNeighborCount += (neighbors.get(id)?.has(id) ? 1 : 0);

  const representativePoint = pointOnFeature(feature);
  const [x, y] = SEA_POINT_OVERRIDES[id] || representativePoint.geometry.coordinates;
  if (!booleanIntersects(representativePoint, feature)) {
    invalidRepresentativePoints++;
  }

  provinces[id] = {
    name,
    type: "SEA",
    owner: null,
    neighbors: dedupedNeighbors.sort(),
    x,
    y,
  };
}

writeFileSync(OUT_PATH, JSON.stringify(provinces, null, 0), "utf-8");

const allIds = Object.keys(provinces);
const landIds = landFeatures.map(({ id }) => id);
const seaIds = seaFeatures.map(({ id }) => id);
const coastalLand = landIds.filter((id) => provinces[id].neighbors.some((neighborId) => neighborId.startsWith("sea-")));
const landlockedWithSeaNeighbors = landIds.filter((id) => {
  const province = provinces[id];
  return province.type === "LAND" && province.name && !province.name.toLowerCase().includes("island") && province.neighbors.some((neighborId) => neighborId.startsWith("sea-")) && province.neighbors.length === 1;
});
const orphanSeas = seaIds.filter((id) => !provinces[id].neighbors.some((neighborId) => !neighborId.startsWith("sea-")));
const seaWithoutCanonicalId = seaGeo.features.filter((feature) => !feature?.properties?.provinceId).length;

const avgLandNeighbors = landIds.reduce((sum, id) => sum + provinces[id].neighbors.length, 0) / landIds.length;
const components = connectedComponents(allIds, neighbors);

console.log("\n=== DIAGNOSTICS ===");
console.log(`Total provinces: ${allIds.length}`);
console.log(`Land provinces: ${landIds.length}`);
console.log(`Sea zones: ${seaIds.length}`);
console.log(`Average neighbors per land province: ${avgLandNeighbors.toFixed(2)}`);
console.log(`Coastal land provinces: ${coastalLand.length}`);
console.log(`Landlocked-looking provinces with sea neighbors: ${landlockedWithSeaNeighbors.length}`);
console.log(`Orphan sea zones: ${orphanSeas.length}`);
console.log(`Self-neighbor count removed: ${selfNeighborCount}`);
console.log(`Sea features missing canonical provinceId: ${seaWithoutCanonicalId}`);
console.log(`Representative points failing validation: ${invalidRepresentativePoints}`);
console.log(`Connected components: ${components.join(", ")}`);

if (orphanSeas.length > 0) {
  console.log(`WARNING orphan seas: ${orphanSeas.slice(0, 10).join(", ")}${orphanSeas.length > 10 ? "..." : ""}`);
}

console.log("\nDone.");
