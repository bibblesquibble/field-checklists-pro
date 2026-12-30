import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { httpGet, reverseGeocodeLocation } from './locationWeather';

declare global {
  interface Window {
    __FCP_RECEIVE_SHARE__?: (rawText: string) => void;
    __FCP_PENDING_SHARES__?: string[];
  }
}

export interface ExtractedCoords {
  lat: number;
  lon: number;
  label?: string;
}

export interface ParsedShareResult {
  lat: number | null;
  lon: number | null;
  label: string;
  source: 'google-maps' | 'geo-uri' | 'dd' | 'dms' | 'short-url' | 'none';
  shortUrl?: string;
  rawText?: string;
}

export interface ResolvedShareLocation {
  lat: number;
  lon: number;
  label: string;
}

function isValidLatLon(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180 &&
    !(lat === 0 && lon === 0)
  );
}

function parseDmsPart(deg: string, min: string, sec: string, hemi: string): number {
  const d = Number(deg);
  const m = Number(min || 0);
  const s = Number(sec || 0);
  const dec = d + m / 60 + s / 3600;
  const h = hemi.toUpperCase();
  return h === 'S' || h === 'W' ? -dec : dec;
}

function extractDmsCoords(input: string): ExtractedCoords | null {
  const dmsRegex =
    /(\d{1,3})\s*[°d]\s*(\d{1,2})\s*['’′m]\s*(\d{1,2}(?:\.\d+)?)\s*(?:["”″s])?\s*([NS])[\s,;+]+(\d{1,3})\s*[°d]\s*(\d{1,2})\s*['’′m]\s*(\d{1,2}(?:\.\d+)?)\s*(?:["”″s])?\s*([EW])/i;
  const match = input.match(dmsRegex);
  if (!match) return null;
  const lat = parseDmsPart(match[1], match[2], match[3], match[4]);
  const lon = parseDmsPart(match[5], match[6], match[7], match[8]);
  if (!isValidLatLon(lat, lon)) return null;
  return { lat, lon };
}

function extractDdCoords(input: string): ExtractedCoords | null {
  // Handle optional cardinal suffixes like "41.8781 N, 87.6298 W"
  const hemiRegex =
    /(?:^|[^\d.-])(\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])[\s,;+]+(\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])(?:$|[^\d])/i;
  const hemiMatch = input.match(hemiRegex);
  if (hemiMatch) {
    let lat = Number(hemiMatch[1]);
    let lon = Number(hemiMatch[3]);
    if (hemiMatch[2].toUpperCase() === 'S') lat = -lat;
    if (hemiMatch[4].toUpperCase() === 'W') lon = -lon;
    if (isValidLatLon(lat, lon)) return { lat, lon };
  }

  // Standard signed decimal degrees "41.8781, -87.6298"
  const ddRegex =
    /(?:^|[^\d.-])(-?\d{1,2}\.\d{3,})[\s,;+]+(-?\d{1,3}\.\d{3,})(?:$|[^\d])/;
  const ddMatch = input.match(ddRegex);
  if (ddMatch) {
    const lat = Number(ddMatch[1]);
    const lon = Number(ddMatch[2]);
    if (isValidLatLon(lat, lon)) return { lat, lon };
  }

  // Fallback for shorter decimals like "41.88, -87.63"
  const shortDdRegex =
    /(?:^|[^\d.-])(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)(?:$|[^\d])/;
  const shortMatch = input.match(shortDdRegex);
  if (shortMatch) {
    const lat = Number(shortMatch[1]);
    const lon = Number(shortMatch[2]);
    if (isValidLatLon(lat, lon)) return { lat, lon };
  }

  return null;
}

function tryDecode(str: string): string {
  try {
    return decodeURIComponent(str.replace(/\+/g, ' '));
  } catch {
    return str;
  }
}

