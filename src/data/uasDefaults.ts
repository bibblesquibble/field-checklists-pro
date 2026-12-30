import type {
  AircraftOption,
  DeviceContext,
  DroneFleetEntry,
  FlightModeOption,
  MissionPurposeOption,
  ProfileSettings,
  UasChecklistRow,
  UasPreflightData,
  WeatherSnapshot,
} from '../types/fieldChecklists';

export const AIRCRAFT_OPTIONS: AircraftOption[] = [
  'DJI M300 RTK',
  'Parrot Anafi UKR',
  'DJI Phantom',
  'Other',
];

export const PURPOSE_OPTIONS: MissionPurposeOption[] = [
  'Construction',
  'Marketing',
  'Topo/Photogrammetry',
  'Topo/LiDAR',
  'Other',
];

export const FLIGHT_MODE_OPTIONS: FlightModeOption[] = [
  'DJI Pilot',
  'DJI Go',
  'eMotion',
  'Litchi',
  'FreeFlight',
  'Other',
];

export const DEFAULT_DRONE_FLEET: DroneFleetEntry[] = [
  {
    id: 'drone-m300-rtk',
    name: 'DJI M300 RTK',
    airframeType: 'ROTARY',
    defaultFlightMode: 'DJI Pilot',
    remoteIdMode: 'BUILT_IN',
    removablePayloadLanyard: true,
    defaultFaaRegNo: '',
    defaultRthFt: '250',
  },
  {
    id: 'drone-anafi-ukr',
    name: 'Parrot Anafi UKR',
    airframeType: 'ROTARY',
    defaultFlightMode: 'FreeFlight',
    remoteIdMode: 'BUILT_IN',
    removablePayloadLanyard: false,
    defaultFaaRegNo: '',
    defaultRthFt: '200',
  },
  {
    id: 'drone-phantom',
    name: 'DJI Phantom',
    airframeType: 'ROTARY',
    defaultFlightMode: 'DJI Go',
    remoteIdMode: 'EXTERNAL_BEACON',
    removablePayloadLanyard: false,
    defaultFaaRegNo: '',
    defaultRthFt: '200',
  },
];

