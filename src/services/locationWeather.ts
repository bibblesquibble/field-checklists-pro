import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import type { WeatherSnapshot } from '../types/fieldChecklists';

export interface HttpGetOptions {
  timeoutMs?: number;
  headers?: Record<string, string>;
  responseType?: 'json' | 'text';
}

export interface HttpGetResult {
  status: number;
  url: string;
  data: unknown;
  text: string;
}

export interface AcquiredLocation {
  lat: number;
  lon: number;
  accuracyM: number | null;
}

export interface FormattedUasWeather {
  weatherWind: string;
  weatherTemp: string;
  weatherPrecip: string;
  weatherForecastLt15: string;
}

export interface SeasonalBriefFlags {
  heat: boolean;
  cold: boolean;
  slipsTripsFalls: boolean;
  highWind: boolean;
  flags: string[];
  summaryNote: string;
  suggestedRiskLevel: 'LOW' | 'MED';
}

export function getLocalDateYmd(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalTimeHm(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatLocalTime12(input: Date | string = new Date()): string {
  let hours: number;
  let minutes: number;

  if (typeof input === 'string') {
    const hmMatch = input.match(/(?:T|\s|^)(\d{1,2}):(\d{2})/);
    if (hmMatch) {
      hours = Number(hmMatch[1]);
      minutes = Number(hmMatch[2]);
    } else {
      const parsed = new Date(input);
      if (Number.isNaN(parsed.getTime())) return input;
      hours = parsed.getHours();
      minutes = parsed.getMinutes();
    }
  } else {
    hours = input.getHours();
    minutes = input.getMinutes();
  }

  const period = hours >= 12 ? 'PM' : 'AM';
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${h12}:${String(minutes).padStart(2, '0')} ${period}`;
}

export function formatUsDate(isoOrRaw: string | null | undefined): string {
  if (!isoOrRaw) return '';
  const trimmed = isoOrRaw.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoOrRaw;
  return `${match[2]}/${match[3]}/${match[1]}`;
}

export function formatLocalTimestamp(date: Date = new Date()): string {
  return `${formatUsDate(getLocalDateYmd(date))} ${formatLocalTime12(date)}`;
}

function addMinutesToIsoLocalTime(isoLocal: string | null | undefined, addMinutes: number): string | null {
  if (!isoLocal) return null;
  const match = isoLocal.match(/(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return null;
  const d = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    0,
    0,
  );
  d.setMinutes(d.getMinutes() + addMinutes);
  return formatLocalTime12(d);
}

export function describeWmoWeatherCode(code: number | null): string {
  if (code === null || Number.isNaN(code)) return 'Unknown';
  if (code === 0) return 'Clear';
  if (code === 1) return 'Mainly Clear';
  if (code === 2) return 'Partly Cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 67) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Rain Showers';
  if (code >= 85 && code <= 86) return 'Snow Showers';
  if (code >= 95 && code <= 99) return 'Thunderstorm';
  return 'Mixed Conditions';
}

export async function httpGet(url: string, options: HttpGetOptions = {}): Promise<HttpGetResult> {
  const timeoutMs = options.timeoutMs ?? 12000;
  const headers = options.headers ?? {};

  if (Capacitor.isNativePlatform()) {
    const response = await CapacitorHttp.get({
      url,
      headers,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
      responseType: options.responseType === 'text' ? 'text' : 'json',
    });

    const rawData = response.data;
    let text = '';
    let data: unknown = rawData;

    if (typeof rawData === 'string') {
      text = rawData;
      if (options.responseType !== 'text') {
        try {
          data = JSON.parse(rawData);
        } catch {
          data = rawData;
        }
      }
    } else if (rawData !== undefined && rawData !== null) {
      try {
        text = JSON.stringify(rawData);
      } catch {
        text = String(rawData);
      }
    }

    return {
      status: response.status,
      url: response.url || url,
      data,
      text,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
      redirect: 'follow',
    });
    const text = await res.text();
    let data: unknown = text;
    if (options.responseType !== 'text') {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    return {
      status: res.status,
      url: res.url || url,
      data,
      text,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function acquireDeviceLocation(timeoutMs = 12000): Promise<AcquiredLocation> {
  if (Capacitor.isNativePlatform()) {
    try {
      const perms = await Geolocation.checkPermissions();
      if (perms.location !== 'granted' && perms.coarseLocation !== 'granted') {
        await Geolocation.requestPermissions();
      }
    } catch {
      // Proceed to getCurrentPosition which surfaces permission error if denied.
    }

    const pos = await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: timeoutMs,
      maximumAge: 30000,
    });
    return {
      lat: pos.coords.latitude,
      lon: pos.coords.longitude,
      accuracyM: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
    };
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Device geolocation is unavailable in this browser.');
  }

  return new Promise<AcquiredLocation>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracyM: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
        });
      },
      (err) => {
        reject(new Error(err.message || 'Unable to acquire GPS location.'));
      },
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 30000,
      },
    );
  });
}

function formatNominatimAddress(data: Record<string, unknown>): string | null {
  const addr = data.address as Record<string, string> | undefined;
  if (addr) {
    const street = [addr.house_number, addr.road].filter(Boolean).join(' ').trim();
    const city = addr.city || addr.town || addr.village || addr.hamlet || addr.county || '';
    const state = addr.state || '';
    const parts = [street || addr.suburb || addr.neighbourhood, city, state].filter(Boolean);
    if (parts.length > 0) return parts.join(', ');
  }
  if (typeof data.display_name === 'string' && data.display_name.trim()) {
    return data.display_name.split(',').slice(0, 3).map((s) => s.trim()).join(', ');
  }
  return null;
}

function formatPhotonAddress(data: Record<string, unknown>): string | null {
  const features = data.features as Array<{ properties?: Record<string, string> }> | undefined;
  const props = features?.[0]?.properties;
  if (!props) return null;
  const street = [props.housenumber, props.street].filter(Boolean).join(' ').trim();
  const lead = street || props.name || props.locality || '';
  const city = props.city || props.county || props.district || '';
  const state = props.state || '';
  const parts = [lead, city, state].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : null;
}

function formatArcGisAddress(data: Record<string, unknown>): string | null {
  const addr = data.address as Record<string, string> | undefined;
  if (!addr) return null;
  if (addr.Match_addr) return addr.Match_addr;
  const parts = [addr.Address, addr.City, addr.Region].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : null;
}

export async function reverseGeocodeLocation(lat: number, lon: number): Promise<string> {
  const fallback = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  const isNative = Capacitor.isNativePlatform();

  const tryNominatim = async (): Promise<string | null> => {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
    const res = await httpGet(url, {
      timeoutMs: 6500,
      headers: isNative ? { 'User-Agent': 'FieldChecklistsPro/1.0' } : undefined,
    });
    if (res.status >= 200 && res.status < 300 && res.data && typeof res.data === 'object') {
      return formatNominatimAddress(res.data as Record<string, unknown>);
    }
    return null;
  };

  const tryPhoton = async (): Promise<string | null> => {
    const url = `https://photon.komoot.io/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
    const res = await httpGet(url, { timeoutMs: 6500 });
    if (res.status >= 200 && res.status < 300 && res.data && typeof res.data === 'object') {
      return formatPhotonAddress(res.data as Record<string, unknown>);
    }
    return null;
  };

  const tryArcGis = async (): Promise<string | null> => {
    const url = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?location=${encodeURIComponent(lon)},${encodeURIComponent(lat)}&f=json`;
    const res = await httpGet(url, { timeoutMs: 6500 });
    if (res.status >= 200 && res.status < 300 && res.data && typeof res.data === 'object') {
      return formatArcGisAddress(res.data as Record<string, unknown>);
    }
    return null;
  };

  const providers = isNative
    ? [tryNominatim, tryPhoton, tryArcGis]
    : [tryPhoton, tryArcGis, tryNominatim];

  for (const provider of providers) {
    try {
      const label = await provider();
      if (label && label.trim()) {
        return label.trim();
      }
    } catch {
      // Continue to next geocoder fallback
    }
  }

  return fallback;
}

function toFiniteNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export async function fetchLiveWeather(
  lat: number,
  lon: number,
  targetDateYmd: string = getLocalDateYmd(),
): Promise<WeatherSnapshot> {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    start_date: targetDateYmd,
    end_date: targetDateYmd,
    current: 'temperature_2m,wind_speed_10m,wind_gusts_10m,weather_code,precipitation,cloud_cover',
    hourly:
      'temperature_2m,precipitation_probability,precipitation,wind_speed_10m,wind_gusts_10m,visibility,cloud_cover,weather_code',
    daily: 'sunrise,sunset,precipitation_probability_max',
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    timezone: 'auto',
  });

  const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
  const res = await httpGet(url, { timeoutMs: 10000 });
  if (res.status < 200 || res.status >= 300 || !res.data || typeof res.data !== 'object') {
    throw new Error(`Open-Meteo weather request failed (HTTP ${res.status})`);
  }

  const payload = res.data as {
    current?: Record<string, unknown>;
    hourly?: Record<string, unknown[]>;
    daily?: Record<string, unknown[]>;
  };

  const current = payload.current ?? {};
  const hourly = payload.hourly ?? {};
  const daily = payload.daily ?? {};

  const hourlyTimes = (hourly.time as string[] | undefined) ?? [];
  const nowHour = new Date().getHours();
  const targetPrefix = `${targetDateYmd}T${String(nowHour).padStart(2, '0')}`;
  let hourIdx = hourlyTimes.findIndex((t) => typeof t === 'string' && t.startsWith(targetPrefix));
  if (hourIdx < 0) {
    hourIdx = Math.min(nowHour, Math.max(0, hourlyTimes.length - 1));
  }

  const getHourlyNum = (key: string, idx: number): number | null => {
    const arr = hourly[key];
    if (!Array.isArray(arr) || idx < 0 || idx >= arr.length) return null;
    return toFiniteNumber(arr[idx]);
  };

  const tempF = toFiniteNumber(current.temperature_2m) ?? getHourlyNum('temperature_2m', hourIdx);
  const windSpeedMph = toFiniteNumber(current.wind_speed_10m) ?? getHourlyNum('wind_speed_10m', hourIdx);
  const windGustMph = toFiniteNumber(current.wind_gusts_10m) ?? getHourlyNum('wind_gusts_10m', hourIdx);
  const weatherCode = toFiniteNumber(current.weather_code) ?? getHourlyNum('weather_code', hourIdx);
  const cloudCoverPct = toFiniteNumber(current.cloud_cover) ?? getHourlyNum('cloud_cover', hourIdx);
  const precipRateInHr = toFiniteNumber(current.precipitation) ?? getHourlyNum('precipitation', hourIdx);

  const hourlyPrecipProb = getHourlyNum('precipitation_probability', hourIdx);
  const dailyPrecipMax = Array.isArray(daily.precipitation_probability_max)
    ? toFiniteNumber(daily.precipitation_probability_max[0])
    : null;
  const precipProbPct = hourlyPrecipProb ?? dailyPrecipMax;

  // Open-Meteo visibility is in meters; convert to statute miles.
  const visMeters = getHourlyNum('visibility', hourIdx);
  const visibilityMi =
    visMeters !== null ? Math.round((visMeters / 1609.344) * 10) / 10 : null;

  // Compute max 3-hour wind forecast from current hour forward
  let max3HrWind: number | null = null;
  for (let offset = 0; offset <= 3; offset += 1) {
    const w = getHourlyNum('wind_speed_10m', hourIdx + offset);
    if (w !== null) {
      max3HrWind = max3HrWind === null ? w : Math.max(max3HrWind, w);
    }
  }
  const wind3HrForecastMph =
    max3HrWind !== null ? Math.round(max3HrWind) : windSpeedMph !== null ? Math.round(windSpeedMph) : null;

  const sunriseIso = Array.isArray(daily.sunrise) ? String(daily.sunrise[0] ?? '') : '';
  const sunsetIso = Array.isArray(daily.sunset) ? String(daily.sunset[0] ?? '') : '';

  const sunriseLocal = sunriseIso ? formatLocalTime12(sunriseIso) : null;
  const sunsetLocal = sunsetIso ? formatLocalTime12(sunsetIso) : null;
  const civilTwilightEndLocal = addMinutesToIsoLocalTime(sunsetIso, 28);

  return {
    fetchedAtIso: new Date().toISOString(),
    targetDate: targetDateYmd,
    tempF: tempF !== null ? Math.round(tempF) : null,
    skyCondition: describeWmoWeatherCode(weatherCode),
    weatherCode,
    precipProbPct: precipProbPct !== null ? Math.round(precipProbPct) : null,
    precipRateInHr: precipRateInHr !== null ? Math.round(precipRateInHr * 100) / 100 : null,
    windSpeedMph: windSpeedMph !== null ? Math.round(windSpeedMph) : null,
    windGustMph: windGustMph !== null ? Math.round(windGustMph) : null,
    wind3HrForecastMph,
    visibilityMi,
    cloudCoverPct: cloudCoverPct !== null ? Math.round(cloudCoverPct) : null,
    sunriseLocal,
    sunsetLocal,
    civilTwilightEndLocal,
    source: 'open-meteo',
  };
}

export function formatUasWeatherFields(weather: WeatherSnapshot | null): FormattedUasWeather {
  if (!weather) {
    return {
      weatherWind: '',
      weatherTemp: '',
      weatherPrecip: '',
      weatherForecastLt15: '',
    };
  }

  let weatherWind = '';
  if (weather.windSpeedMph !== null) {
    weatherWind =
      weather.windGustMph !== null && weather.windGustMph > weather.windSpeedMph + 2
        ? `${weather.windSpeedMph} mph (G${weather.windGustMph})`
        : `${weather.windSpeedMph} mph`;
  }

  const weatherTemp = weather.tempF !== null ? `${weather.tempF}°F` : '';

  let weatherPrecip = '';
  if (weather.precipProbPct !== null || weather.precipRateInHr !== null) {
    const probPart = weather.precipProbPct !== null ? `${weather.precipProbPct}%` : '--%';
    const ratePart =
      weather.precipRateInHr !== null && weather.precipRateInHr > 0
        ? ` (${weather.precipRateInHr.toFixed(2)} in/hr)`
        : ' (Dry)';
    weatherPrecip = `${probPart}${ratePart}`;
  }

  let weatherForecastLt15 = '';
  if (weather.wind3HrForecastMph !== null) {
    weatherForecastLt15 =
      weather.wind3HrForecastMph < 15
        ? `${weather.wind3HrForecastMph} mph (<15 YES)`
        : `${weather.wind3HrForecastMph} mph (>=15 CAUTION)`;
  }

  return {
    weatherWind,
    weatherTemp,
    weatherPrecip,
    weatherForecastLt15,
  };
}

export function deriveSeasonalBriefFlags(weather: WeatherSnapshot | null): SeasonalBriefFlags {
  if (!weather) {
    return {
      heat: false,
      cold: false,
      slipsTripsFalls: false,
      highWind: false,
      flags: [],
      summaryNote: '',
      suggestedRiskLevel: 'LOW',
    };
  }

  const heat = weather.tempF !== null && weather.tempF >= 85;
  const cold = weather.tempF !== null && weather.tempF <= 35;
  const hasPrecip =
    (weather.precipRateInHr !== null && weather.precipRateInHr > 0) ||
    (weather.precipProbPct !== null && weather.precipProbPct >= 35);
  const slipsTripsFalls = hasPrecip || cold;
  const highWind =
    (weather.windSpeedMph !== null && weather.windSpeedMph >= 20) ||
    (weather.windGustMph !== null && weather.windGustMph >= 25);

  const flags: string[] = [];
  if (heat) flags.push('Heat / Sun Exposure');
  if (cold) flags.push('Cold / Wind Chill');
  if (slipsTripsFalls) flags.push('Slips / Trips / Falls');
  if (highWind) flags.push('High Winds');
  if (weather.weatherCode !== null && weather.weatherCode >= 95) {
    flags.push('Lightning / Storms');
  }
  if (weather.visibilityMi !== null && weather.visibilityMi < 3) {
    flags.push('Low Visibility / Glare');
  }

  const noteParts: string[] = [];
  if (weather.tempF !== null) noteParts.push(`${weather.tempF}°F ${weather.skyCondition}`);
  if (weather.windSpeedMph !== null) {
    noteParts.push(
      weather.windGustMph !== null && weather.windGustMph > weather.windSpeedMph
        ? `Wind ${weather.windSpeedMph}G${weather.windGustMph} mph`
        : `Wind ${weather.windSpeedMph} mph`,
    );
  }
  if (weather.precipProbPct !== null) noteParts.push(`Precip ${weather.precipProbPct}%`);
  if (heat) noteParts.push('HYDRATE & TAKE SHADE BREAKS');
  if (cold) noteParts.push('COLD WEATHER GEAR / WATCH FOR ICE');
  if (slipsTripsFalls) noteParts.push('WATCH FOOTING / SLIPS, TRIPS & FALLS');
  if (highWind) noteParts.push('HIGH WIND — SECURE GEAR & WATCH OVERHEAD');

  return {
    heat,
    cold,
    slipsTripsFalls,
    highWind,
    flags,
    summaryNote: noteParts.join(' · '),
    suggestedRiskLevel: flags.length > 0 ? 'MED' : 'LOW',
  };
}