export function extractCoordsFromGoogleMapsUrl(rawUrl: string): ExtractedCoords | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  let decodedUrl = rawUrl;
  try {
    decodedUrl = decodeURIComponent(rawUrl);
  } catch {
    decodedUrl = rawUrl;
  }

  // Extract optional place label from /place/<Label>/...
  let placeLabel: string | undefined;
  const placeNameMatch = rawUrl.match(/\/place\/([^/@?]+)/i);
  if (placeNameMatch && placeNameMatch[1]) {
    const candidate = tryDecode(placeNameMatch[1]).trim();
    if (candidate && !extractDdCoords(candidate) && !extractDmsCoords(candidate)) {
      placeLabel = candidate;
    }
  }

  // Priority 1: !3d<lat>!4d<lon> (LAST match in URL strictly beats @lat,lon!)
  const bangRegex = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g;
  let lastBang: ExtractedCoords | null = null;
  let m: RegExpExecArray | null;
  while ((m = bangRegex.exec(decodedUrl)) !== null) {
    const lat = Number(m[1]);
    const lon = Number(m[2]);
    if (isValidLatLon(lat, lon)) {
      lastBang = { lat, lon, label: placeLabel };
    }
  }
  if (lastBang) return lastBang;

  // Priority 2: Query params ?q=, ?query=, ?ll=, ?center=, ?destination=
  try {
    const parsedUrl = new URL(rawUrl);
    const paramNames = ['q', 'query', 'll', 'center', 'destination', 'daddr', 'sll'];
    for (const key of paramNames) {
      const val = parsedUrl.searchParams.get(key);
      if (!val) continue;
      const cleaned = val.replace(/^loc:/i, '').trim();
      const labelMatch = cleaned.match(/\(([^)]+)\)/);
      const coords = extractDmsCoords(cleaned) ?? extractDdCoords(cleaned);
      if (coords) {
        return {
          ...coords,
          label: labelMatch?.[1]?.trim() || placeLabel,
        };
      }
    }
  } catch {
    // Non-standard URL string; check regex query params directly
    const qParamRegex = /[?&](?:q|query|ll|center|destination)=([^&#]+)/gi;
    let qm: RegExpExecArray | null;
    while ((qm = qParamRegex.exec(rawUrl)) !== null) {
      const val = tryDecode(qm[1]).replace(/^loc:/i, '').trim();
      const coords = extractDmsCoords(val) ?? extractDdCoords(val);
      if (coords) return { ...coords, label: placeLabel };
    }
  }

  // Priority 3: /place/<coords>
  if (placeNameMatch && placeNameMatch[1]) {
    const placeStr = tryDecode(placeNameMatch[1]);
    const placeCoords = extractDmsCoords(placeStr) ?? extractDdCoords(placeStr);
    if (placeCoords) return placeCoords;
  }

  // Priority 4: @<lat>,<lon>
  const atRegex = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:[,/z]|$)/i;
  const atMatch = decodedUrl.match(atRegex);
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lon = Number(atMatch[2]);
    if (isValidLatLon(lat, lon)) {
      return { lat, lon, label: placeLabel };
    }
  }

  return null;
}

export function parseShareText(text: string): ParsedShareResult {
  if (!text || typeof text !== 'string') {
    return { lat: null, lon: null, label: '', source: 'none' };
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return { lat: null, lon: null, label: '', source: 'none' };
  }

  // 1. Check for http(s) URL inside shared text
  const urlMatch = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
  if (urlMatch) {
    const url = urlMatch[0].replace(/[),.;]+$/, '');

    // Short Google Maps links need expansion via httpGet
    if (/^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/maps)\//i.test(url)) {
      return {
        lat: null,
        lon: null,
        label: '',
        source: 'short-url',
        shortUrl: url,
        rawText: trimmed,
      };
    }

    const fromUrl = extractCoordsFromGoogleMapsUrl(url);
    if (fromUrl) {
      return {
        lat: fromUrl.lat,
        lon: fromUrl.lon,
        label: fromUrl.label || `${fromUrl.lat.toFixed(5)}, ${fromUrl.lon.toFixed(5)}`,
        source: 'google-maps',
      };
    }
  }

  // 2. geo: URI (e.g. geo:41.8781,-87.6298?q=41.8781,-87.6298(Site))
  const geoMatch = trimmed.match(/geo:([^\s]+)/i);
  if (geoMatch) {
    const geoBody = geoMatch[1];
    const [coordPart, queryPart] = geoBody.split('?');
    let label = '';
    if (queryPart) {
      const qParams = new URLSearchParams(queryPart);
      const qVal = qParams.get('q') || '';
      const parenMatch = qVal.match(/\(([^)]+)\)/);
      if (parenMatch) label = parenMatch[1].trim();
      const qCoords = extractDmsCoords(qVal) ?? extractDdCoords(qVal);
      if (qCoords) {
        return {
          lat: qCoords.lat,
          lon: qCoords.lon,
          label: label || `${qCoords.lat.toFixed(5)}, ${qCoords.lon.toFixed(5)}`,
          source: 'geo-uri',
        };
      }
    }
    const baseCoords = extractDdCoords(coordPart);
    if (baseCoords) {
      return {
        lat: baseCoords.lat,
        lon: baseCoords.lon,
        label: label || `${baseCoords.lat.toFixed(5)}, ${baseCoords.lon.toFixed(5)}`,
        source: 'geo-uri',
      };
    }
  }

  // 3. Decimal degrees
  const dd = extractDdCoords(trimmed);
  if (dd) {
    return {
      lat: dd.lat,
      lon: dd.lon,
      label: `${dd.lat.toFixed(5)}, ${dd.lon.toFixed(5)}`,
      source: 'dd',
    };
  }

  // 4. DMS
  const dms = extractDmsCoords(trimmed);
  if (dms) {
    return {
      lat: dms.lat,
      lon: dms.lon,
      label: `${dms.lat.toFixed(5)}, ${dms.lon.toFixed(5)}`,
      source: 'dms',
    };
  }

  return { lat: null, lon: null, label: '', source: 'none' };
}