function getLocalDateYmdInternal(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatLocalTime12Internal(hmOrDate?: string | Date): string {
  if (typeof hmOrDate === 'string' && /^\d{1,2}:\d{2}/.test(hmOrDate.trim())) {
    const [hStr, mStr] = hmOrDate.trim().split(':');
    const h24 = Number(hStr);
    const min = Number(mStr);
    if (!Number.isNaN(h24) && !Number.isNaN(min)) {
      const suffix = h24 >= 12 ? 'PM' : 'AM';
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      return `${h12}:${String(min).padStart(2, '0')} ${suffix}`;
    }
  }
  const d = hmOrDate instanceof Date ? hmOrDate : new Date();
  const h24 = d.getHours();
  const min = d.getMinutes();
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(min).padStart(2, '0')} ${suffix}`;
}

function formatWeatherSnapshotDefaults(weather: WeatherSnapshot): {
  weatherWind: string;
  weatherTemp: string;
  weatherPrecip: string;
  weatherForecastLt15: string;
} {
  const windParts: string[] = [];
  if (weather.windSpeedMph != null) {
    windParts.push(`${Math.round(weather.windSpeedMph)} mph`);
  }
  if (weather.windGustMph != null && weather.windGustMph > (weather.windSpeedMph ?? 0)) {
    windParts.push(`G${Math.round(weather.windGustMph)}`);
  }

  const weatherTemp =
    weather.tempF != null ? `${Math.round(weather.tempF)}°F` : '';

  const precipParts: string[] = [];
  if (weather.precipProbPct != null) {
    precipParts.push(`${Math.round(weather.precipProbPct)}%`);
  }
  if (weather.precipRateInHr != null && weather.precipRateInHr > 0) {
    precipParts.push(`${weather.precipRateInHr.toFixed(2)} in/hr`);
  } else if (weather.skyCondition && precipParts.length > 0) {
    precipParts.push(weather.skyCondition);
  } else if (weather.skyCondition) {
    precipParts.push(weather.skyCondition);
  }

  const weatherForecastLt15 =
    weather.wind3HrForecastMph != null
      ? `${Math.round(weather.wind3HrForecastMph)} mph (${
          weather.wind3HrForecastMph < 15 ? '<15 OK' : '>=15 CAUTION'
        })`
      : '';

  return {
    weatherWind: windParts.join(' '),
    weatherTemp,
    weatherPrecip: precipParts.join(' · '),
    weatherForecastLt15,
  };
}

export function createDefaultUasRows(): UasChecklistRow[] {
  return [
    // Pre-Start Checklist (exact 18 rows: 1a, 1b, 2..17)
    {
      id: 'pre-1a',
      section: 'preStart',
      no: '1a',
      item: 'Flight Plan',
      acceptableCondition:
        'Reviewed and approved by Flight Operations Manager / PIC. Plan reviewed/approved by:',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-1b',
      section: 'preStart',
      no: '1b',
      item: 'Airspace',
      acceptableCondition:
        'Check airspace class, TFRs, NOTAMs, and LAANC/COA authorization; airspace map attached.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-2',
      section: 'preStart',
      no: '2',
      item: 'Weather',
      acceptableCondition:
        'Visibility >= 3 mi; 500 ft below clouds, 2,000 ft horizontal (14 CFR §107.51(d)). Wind < 15 mph forecast; no precip.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-3',
      section: 'preStart',
      no: '3',
      item: 'Area Hazards',
      acceptableCondition:
        'Overhead wires, trees, towers, people, vehicles, wildlife, and emergency landing zones identified.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-4',
      section: 'preStart',
      no: '4',
      item: 'Site Notification',
      acceptableCondition:
        'Client, site superintendent, and/or property owner notified of UAS operations.',
      status: 'PENDING',
      allowNa: true,
    },
    {
      id: 'pre-5',
      section: 'preStart',
      no: '5',
      item: 'Crew Briefing',
      acceptableCondition:
        'PIC, Visual Observer (VO), and crew briefed on mission, roles, comms, and emergency procedures.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-6',
      section: 'preStart',
      no: '6',
      item: 'Airframe Inspection',
      acceptableCondition:
        'Frame, arms, landing gear, screws, and fasteners secure; no cracks or damage.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-7',
      section: 'preStart',
      no: '7',
      item: 'Propellers & Motors',
      acceptableCondition:
        'Props secure, free of nicks/cracks; motors spin freely without grinding or play.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-8',
      section: 'preStart',
      no: '8',
      item: 'Remote ID / Tracking',
      acceptableCondition:
        'Standard Built-In Remote ID active OR external Broadcast Module (e.g. Dronetag) charged & transmitting.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-9',
      section: 'preStart',
      no: '9',
      item: 'Camera / Gimbal / Sensor',
      acceptableCondition:
        'Payload secure, gimbal cover removed, lens clean, backup lanyard attached & pressure/rotation tested.',
      status: 'PENDING',
      allowNa: true,
    },
    {
      id: 'pre-10',
      section: 'preStart',
      no: '10',
      item: 'Batteries (Aircraft & RC)',
      acceptableCondition:
        'Fully charged, seated/locked securely, no swelling/damage; spares ready.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-11',
      section: 'preStart',
      no: '11',
      item: 'SD Cards / Storage',
      acceptableCondition:
        'Formatted memory cards installed with sufficient free space in aircraft and controller.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-12',
      section: 'preStart',
      no: '12',
      item: 'Controller / Ground Station',
      acceptableCondition:
        'Antennas oriented properly, tablet/device charged, flight app updated, telemetry link ready.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-13',
      section: 'preStart',
      no: '13',
      item: 'GPS / Compass / IMU',
      acceptableCondition:
        'Strong GPS satellite lock, home point recorded, compass calibrated / no magnetic interference.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-14',
      section: 'preStart',
      no: '14',
      item: 'Flight Return Home (RTH)',
      acceptableCondition:
        'RTH altitude set safely above tallest nearby obstacle; failsafe behavior verified.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-15',
      section: 'preStart',
      no: '15',
      item: 'Flight Mode',
      acceptableCondition:
        'Verify flight control app & mode (DJI Pilot / DJI Go / eMotion / Litchi / FreeFlight / Other).',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-16',
      section: 'preStart',
      no: '16',
      item: 'Take-Off Location',
      acceptableCondition:
        'Flat, clear launch pad; >= 25 ft radius (Rotary Wing) or >= 100 ft radius (Fixed Wing) clear of non-participants.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'pre-17',
      section: 'preStart',
      no: '17',
      item: 'Final Pre-Start Check',
      acceptableCondition:
        'All loose gear secured, VO in position, airspace clear of manned aircraft.',
      status: 'PENDING',
      allowNa: false,
    },

    // Motor Start / Flight Checklist (exact 6 rows: 1..6)
    {
      id: 'motor-1',
      section: 'motorStart',
      no: '1',
      item: 'Power On Sequence',
      acceptableCondition:
        'Controller on first, then aircraft; verify link, battery levels, and no app warnings.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'motor-2',
      section: 'motorStart',
      no: '2',
      item: 'Clear Area / Announce',
      acceptableCondition:
        'Visually scan area and sky; announce "Clear Props / Launching" to crew.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'motor-3',
      section: 'motorStart',
      no: '3',
      item: 'Motor Start & Idle',
      acceptableCondition:
        'Start motors; confirm smooth idle, no unusual vibration or motor errors.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'motor-4',
      section: 'motorStart',
      no: '4',
      item: 'Hover & Control Check',
      acceptableCondition:
        'Hover at 10–15 ft for 15–30 sec; verify pitch, roll, yaw, throttle, and telemetry stability.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'motor-5',
      section: 'motorStart',
      no: '5',
      item: 'Sensor / Payload Check',
      acceptableCondition:
        'Verify live video feed, camera/LiDAR trigger, and recording/capture status.',
      status: 'PENDING',
      allowNa: false,
    },
    {
      id: 'motor-6',
      section: 'motorStart',
      no: '6',
      item: 'Proceed with Mission',
      acceptableCondition:
        'Maintain VLOS, monitor battery/wind/manned traffic continuously; land with >= 25% reserve.',
      status: 'PENDING',
      allowNa: false,
    },
  ];
}

export function createDefaultUasPreflight(
  profile?: Partial<ProfileSettings>,
  device?: Partial<DeviceContext>,
): UasPreflightData {
  const fleet =
    profile?.droneFleet && profile.droneFleet.length > 0
      ? profile.droneFleet
      : DEFAULT_DRONE_FLEET;
  const defaultModel: AircraftOption = 'DJI M300 RTK';
  const defaultFleetEntry =
    fleet.find((d) => d.name === defaultModel) ??
    DEFAULT_DRONE_FLEET.find((d) => d.name === defaultModel);

  const date = device?.date || getLocalDateYmdInternal();
  const time12 = formatLocalTime12Internal(device?.time);
  const loc = device?.locationLabel?.trim() || '';
  const locationTime = loc ? `${loc} — ${time12}` : time12;

  const weatherDefaults = device?.weather
    ? formatWeatherSnapshotDefaults(device.weather)
    : {
        weatherWind: '',
        weatherTemp: '',
        weatherPrecip: '',
        weatherForecastLt15: '',
      };

  return {
    pilotInCommand: profile?.pilotBrieferName ?? '',
    faaRegNo: profile?.faaRegNo || defaultFleetEntry?.defaultFaaRegNo || '',
    date,
    observer: profile?.defaultVoName ?? '',
    uasModel: defaultModel,
    uasModelOther: '',
    airframeType: defaultFleetEntry?.airframeType ?? 'ROTARY',
    remoteIdMode: defaultFleetEntry?.remoteIdMode ?? 'BUILT_IN',
    projectNoDesc: '',
    locationTime,
    purposeOfFlight: 'Topo/Photogrammetry',
    purposeOther: '',

    restrictedAirspaceAuth: 'NA',
    restrictedAuthorizedBy: '',
    restrictedAuthorizedTitle: '',

    planApprovedBy: '',
    weatherWind: weatherDefaults.weatherWind,
    weatherTemp: weatherDefaults.weatherTemp,
    weatherPrecip: weatherDefaults.weatherPrecip,
    weatherForecastLt15: weatherDefaults.weatherForecastLt15,
    sensorApprovedBy: '',
    rthAltitudeFt: defaultFleetEntry?.defaultRthFt || '250',
    flightMode: defaultFleetEntry?.defaultFlightMode ?? 'DJI Pilot',
    flightModeOther: '',

    rows: createDefaultUasRows(),

    notes: '',
    airspaceAttachedNoted: false,
    laancApprovalRef: '',
    plannedAglFt: '200',
  };
}

export function applyDroneModelDefaults(
  current: UasPreflightData,
  model: AircraftOption,
  fleet?: DroneFleetEntry[],
): UasPreflightData {
  const customList = fleet && fleet.length > 0 ? fleet : [];
  const matched =
    customList.find((entry) => entry.name === model) ??
    customList.find((entry) => entry.name.toLowerCase() === model.toLowerCase()) ??
    DEFAULT_DRONE_FLEET.find((entry) => entry.name === model);

  if (!matched) {
    return {
      ...current,
      uasModel: model,
    };
  }

  return {
    ...current,
    uasModel: model,
    uasModelOther: model === 'Other' ? current.uasModelOther : '',
    airframeType: matched.airframeType,
    flightMode: matched.defaultFlightMode,
    flightModeOther: matched.defaultFlightMode === 'Other' ? current.flightModeOther : '',
    remoteIdMode: matched.remoteIdMode,
    rthAltitudeFt: matched.defaultRthFt || current.rthAltitudeFt,
    faaRegNo: matched.defaultFaaRegNo ? matched.defaultFaaRegNo : current.faaRegNo,
  };
}

export function sanitizeUasForDuplicate(
  source: UasPreflightData,
  todayYmd: string,
  locationTime: string,
): UasPreflightData {
  const resetRows =
    source.rows && source.rows.length === 24
      ? source.rows.map((row) => ({ ...row, status: 'PENDING' as const }))
      : createDefaultUasRows();

  return {
    ...source,
    date: todayYmd,
    locationTime,
    rows: resetRows,
  };
}

function parseLocalTimeToMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();

  // ISO-like local timestamp: YYYY-MM-DDTHH:mm(:ss)
  const isoMatch = trimmed.match(/T(\d{1,2}):(\d{2})/);
  if (isoMatch) {
    const h = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    if (!Number.isNaN(h) && !Number.isNaN(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return h * 60 + m;
    }
  }

  // 12-hour format: h:mm AM/PM
  const ampmMatch = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (ampmMatch) {
    let h = Number(ampmMatch[1]);
    const m = Number(ampmMatch[2]);
    const suffix = ampmMatch[3].toUpperCase();
    if (!Number.isNaN(h) && !Number.isNaN(m) && h >= 1 && h <= 12 && m >= 0 && m <= 59) {
      if (suffix === 'PM' && h !== 12) h += 12;
      if (suffix === 'AM' && h === 12) h = 0;
      return h * 60 + m;
    }
  }

  // 24-hour format: HH:mm(:ss)
  const hmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (hmMatch) {
    const h = Number(hmMatch[1]);
    const m = Number(hmMatch[2]);
    if (!Number.isNaN(h) && !Number.isNaN(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return h * 60 + m;
    }
  }

  return null;
}

export function evaluateWeatherGoNoGo(
  weather: WeatherSnapshot | null,
  nowLocal: Date = new Date(),
): {
  status: 'GO' | 'CAUTION' | 'NOGO' | 'UNKNOWN';
  reasons: string[];
  twilightAlert: boolean;
} {
  if (!weather) {
    return {
      status: 'UNKNOWN',
      reasons: ['No live weather snapshot available.'],
      twilightAlert: false,
    };
  }

  let status: 'GO' | 'CAUTION' | 'NOGO' = 'GO';
  const reasons: string[] = [];
  let twilightAlert = false;

  const escalate = (next: 'CAUTION' | 'NOGO') => {
    if (next === 'NOGO' || status === 'GO') {
      status = next;
    }
  };

  if (weather.windGustMph != null) {
    if (weather.windGustMph > 25) {
      escalate('NOGO');
      reasons.push(`Wind gusts ${Math.round(weather.windGustMph)} mph exceed 25 mph limit.`);
    } else if (weather.windGustMph > 20) {
      escalate('CAUTION');
      reasons.push(`Wind gusts ${Math.round(weather.windGustMph)} mph exceed 20 mph caution.`);
    }
  }

  if (weather.windSpeedMph != null) {
    if (weather.windSpeedMph >= 25) {
      escalate('NOGO');
      reasons.push(`Sustained wind ${Math.round(weather.windSpeedMph)} mph (>= 25 mph limit).`);
    } else if (weather.windSpeedMph >= 15) {
      escalate('CAUTION');
      reasons.push(`Sustained wind ${Math.round(weather.windSpeedMph)} mph (>= 15 mph checklist threshold).`);
    }
  }

  if (weather.wind3HrForecastMph != null && weather.wind3HrForecastMph >= 15) {
    escalate('CAUTION');
    reasons.push(
      `3-hr forecast wind ${Math.round(weather.wind3HrForecastMph)} mph (>= 15 mph threshold).`,
    );
  }

  if (weather.precipRateInHr != null && weather.precipRateInHr > 0) {
    escalate('NOGO');
    reasons.push(`Active precipitation (${weather.precipRateInHr.toFixed(2)} in/hr).`);
  } else if (weather.precipProbPct != null && weather.precipProbPct >= 60) {
    escalate('CAUTION');
    reasons.push(`Precipitation probability ${Math.round(weather.precipProbPct)}% (>= 60%).`);
  }

  if (weather.visibilityMi != null && weather.visibilityMi < 3) {
    escalate('NOGO');
    reasons.push(
      `Visibility ${weather.visibilityMi.toFixed(1)} mi is below 3 SM minimum (14 CFR §107.51(d)).`,
    );
  }

  const nowMinutes = nowLocal.getHours() * 60 + nowLocal.getMinutes();
  const sunriseMins = parseLocalTimeToMinutes(weather.sunriseLocal);
  const sunsetMins = parseLocalTimeToMinutes(weather.sunsetLocal);
  const civilEndMins = parseLocalTimeToMinutes(weather.civilTwilightEndLocal);

  if (sunsetMins != null && nowMinutes >= sunsetMins) {
    twilightAlert = true;
    escalate('CAUTION');
    if (civilEndMins != null && nowMinutes > civilEndMins) {
      reasons.push(
        'Night operation (after civil twilight): 14 CFR §107.29 3-SM anti-collision strobe required.',
      );
    } else {
      reasons.push(
        'Civil twilight (post-sunset): 14 CFR §107.29 3-SM anti-collision strobe required.',
      );
    }
  } else if (sunriseMins != null && nowMinutes < sunriseMins) {
    twilightAlert = true;
    escalate('CAUTION');
    reasons.push(
      'Pre-sunrise / civil twilight: 14 CFR §107.29 3-SM anti-collision strobe required.',
    );
  }

  return {
    status,
    reasons,
    twilightAlert,
  };
}
