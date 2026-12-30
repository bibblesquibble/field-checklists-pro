import type { AirspaceShelf, AirspaceSnapshot } from '../types/fieldChecklists';
import { httpGet } from './locationWeather';

export const FAA_ENDPOINTS = {
  classAirspace:
    'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/ArcGIS/rest/services/Class_Airspace/FeatureServer/0/query',
  laanc:
    'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/ArcGIS/rest/services/FAA_UAS_FacilityMap_Data/FeatureServer/0/query',
  sua:
    'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/ArcGIS/rest/services/Special_Use_Airspace/FeatureServer/0/query',
  nsufrPermanent:
    'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/ArcGIS/rest/services/DoD_Mar_13/FeatureServer/0/query',
  nsufrPartTime:
    'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/ArcGIS/rest/services/Part_Time_National_Security_UAS_Flight_Restrictions/FeatureServer/0/query',
  airports:
    'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/ArcGIS/rest/services/US_Airport/FeatureServer/0/query',
} as const;

export const LAANC_LINKS = {
  aloft: 'https://www.aloft.ai/laanc/',
  autopylot: 'https://www.autopylot.io/',
  dronezone: 'https://faadronezone-access.faa.gov/',
  tfrs: 'https://tfr.faa.gov/tfr2/list.html',
} as const;

export interface FaaFeature {
  attributes?: Record<string, unknown>;
  geometry?: {
    x?: number;
    y?: number;
  };
}

function getAttr(attrs: Record<string, unknown> | undefined, ...keys: string[]): unknown {
  if (!attrs) return undefined;
  for (const key of keys) {
    if (attrs[key] !== undefined && attrs[key] !== null) return attrs[key];
    const upper = key.toUpperCase();
    if (attrs[upper] !== undefined && attrs[upper] !== null) return attrs[upper];
    const lower = key.toLowerCase();
    if (attrs[lower] !== undefined && attrs[lower] !== null) return attrs[lower];
  }
  return undefined;
}