export async function resolveSharedLocation(
  rawText: string,
): Promise<ResolvedShareLocation | null> {
  const parsed = parseShareText(rawText);
  if (parsed.source === 'none') return null;

  let lat: number | null = parsed.lat;
  let lon: number | null = parsed.lon;
  let label = parsed.label;

  if (parsed.source === 'short-url' && parsed.shortUrl) {
    try {
      const res = await httpGet(parsed.shortUrl, {
        timeoutMs: 10000,
        responseType: 'text',
      });
      // First check the expanded final URL
      let extracted = extractCoordsFromGoogleMapsUrl(res.url);

      // Next inspect response HTML for canonical/meta/maps links or !3d...!4d...
      if (!extracted && res.text) {
        const embeddedUrlMatch = res.text.match(
          /https:\/\/(?:www\.)?google\.com\/maps\/[^"'\s<>\\]+/i,
        );
        if (embeddedUrlMatch) {
          extracted = extractCoordsFromGoogleMapsUrl(
            embeddedUrlMatch[0].replace(/\\u0026/g, '&').replace(/&amp;/g, '&'),
          );
        }
        if (!extracted) {
          extracted = extractCoordsFromGoogleMapsUrl(res.text);
        }
      }

      if (extracted) {
        lat = extracted.lat;
        lon = extracted.lon;
        label = extracted.label || '';
      }
    } catch {
      return null;
    }
  }

  if (lat === null || lon === null) return null;

  const isCoordOnlyLabel =
    !label || /^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/.test(label.trim());

  if (isCoordOnlyLabel) {
    try {
      label = await reverseGeocodeLocation(lat, lon);
    } catch {
      label = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    }
  }

  return { lat, lon, label };
}

export function initShareIntentListener(
  onShareText: (rawText: string) => void,
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const dispatch = (rawText: string) => {
    if (typeof rawText === 'string' && rawText.trim()) {
      onShareText(rawText.trim());
    }
  };

  window.__FCP_RECEIVE_SHARE__ = dispatch;

  // Drain any shares queued by Android MainActivity before React mounted
  if (Array.isArray(window.__FCP_PENDING_SHARES__) && window.__FCP_PENDING_SHARES__.length > 0) {
    const queued = [...window.__FCP_PENDING_SHARES__];
    window.__FCP_PENDING_SHARES__ = [];
    for (const item of queued) {
      dispatch(item);
    }
  }

  let capHandle: { remove: () => Promise<void> } | null = null;
  if (Capacitor.isNativePlatform()) {
    CapacitorApp.addListener('appUrlOpen', (event) => {
      if (event?.url) {
        dispatch(event.url);
      }
    })
      .then((handle) => {
        capHandle = handle;
      })
      .catch(() => {
        // Ignore listener registration errors in non-native environments
      });
  }

  return () => {
    if (window.__FCP_RECEIVE_SHARE__ === dispatch) {
      delete window.__FCP_RECEIVE_SHARE__;
    }
    if (capHandle) {
      capHandle.remove().catch(() => {});
    }
  };
}