function toNumberOrNull(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'string' && val.trim().toUpperCase() === 'SFC') return 0;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function toDegrees(rad: number): number {
  return (rad * 180) / Math.PI;
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 3440.065; // Earth radius in nautical miles
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function initialBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const phi1 = toRadians(lat1);
  const phi2 = toRadians(lat2);
  const dLon = toRadians(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return (Math.round(toDegrees(Math.atan2(y, x))) + 360) % 360;
}

function normalizeClassCode(raw: unknown): string {
  const s = String(raw ?? '').trim().toUpperCase();
  if (s === 'B' || s === 'CLASS B') return 'B';
  if (s === 'C' || s === 'CLASS C') return 'C';
  if (s === 'D' || s === 'CLASS D') return 'D';
  if (s === 'E' || s === 'CLASS E') return 'E';
  if (s === 'G' || s === 'CLASS G') return 'G';
  return s;
}

const CLASS_PRIORITY: Record<string, number> = {
  B: 5,
  C: 4,
  D: 3,
  E: 2,
  G: 1,
};

export function classifyFaaAirspace(
  classFeats: FaaFeature[],
  laancFeats: FaaFeature[],
  suaFeats: FaaFeature[],
  nsufrFeats: FaaFeature[],
  airportFeats: FaaFeature[],
  lat: number,
  lon: number,
  plannedAglFt?: number | null,
  sourceStatus: Record<string, 'ok' | 'empty' | 'error'> = {},
): AirspaceSnapshot {
  const surfaceShelves: AirspaceShelf[] = [];
  const overlyingShelves: AirspaceShelf[] = [];

  for (const feat of classFeats ?? []) {
    const attrs = feat?.attributes;
    if (!attrs) continue;

    const localType = String(getAttr(attrs, 'LOCAL_TYPE', 'TYPE_CODE') ?? '').trim();
    if (localType.toUpperCase() === 'MODE C' || localType.toUpperCase().includes('MODE C')) {
      continue;
    }

    const cls = normalizeClassCode(getAttr(attrs, 'CLASS', 'AIRSPACE_CLASS'));
    if (!cls || !['B', 'C', 'D', 'E'].includes(cls)) continue;

    const name = String(getAttr(attrs, 'NAME', 'IDENT') ?? `Class ${cls}`).trim();
    const lowerVal = toNumberOrNull(getAttr(attrs, 'LOWER_VAL', 'LOWER_ALT'));
    const lowerCode = String(getAttr(attrs, 'LOWER_CODE', 'LOWER_UOM') ?? '')
      .trim()
      .toUpperCase();
    const upperVal = toNumberOrNull(getAttr(attrs, 'UPPER_VAL', 'UPPER_ALT'));

    // CRITICAL SURFACE LOGIC:
    // Surface 0-400 ft AGL ONLY when LOWER_VAL === 0 && LOWER_CODE === 'SFC'
    // OR LOWER_CODE === 'AGL' && LOWER_VAL <= 400.
    // Overlying shelves (e.g. Class B floor 3000 ft MSL/AGL) NEVER turn surface Class G into controlled!
    const isSurface0To400 =
      (lowerVal === 0 && lowerCode === 'SFC') ||
      (lowerCode === 'AGL' && lowerVal !== null && lowerVal <= 400);

    const shelf: AirspaceShelf = {
      cls,
      name,
      localType,
      lowerVal,
      lowerCode,
      upperVal,
      isSurface0To400,
    };

    if (isSurface0To400) {
      surfaceShelves.push(shelf);
    } else {
      overlyingShelves.push(shelf);
    }
  }

  let surfaceClassCode = 'G';
  for (const shelf of surfaceShelves) {
    const code = normalizeClassCode(shelf.cls);
    if ((CLASS_PRIORITY[code] ?? 0) > (CLASS_PRIORITY[surfaceClassCode] ?? 0)) {
      surfaceClassCode = code;
    }
  }

  let surfaceClass = `Class ${surfaceClassCode}`;

  // Parse UAS Facility Map (LAANC)
  let laancCeilingFt: number | null = null;
  let controllingAirportIcao = '';
  let controllingAirportName = '';
  let laancEnabled = false;

  for (const feat of laancFeats ?? []) {
    const attrs = feat?.attributes;
    if (!attrs) continue;

    const ceiling = toNumberOrNull(getAttr(attrs, 'CEILING', 'CEILING_FT', 'MAX_ALT'));
    if (ceiling !== null) {
      laancCeilingFt = laancCeilingFt === null ? ceiling : Math.min(laancCeilingFt, ceiling);
    }

    const icao = String(
      getAttr(attrs, 'APT1_ICAO', 'APT1_FAAID', 'ICAO_ID', 'IDENT') ?? '',
    ).trim();
    const aptName = String(getAttr(attrs, 'APT1_NAME', 'AIRPORT_NAME', 'NAME') ?? '').trim();
    if (icao && !controllingAirportIcao) controllingAirportIcao = icao;
    if (aptName && !controllingAirportName) controllingAirportName = aptName;

    const laancFlag = getAttr(attrs, 'APT1_LAANC', 'LAANC', 'LAANC_ENABLED');
    if (
      laancFlag === 1 ||
      laancFlag === true ||
      String(laancFlag ?? '').trim().toUpperCase() === 'Y' ||
      String(laancFlag ?? '').trim() === '1'
    ) {
      laancEnabled = true;
    }
  }

  // Parse Special Use Airspace (SUA)
  const specialUseAlerts: string[] = [];
  let hasRestrictedOrProhibitedSua = false;

  for (const feat of suaFeats ?? []) {
    const attrs = feat?.attributes;
    if (!attrs) continue;
    const name = String(getAttr(attrs, 'NAME', 'DESIGNATOR') ?? 'Special Use Airspace').trim();
    const typeCode = String(getAttr(attrs, 'TYPE_CODE', 'LOCAL_TYPE', 'TYPE') ?? '')
      .trim()
      .toUpperCase();
    const lowerVal = getAttr(attrs, 'LOWER_VAL');
    const upperVal = getAttr(attrs, 'UPPER_VAL');
    const altRange =
      lowerVal !== undefined || upperVal !== undefined
        ? ` (${lowerVal ?? 'SFC'}–${upperVal ?? 'UNL'})`
        : '';

    const isRestrictedOrProhibited =
      typeCode === 'R' ||
      typeCode === 'P' ||
      typeCode.includes('RESTRICTED') ||
      typeCode.includes('PROHIBITED') ||
      /^R-\d/i.test(name) ||
      /^P-\d/i.test(name);

    if (isRestrictedOrProhibited) {
      hasRestrictedOrProhibitedSua = true;
    }

    const label = `${typeCode ? `[${typeCode}] ` : ''}${name}${altRange}`;
    if (!specialUseAlerts.includes(label)) {
      specialUseAlerts.push(label);
    }
  }

  // Parse NSUFR (Permanent + Part-Time)
  const nsufrAlerts: string[] = [];
  for (const feat of nsufrFeats ?? []) {
    const attrs = feat?.attributes;
    if (!attrs) continue;
    const facility = String(
      getAttr(attrs, 'Base', 'BASE', 'FACILITY', 'SiteName', 'NAME', 'REASON') ??
        'National Security UAS Flight Restriction',
    ).trim();
    const branch = String(getAttr(attrs, 'Branch', 'BRANCH', 'AGENCY') ?? '').trim();
    const label = branch ? `${facility} (${branch})` : facility;
    if (!nsufrAlerts.includes(label)) {
      nsufrAlerts.push(label);
    }
  }

  // Parse Nearest Airport within 5 NM
  let nearestAirportIcao = '';
  let nearestAirportName = '';
  let nearestAirportDistNm: number | null = null;
  let nearestAirportBearingDeg: number | null = null;

  for (const feat of airportFeats ?? []) {
    const attrs = feat?.attributes;
    const geom = feat?.geometry;
    const aptLon =
      toNumberOrNull(geom?.x) ?? toNumberOrNull(getAttr(attrs, 'LONGITUDE', 'LON', 'X'));
    const aptLat =
      toNumberOrNull(geom?.y) ?? toNumberOrNull(getAttr(attrs, 'LATITUDE', 'LAT', 'Y'));

    if (aptLat === null || aptLon === null) continue;
    const dist = haversineNm(lat, lon, aptLat, aptLon);
    if (nearestAirportDistNm === null || dist < nearestAirportDistNm) {
      nearestAirportDistNm = Math.round(dist * 10) / 10;
      nearestAirportBearingDeg = initialBearingDeg(lat, lon, aptLat, aptLon);
      nearestAirportIcao = String(
        getAttr(attrs, 'ICAO_ID', 'IDENT', 'FAA_ID', 'LOCID') ?? '',
      ).trim();
      nearestAirportName = String(getAttr(attrs, 'NAME', 'FACILITY_NAME') ?? '').trim();
    }
  }

  const isSurfaceControlled = ['B', 'C', 'D', 'E'].includes(surfaceClassCode);
  const laancRequired = isSurfaceControlled || laancCeilingFt !== null;

  const validPlannedAgl =
    plannedAglFt !== undefined && plannedAglFt !== null && Number.isFinite(plannedAglFt)
      ? plannedAglFt
      : null;

  const exceedsLaancCeiling =
    validPlannedAgl !== null && laancCeilingFt !== null && validPlannedAgl > laancCeilingFt;

  if (nsufrAlerts.length > 0 && surfaceClassCode === 'G') {
    surfaceClass = 'Special/TFR';
  }

  // Verdict determination
  let verdict: 'GREEN' | 'AMBER' | 'RED' = 'GREEN';
  let verdictTitle = "MAX 400' AGL — NO LAANC NEEDED";

  if (
    nsufrAlerts.length > 0 ||
    hasRestrictedOrProhibitedSua ||
    laancCeilingFt === 0 ||
    exceedsLaancCeiling
  ) {
    verdict = 'RED';
    if (nsufrAlerts.length > 0) {
      verdictTitle = 'NO-FLY — NSUFR / NATIONAL SECURITY RESTRICTION';
    } else if (hasRestrictedOrProhibitedSua) {
      verdictTitle = 'NO-FLY — RESTRICTED / PROHIBITED AIRSPACE';
    } else if (laancCeilingFt === 0) {
      verdictTitle = "0' LAANC GRID — FURTHER COORDINATION REQUIRED";
    } else {
      verdictTitle = `PLANNED ${validPlannedAgl}' EXCEEDS ${laancCeilingFt}' LAANC CEILING`;
    }
  } else if (
    isSurfaceControlled ||
    (laancCeilingFt !== null && laancCeilingFt < 400) ||
    specialUseAlerts.length > 0
  ) {
    verdict = 'AMBER';
    if (laancCeilingFt !== null) {
      verdictTitle = `${surfaceClass.toUpperCase()} — LAANC REQUIRED (MAX ${laancCeilingFt}' AUTO)`;
    } else if (isSurfaceControlled) {
      verdictTitle = `${surfaceClass.toUpperCase()} SURFACE — LAANC / COA REQUIRED`;
    } else {
      verdictTitle = 'SPECIAL USE AIRSPACE NEARBY — VERIFY ACTIVE TIMES';
    }
  }

  return {
    fetchedAtIso: new Date().toISOString(),
    lat,
    lon,
    surfaceClass,
    verdict,
    verdictTitle,
    laancRequired,
    laancCeilingFt,
    controllingAirportIcao,
    controllingAirportName,
    laancEnabled,
    overlyingShelves,
    specialUseAlerts,
    nsufrAlerts,
    nearestAirportIcao,
    nearestAirportName,
    nearestAirportDistNm,
    nearestAirportBearingDeg,
    sourceStatus,
  };
}

async function queryArcGisLayer(
  baseUrl: string,
  lat: number,
  lon: number,
  distanceMeters?: number,
): Promise<{ features: FaaFeature[]; status: 'ok' | 'empty' | 'error' }> {
  const params = new URLSearchParams({
    geometry: `${lon},${lat}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: '*',
    returnGeometry: distanceMeters ? 'true' : 'false',
    f: 'json',
  });
  if (distanceMeters) {
    params.set('distance', String(distanceMeters));
    params.set('units', 'esriSRUnit_Meter');
    params.set('outSR', '4326');
  }

  try {
    const res = await httpGet(`${baseUrl}?${params.toString()}`, { timeoutMs: 10000 });
    if (res.status < 200 || res.status >= 300 || !res.data || typeof res.data !== 'object') {
      return { features: [], status: 'error' };
    }
    const payload = res.data as { features?: FaaFeature[]; error?: unknown };
    if (payload.error) {
      return { features: [], status: 'error' };
    }
    const features = Array.isArray(payload.features) ? payload.features : [];
    return { features, status: features.length > 0 ? 'ok' : 'empty' };
  } catch {
    return { features: [], status: 'error' };
  }
}

export async function fetchLiveAirspace(
  lat: number,
  lon: number,
  plannedAglFt?: number | null,
): Promise<AirspaceSnapshot> {
  const [classRes, laancRes, suaRes, nsufrPermRes, nsufrPartRes, airportRes] = await Promise.all([
    queryArcGisLayer(FAA_ENDPOINTS.classAirspace, lat, lon),
    queryArcGisLayer(FAA_ENDPOINTS.laanc, lat, lon),
    queryArcGisLayer(FAA_ENDPOINTS.sua, lat, lon),
    queryArcGisLayer(FAA_ENDPOINTS.nsufrPermanent, lat, lon),
    queryArcGisLayer(FAA_ENDPOINTS.nsufrPartTime, lat, lon),
    queryArcGisLayer(FAA_ENDPOINTS.airports, lat, lon, 9260), // 5 NM = 9260m
  ]);

  const sourceStatus: Record<string, 'ok' | 'empty' | 'error'> = {
    classAirspace: classRes.status,
    laanc: laancRes.status,
    sua: suaRes.status,
    nsufrPermanent: nsufrPermRes.status,
    nsufrPartTime: nsufrPartRes.status,
    airports: airportRes.status,
  };

  return classifyFaaAirspace(
    classRes.features,
    laancRes.features,
    suaRes.features,
    [...nsufrPermRes.features, ...nsufrPartRes.features],
    airportRes.features,
    lat,
    lon,
    plannedAglFt,
    sourceStatus,
  );
}

export function buildLaancHandoffText(
  snapshot: AirspaceSnapshot | null,
  details: {
    pilotInCommand?: string;
    faaRegNo?: string;
    uasModel?: string;
    projectNoDesc?: string;
    plannedAglFt?: string;
    date?: string;
    locationLabel?: string;
  } = {},
): string {
  const lines: string[] = ['=== UAS LAANC / AIRSPACE FLIGHT DATA ==='];
  if (details.date) lines.push(`Date: ${details.date}`);
  if (details.projectNoDesc) lines.push(`Project: ${details.projectNoDesc}`);
  if (details.locationLabel) lines.push(`Location: ${details.locationLabel}`);
  if (snapshot) {
    lines.push(`Coordinates: ${snapshot.lat.toFixed(5)}, ${snapshot.lon.toFixed(5)}`);
    lines.push(`Verdict: ${snapshot.verdict} — ${snapshot.verdictTitle}`);
    lines.push(`Surface Airspace: ${snapshot.surfaceClass}`);
    lines.push(
      `LAANC Auto-Ceiling: ${snapshot.laancCeilingFt !== null ? `${snapshot.laancCeilingFt} ft AGL` : 'Uncontrolled / N/A'}`,
    );
    if (snapshot.controllingAirportIcao || snapshot.controllingAirportName) {
      lines.push(
        `Controlling Airport: ${[snapshot.controllingAirportIcao, snapshot.controllingAirportName].filter(Boolean).join(' — ')}`,
      );
    }
    if (snapshot.nearestAirportIcao || snapshot.nearestAirportName) {
      const distStr =
        snapshot.nearestAirportDistNm !== null
          ? ` (${snapshot.nearestAirportDistNm} NM @ ${snapshot.nearestAirportBearingDeg ?? 0}°)`
          : '';
      lines.push(
        `Nearest Airport: ${[snapshot.nearestAirportIcao, snapshot.nearestAirportName].filter(Boolean).join(' — ')}${distStr}`,
      );
    }
    if (snapshot.overlyingShelves.length > 0) {
      const shelves = snapshot.overlyingShelves
        .map((s) => `Class ${s.cls} floor ${s.lowerVal ?? '?'} ${s.lowerCode}`)
        .join('; ');
      lines.push(`Overlying Shelves: ${shelves}`);
    }
    if (snapshot.nsufrAlerts.length > 0) {
      lines.push(`NSUFR Alerts: ${snapshot.nsufrAlerts.join('; ')}`);
    }
    if (snapshot.specialUseAlerts.length > 0) {
      lines.push(`Special Use Airspace: ${snapshot.specialUseAlerts.join('; ')}`);
    }
  }
  if (details.plannedAglFt) lines.push(`Planned Altitude: ${details.plannedAglFt} ft AGL`);
  if (details.pilotInCommand) lines.push(`PIC: ${details.pilotInCommand}`);
  if (details.faaRegNo) lines.push(`FAA Reg / Cert: ${details.faaRegNo}`);
  if (details.uasModel) lines.push(`Aircraft: ${details.uasModel}`);
  return lines.join('\n');
}
