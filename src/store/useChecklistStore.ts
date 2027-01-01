import { useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import {
  OSHA_COMBINED_MAD_BASELINE,
  OSHA_COMBINED_MAD_METADATA,
  createDefaultJobBrief,
  sanitizeBriefForDuplicate,
} from '../data/jobBriefDefaults';
import {
  DEFAULT_DRONE_FLEET,
  createDefaultUasPreflight,
  migrateUasRowsToRev3,
  sanitizeUasForDuplicate,
} from '../data/uasDefaults';
import {
  fetchLiveAirspace,
} from '../services/airspaceService';
import {
  acquireDeviceLocation,
  fetchLiveWeather,
  formatLocalTime12,
  formatUasWeatherFields,
  getLocalDateYmd,
  getLocalTimeHm,
  reverseGeocodeLocation,
} from '../services/locationWeather';
import {
  sanitizeCsvCell,
  type ActiveChecklistTab,
  type AirspaceSnapshot,
  type CrewMember,
  type DeviceContext,
  type JobBriefingData,
  type PrivateTeamTemplateFile,
  type ProfileSettings,
  type SavedBriefRecord,
  type SavedChecklistRecord,
  type SavedUasRecord,
  type SupervisorEntry,
  type TemplateConfig,
  type UasPreflightData,
  type WeatherSnapshot,
} from '../types/fieldChecklists';

const STORAGE_KEYS = {
  profile: 'fcp_profile_v1',
  history: 'fcp_history_v1',
  briefDraft: 'fcp_draft_brief_v1',
  uasDraft: 'fcp_draft_uas_v1',
  device: 'fcp_device_v1',
} as const;

export type RecentHistoryKey =
  | 'recentJobNumbers'
  | 'recentWorkOrders'
  | 'recentTasks'
  | 'recentLocations'
  | 'recentProjects'
  | 'recentClearances'
  | 'recentCircuits'
  | 'recentEquipment';

export const DEFAULT_TEMPLATE_CONFIG: TemplateConfig = {
  companyName: 'Your Company',
  companyLogoDataUrl: null,
  uasFormCode: '',
  uasFooterNote: '',
  briefFormTitle: 'Field Job Briefing Tool',
  briefFormCode: '',
  briefEmergencyPhone: '9-1-1',
  briefDispatchPhone: '',
  briefLegalFooter: '',
  madLookupTable: OSHA_COMBINED_MAD_BASELINE.map((row) => ({ ...row })),
  madTableTitle: OSHA_COMBINED_MAD_METADATA.madTableTitle,
  madTableEffectiveDate: OSHA_COMBINED_MAD_METADATA.madTableEffectiveDate,
  madTableSourceNote: OSHA_COMBINED_MAD_METADATA.madTableSourceNote,
  madTableUserCleared: false,
};

export const DEFAULT_PROFILE_SETTINGS: ProfileSettings = {
  template: {
    ...DEFAULT_TEMPLATE_CONFIG,
    madLookupTable: DEFAULT_TEMPLATE_CONFIG.madLookupTable.map((row) => ({ ...row })),
  },
  activeUserId: null,
  pilotBrieferName: '',
  defaultInitials: '',
  faaRegNo: '',
  defaultVoName: '',
  crewRoster: [],
  supervisors: [],
  droneFleet: DEFAULT_DRONE_FLEET.map((d) => ({ ...d })),
  recentJobNumbers: [],
  filenameDateFormat: 'MMDDYYYY',
  filenameSeparator: '-',
  filenameUppercase: true,
  recentWorkOrders: [],
  recentTasks: [],
  recentLocations: [],
  recentProjects: [],
  recentClearances: [],
  recentCircuits: [],
  recentEquipment: [],
};

// Optional gitignored local seed loaded ONLY on first boot when no persisted profile exists.
const privateSeedModules = import.meta.glob('../data/privateSeed.local.json', {
  eager: true,
}) as Record<string, { default?: Partial<PrivateTeamTemplateFile> & Partial<ProfileSettings> }>;

function loadOptionalPrivateSeed():
  | (Partial<PrivateTeamTemplateFile> & Partial<ProfileSettings>)
  | null {
  const keys = Object.keys(privateSeedModules);
  if (keys.length === 0) return null;
  const mod = privateSeedModules[keys[0]];
  const data = mod?.default ?? (mod as Partial<PrivateTeamTemplateFile> & Partial<ProfileSettings>);
  return data && typeof data === 'object' ? data : null;
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function cloneDefaultTemplate(): TemplateConfig {
  return {
    ...DEFAULT_TEMPLATE_CONFIG,
    madLookupTable: DEFAULT_TEMPLATE_CONFIG.madLookupTable.map((r) => ({ ...r })),
  };
}

function cloneDefaultProfile(): ProfileSettings {
  return {
    ...DEFAULT_PROFILE_SETTINGS,
    template: cloneDefaultTemplate(),
    crewRoster: [],
    supervisors: [],
    droneFleet: DEFAULT_DRONE_FLEET.map((d) => ({ ...d })),
    recentJobNumbers: [],
    filenameDateFormat: 'MMDDYYYY',
    filenameSeparator: '-',
    filenameUppercase: true,
    recentWorkOrders: [],
    recentTasks: [],
    recentLocations: [],
    recentProjects: [],
    recentClearances: [],
    recentCircuits: [],
    recentEquipment: [],
  };
}

function mergeTemplate(
  base: TemplateConfig,
  incoming?: Partial<TemplateConfig> | null,
): TemplateConfig {
  if (!incoming || typeof incoming !== 'object') return base;
  return {
    companyName:
      typeof incoming.companyName === 'string' && incoming.companyName.trim()
        ? incoming.companyName
        : base.companyName,
    companyLogoDataUrl:
      incoming.companyLogoDataUrl === undefined
        ? base.companyLogoDataUrl
        : incoming.companyLogoDataUrl,
    uasFormCode:
      typeof incoming.uasFormCode === 'string' ? incoming.uasFormCode : base.uasFormCode,
    uasFooterNote:
      typeof incoming.uasFooterNote === 'string' ? incoming.uasFooterNote : base.uasFooterNote,
    briefFormTitle:
      typeof incoming.briefFormTitle === 'string' && incoming.briefFormTitle.trim()
        ? incoming.briefFormTitle
        : base.briefFormTitle,
    briefFormCode:
      typeof incoming.briefFormCode === 'string' ? incoming.briefFormCode : base.briefFormCode,
    briefEmergencyPhone:
      typeof incoming.briefEmergencyPhone === 'string' && incoming.briefEmergencyPhone.trim()
        ? incoming.briefEmergencyPhone
        : base.briefEmergencyPhone,
    briefDispatchPhone:
      typeof incoming.briefDispatchPhone === 'string'
        ? incoming.briefDispatchPhone
        : base.briefDispatchPhone,
    briefLegalFooter:
      typeof incoming.briefLegalFooter === 'string'
        ? incoming.briefLegalFooter
        : base.briefLegalFooter,
    madLookupTable: Array.isArray(incoming.madLookupTable)
      ? incoming.madLookupTable.map((row) => ({
          voltageLabel: String(row.voltageLabel ?? ''),
          madText: String(row.madText ?? ''),
          ...(typeof row.unqualifiedText === 'string' && row.unqualifiedText.trim()
            ? { unqualifiedText: row.unqualifiedText }
            : {}),
          ...(typeof row.phaseToGroundText === 'string' && row.phaseToGroundText.trim()
            ? { phaseToGroundText: row.phaseToGroundText }
            : {}),
          ...(typeof row.phaseToPhaseText === 'string' && row.phaseToPhaseText.trim()
            ? { phaseToPhaseText: row.phaseToPhaseText }
            : {}),
          ...(typeof row.notes === 'string' && row.notes.trim() ? { notes: row.notes } : {}),
        }))
      : base.madLookupTable,
    madTableTitle:
      typeof incoming.madTableTitle === 'string'
        ? incoming.madTableTitle
        : base.madTableTitle ?? '',
    madTableEffectiveDate:
      typeof incoming.madTableEffectiveDate === 'string'
        ? incoming.madTableEffectiveDate
        : base.madTableEffectiveDate ?? '',
    madTableSourceNote:
      typeof incoming.madTableSourceNote === 'string'
        ? incoming.madTableSourceNote
        : base.madTableSourceNote ?? '',
    madTableUserCleared:
      typeof incoming.madTableUserCleared === 'boolean'
        ? incoming.madTableUserCleared
        : Array.isArray(incoming.madLookupTable)
          ? incoming.madLookupTable.length === 0
          : base.madTableUserCleared ?? false,
  };
}

export function migrateHydratedProfile(
  savedProfile: Partial<ProfileSettings> | null | undefined,
): ProfileSettings {
  const base = cloneDefaultProfile();
  if (!savedProfile || typeof savedProfile !== 'object') return base;

  const incomingTpl = savedProfile.template;
  if (!incomingTpl || typeof incomingTpl !== 'object') {
    return mergeProfile(base, savedProfile);
  }

  // Fill-only-if-empty migration on legacy installs (never overwrites custom rows or explicit user clear!)
  const isLegacyEmptyTable =
    Array.isArray(incomingTpl.madLookupTable) &&
    incomingTpl.madLookupTable.length === 0 &&
    incomingTpl.madTableUserCleared !== true;

  if (isLegacyEmptyTable) {
    return mergeProfile(base, {
      ...savedProfile,
      template: {
        ...incomingTpl,
        madLookupTable: OSHA_COMBINED_MAD_BASELINE.map((r) => ({ ...r })),
        madTableTitle: incomingTpl.madTableTitle?.trim()
          ? incomingTpl.madTableTitle
          : OSHA_COMBINED_MAD_METADATA.madTableTitle,
        madTableEffectiveDate: incomingTpl.madTableEffectiveDate?.trim()
          ? incomingTpl.madTableEffectiveDate
          : OSHA_COMBINED_MAD_METADATA.madTableEffectiveDate,
        madTableSourceNote: incomingTpl.madTableSourceNote?.trim()
          ? incomingTpl.madTableSourceNote
          : OSHA_COMBINED_MAD_METADATA.madTableSourceNote,
        madTableUserCleared: false,
      },
    });
  }

  // Preserve custom non-empty tables without stamping baseline metadata over blank legacy fields
  if (Array.isArray(incomingTpl.madLookupTable) && incomingTpl.madLookupTable.length > 0) {
    return mergeProfile(base, {
      ...savedProfile,
      template: {
        ...incomingTpl,
        madTableTitle: incomingTpl.madTableTitle ?? '',
        madTableEffectiveDate: incomingTpl.madTableEffectiveDate ?? '',
        madTableSourceNote: incomingTpl.madTableSourceNote ?? '',
        madTableUserCleared: false,
      },
    });
  }

  return mergeProfile(base, savedProfile);
}

function mergeProfile(
  base: ProfileSettings,
  incoming?: Partial<ProfileSettings> | null,
): ProfileSettings {
  if (!incoming || typeof incoming !== 'object') return base;
  return {
    ...base,
    ...incoming,
    template: mergeTemplate(base.template, incoming.template),
    crewRoster: Array.isArray(incoming.crewRoster) ? incoming.crewRoster : base.crewRoster,
    supervisors: Array.isArray(incoming.supervisors) ? incoming.supervisors : base.supervisors,
    droneFleet:
      Array.isArray(incoming.droneFleet) && incoming.droneFleet.length > 0
        ? incoming.droneFleet
        : base.droneFleet,
    recentJobNumbers: Array.isArray(incoming.recentJobNumbers)
      ? incoming.recentJobNumbers
      : base.recentJobNumbers ?? [],
    filenameDateFormat:
      incoming.filenameDateFormat === 'YYYY-MM-DD' ||
      incoming.filenameDateFormat === 'MM-DD-YYYY' ||
      incoming.filenameDateFormat === 'MMDDYYYY'
        ? incoming.filenameDateFormat
        : base.filenameDateFormat ?? 'MMDDYYYY',
    filenameSeparator:
      incoming.filenameSeparator === '_' || incoming.filenameSeparator === '-'
        ? incoming.filenameSeparator
        : base.filenameSeparator ?? '-',
    filenameUppercase:
      typeof incoming.filenameUppercase === 'boolean'
        ? incoming.filenameUppercase
        : base.filenameUppercase ?? true,
    recentWorkOrders: Array.isArray(incoming.recentWorkOrders)
      ? incoming.recentWorkOrders
      : base.recentWorkOrders,
    recentTasks: Array.isArray(incoming.recentTasks) ? incoming.recentTasks : base.recentTasks,
    recentLocations: Array.isArray(incoming.recentLocations)
      ? incoming.recentLocations
      : base.recentLocations,
    recentProjects: Array.isArray(incoming.recentProjects)
      ? incoming.recentProjects
      : base.recentProjects,
    recentClearances: Array.isArray(incoming.recentClearances)
      ? incoming.recentClearances
      : base.recentClearances,
    recentCircuits: Array.isArray(incoming.recentCircuits)
      ? incoming.recentCircuits
      : base.recentCircuits,
    recentEquipment: Array.isArray(incoming.recentEquipment)
      ? incoming.recentEquipment
      : base.recentEquipment,
  };
}

function createInitialDeviceContext(): DeviceContext {
  return {
    date: getLocalDateYmd(),
    time: getLocalTimeHm(),
    locationLabel: '',
    latitude: null,
    longitude: null,
    gpsAccuracyM: null,
    locationSource: 'none',
    weather: null,
    airspace: null,
  };
}

function readLocalSync<T>(key: string): T | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function persistValue(key: string, value: unknown): void {
  let serialized = '';
  try {
    serialized = JSON.stringify(value);
  } catch {
    return;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, serialized);
    }
  } catch {
    // Ignore storage quota errors in private/restricted browsers
  }
  if (Capacitor.isNativePlatform()) {
    Preferences.set({ key, value: serialized }).catch(() => {});
  }
}

function pushRecent(list: string[], value: string, max = 15): string[] {
  const cleaned = value.trim();
  if (!cleaned) return list;
  const deduped = list.filter((item) => item.toLowerCase() !== cleaned.toLowerCase());
  return [cleaned, ...deduped].slice(0, max);
}

export interface ChecklistStoreSnapshot {
  activeTab: ActiveChecklistTab;
  profile: ProfileSettings;
  device: DeviceContext;
  brief: JobBriefingData;
  uas: UasPreflightData;
  history: SavedChecklistRecord[];
  statusBanner: string | null;
  isLocating: boolean;
  isLoadingWeather: boolean;
  isLoadingAirspace: boolean;
  hydrated: boolean;
}

function migrateSavedUasDraft(draft: UasPreflightData): UasPreflightData {
  return {
    ...draft,
    rows: migrateUasRowsToRev3(draft.rows),
  };
}

function syncRememberedProfileToDrafts(
  prevProfile: ProfileSettings | null,
  nextProfile: ProfileSettings,
  brief: JobBriefingData,
  uas: UasPreflightData,
): {
  brief: JobBriefingData;
  uas: UasPreflightData;
  briefChanged: boolean;
  uasChanged: boolean;
} {
  const prevPilot = prevProfile?.pilotBrieferName.trim() ?? '';
  const nextPilot = nextProfile.pilotBrieferName.trim();
  const prevFaa = prevProfile?.faaRegNo.trim() ?? '';
  const nextFaa = nextProfile.faaRegNo.trim();

  let nextUas = uas;
  let uasChanged = false;

  const curPic = uas.pilotInCommand.trim();
  const canSyncPic =
    prevProfile === null
      ? !curPic && nextPilot !== ''
      : (!curPic && nextPilot !== '') || (prevPilot !== '' && curPic === prevPilot);
  if (canSyncPic && uas.pilotInCommand !== nextProfile.pilotBrieferName) {
    nextUas = { ...nextUas, pilotInCommand: nextProfile.pilotBrieferName };
    uasChanged = true;
  }

  const curFaa = nextUas.faaRegNo.trim();
  const canSyncFaa =
    prevProfile === null
      ? !curFaa && nextFaa !== ''
      : (!curFaa && nextFaa !== '') || (prevFaa !== '' && curFaa === prevFaa);
  if (canSyncFaa && nextUas.faaRegNo !== nextProfile.faaRegNo) {
    nextUas = { ...nextUas, faaRegNo: nextProfile.faaRegNo };
    uasChanged = true;
  }

  let nextBrief = brief;
  let briefChanged = false;

  const curBriefer = brief.personGivingBrief.trim();
  const canSyncBriefer =
    prevProfile === null
      ? !curBriefer && nextPilot !== ''
      : (!curBriefer && nextPilot !== '') || (prevPilot !== '' && curBriefer === prevPilot);
  if (canSyncBriefer && brief.personGivingBrief !== nextProfile.pilotBrieferName) {
    nextBrief = { ...brief, personGivingBrief: nextProfile.pilotBrieferName };
    briefChanged = true;
  }

  return { brief: nextBrief, uas: nextUas, briefChanged, uasChanged };
}

function buildInitialState(skipStorage = false): ChecklistStoreSnapshot {
  const savedProfile = skipStorage ? null : readLocalSync<Partial<ProfileSettings>>(STORAGE_KEYS.profile);
  let profile = cloneDefaultProfile();

  if (savedProfile) {
    profile = migrateHydratedProfile(savedProfile);
  } else if (!skipStorage) {
    const seed = loadOptionalPrivateSeed();
    if (seed) {
      profile = migrateHydratedProfile(seed);
    }
  }

  const savedDevice = skipStorage ? null : readLocalSync<Partial<DeviceContext>>(STORAGE_KEYS.device);
  const device: DeviceContext = {
    ...createInitialDeviceContext(),
    ...(savedDevice ?? {}),
    date: getLocalDateYmd(),
    time: getLocalTimeHm(),
  };

  const savedBrief = skipStorage ? null : readLocalSync<JobBriefingData>(STORAGE_KEYS.briefDraft);
  const savedUas = skipStorage ? null : readLocalSync<UasPreflightData>(STORAGE_KEYS.uasDraft);
  const savedHistory = skipStorage
    ? null
    : readLocalSync<SavedChecklistRecord[]>(STORAGE_KEYS.history);

  const initialBrief = savedBrief ?? createDefaultJobBrief(profile, device);
  const initialUas = savedUas
    ? migrateSavedUasDraft(savedUas)
    : createDefaultUasPreflight(profile, device);

  const synced = syncRememberedProfileToDrafts(null, profile, initialBrief, initialUas);
  const brief = synced.brief;
  const uas = synced.uas;
  const history = Array.isArray(savedHistory) ? savedHistory : [];

  if (!skipStorage && savedUas) {
    persistValue(STORAGE_KEYS.uasDraft, uas);
  }
  if (!skipStorage && savedBrief && synced.briefChanged) {
    persistValue(STORAGE_KEYS.briefDraft, brief);
  }

  return {
    activeTab: 'brief',
    profile,
    device,
    brief,
    uas,
    history,
    statusBanner: null,
    isLocating: false,
    isLoadingWeather: false,
    isLoadingAirspace: false,
    hydrated: !Capacitor.isNativePlatform(),
  };
}

let state: ChecklistStoreSnapshot = buildInitialState(false);
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function setState(updater: (prev: ChecklistStoreSnapshot) => ChecklistStoreSnapshot): void {
  state = updater(state);
  emit();
}

// Hydrate from Capacitor Preferences on native platforms
async function hydrateFromPreferences(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const [profRes, histRes, briefRes, uasRes, devRes] = await Promise.all([
      Preferences.get({ key: STORAGE_KEYS.profile }),
      Preferences.get({ key: STORAGE_KEYS.history }),
      Preferences.get({ key: STORAGE_KEYS.briefDraft }),
      Preferences.get({ key: STORAGE_KEYS.uasDraft }),
      Preferences.get({ key: STORAGE_KEYS.device }),
    ]);

    setState((prev) => {
      let nextProfile = prev.profile;
      if (profRes.value) {
        try {
          nextProfile = migrateHydratedProfile(JSON.parse(profRes.value));
        } catch {
          // keep prev
        }
      } else {
        const seed = loadOptionalPrivateSeed();
        if (seed) {
          nextProfile = migrateHydratedProfile(seed);
        }
      }

      let nextDevice = prev.device;
      if (devRes.value) {
        try {
          nextDevice = {
            ...prev.device,
            ...JSON.parse(devRes.value),
            date: getLocalDateYmd(),
            time: getLocalTimeHm(),
          };
        } catch {
          // keep prev
        }
      }

      let nextBrief = prev.brief;
      if (briefRes.value) {
        try {
          nextBrief = JSON.parse(briefRes.value) as JobBriefingData;
        } catch {
          // keep prev
        }
      } else if (profRes.value) {
        nextBrief = createDefaultJobBrief(nextProfile, nextDevice);
      }

      let nextUas = prev.uas;
      if (uasRes.value) {
        try {
          nextUas = migrateSavedUasDraft(JSON.parse(uasRes.value) as UasPreflightData);
        } catch {
          // keep prev
        }
      } else if (profRes.value) {
        nextUas = createDefaultUasPreflight(nextProfile, nextDevice);
      } else {
        nextUas = migrateSavedUasDraft(nextUas);
      }

      const synced = syncRememberedProfileToDrafts(null, nextProfile, nextBrief, nextUas);
      nextBrief = synced.brief;
      nextUas = synced.uas;

      if (uasRes.value) {
        persistValue(STORAGE_KEYS.uasDraft, nextUas);
      }
      if (briefRes.value && synced.briefChanged) {
        persistValue(STORAGE_KEYS.briefDraft, nextBrief);
      }

      let nextHistory = prev.history;
      if (histRes.value) {
        try {
          const parsed = JSON.parse(histRes.value);
          if (Array.isArray(parsed)) nextHistory = parsed;
        } catch {
          // keep prev
        }
      }

      return {
        ...prev,
        profile: nextProfile,
        device: nextDevice,
        brief: nextBrief,
        uas: nextUas,
        history: nextHistory,
        hydrated: true,
      };
    });
  } catch {
    setState((prev) => ({ ...prev, hydrated: true }));
  }
}

void hydrateFromPreferences();

// ---- Actions ----

function setActiveTab(tab: ActiveChecklistTab): void {
  setState((prev) => (prev.activeTab === tab ? prev : { ...prev, activeTab: tab }));
}

function setStatusBanner(message: string | null): void {
  setState((prev) => ({ ...prev, statusBanner: message }));
}

function clearStatusBanner(): void {
  setState((prev) => (prev.statusBanner === null ? prev : { ...prev, statusBanner: null }));
}

// STRICT INDEPENDENCE: updating brief NEVER mutates uas!
function updateBrief(
  updater: JobBriefingData | ((prev: JobBriefingData) => JobBriefingData),
): void {
  setState((prev) => {
    const nextBrief = typeof updater === 'function' ? updater(prev.brief) : updater;
    persistValue(STORAGE_KEYS.briefDraft, nextBrief);
    return {
      ...prev,
      brief: nextBrief,
    };
  });
}

// STRICT INDEPENDENCE: updating uas NEVER mutates brief!
function updateUas(
  updater: UasPreflightData | ((prev: UasPreflightData) => UasPreflightData),
): void {
  setState((prev) => {
    const nextUas = typeof updater === 'function' ? updater(prev.uas) : updater;
    persistValue(STORAGE_KEYS.uasDraft, nextUas);
    return {
      ...prev,
      uas: nextUas,
    };
  });
}

function updateProfile(
  updater: Partial<ProfileSettings> | ((prev: ProfileSettings) => ProfileSettings),
): void {
  setState((prev) => {
    const nextProfile =
      typeof updater === 'function'
        ? updater(prev.profile)
        : mergeProfile(prev.profile, updater);
    persistValue(STORAGE_KEYS.profile, nextProfile);

    const synced = syncRememberedProfileToDrafts(
      prev.profile,
      nextProfile,
      prev.brief,
      prev.uas,
    );
    if (synced.briefChanged) {
      persistValue(STORAGE_KEYS.briefDraft, synced.brief);
    }
    if (synced.uasChanged) {
      persistValue(STORAGE_KEYS.uasDraft, synced.uas);
    }

    return {
      ...prev,
      profile: nextProfile,
      brief: synced.brief,
      uas: synced.uas,
    };
  });
}

function updateTemplate(patch: Partial<TemplateConfig>): void {
  updateProfile((prev) => ({
    ...prev,
    template: mergeTemplate(prev.template, patch),
  }));
}

function addSupervisor(entry: Omit<SupervisorEntry, 'id'> & { id?: string }): SupervisorEntry {
  const created: SupervisorEntry = {
    id: entry.id || makeId('sup'),
    name: entry.name.trim(),
    phone: entry.phone.trim(),
    initials: entry.initials.trim().toUpperCase(),
  };
  updateProfile((prev) => ({
    ...prev,
    supervisors: [...prev.supervisors, created],
  }));
  return created;
}

function addCrewMember(entry: Omit<CrewMember, 'id'> & { id?: string }): CrewMember {
  const created: CrewMember = {
    id: entry.id || makeId('crew'),
    name: entry.name.trim(),
    initials: entry.initials.trim().toUpperCase(),
    role: entry.role,
    phone: entry.phone.trim(),
    faaPart107Cert: entry.faaPart107Cert?.trim() || undefined,
  };
  updateProfile((prev) => ({
    ...prev,
    crewRoster: [...prev.crewRoster, created],
  }));
  return created;
}

function rememberRecentValue(field: RecentHistoryKey, value: string): void {
  const cleaned = value.trim();
  if (!cleaned) return;
  updateProfile((prev) => ({
    ...prev,
    [field]: pushRecent(prev[field] ?? [], cleaned),
  }));
}

function saveCurrentBrief(): SavedBriefRecord {
  const current = state;
  const labelParts = [
    current.brief.jobNumber || current.brief.taskNo || current.brief.workOrderNo,
    current.brief.jobLocation || current.brief.jobDescription,
  ].filter((p) => Boolean(p && p.trim()));

  const record: SavedBriefRecord = {
    id: makeId('brief'),
    kind: 'brief',
    savedAtIso: new Date().toISOString(),
    label: labelParts.join(' · ') || `Job Brief ${current.brief.date}`,
    data: JSON.parse(JSON.stringify(current.brief)) as JobBriefingData,
    templateSnapshot: JSON.parse(JSON.stringify(current.profile.template)) as TemplateConfig,
  };

  setState((prev) => {
    const nextHistory = [record, ...prev.history];
    const nextProfile: ProfileSettings = {
      ...prev.profile,
      pilotBrieferName: prev.brief.personGivingBrief.trim() || prev.profile.pilotBrieferName,
      recentJobNumbers: pushRecent(prev.profile.recentJobNumbers ?? [], prev.brief.jobNumber ?? ''),
      recentWorkOrders: pushRecent(prev.profile.recentWorkOrders, prev.brief.workOrderNo),
      recentTasks: pushRecent(prev.profile.recentTasks, prev.brief.taskNo),
      recentLocations: pushRecent(prev.profile.recentLocations, prev.brief.jobLocation),
      recentClearances: pushRecent(prev.profile.recentClearances, prev.brief.zop.clearanceOrderNo),
      recentCircuits: pushRecent(prev.profile.recentCircuits, prev.brief.zop.lineFeederCircuitNo),
      recentEquipment: pushRecent(prev.profile.recentEquipment, prev.brief.zop.equipmentNo),
    };
    persistValue(STORAGE_KEYS.history, nextHistory);
    persistValue(STORAGE_KEYS.profile, nextProfile);
    return {
      ...prev,
      history: nextHistory,
      profile: nextProfile,
      statusBanner: `Saved Job Brief: ${record.label}`,
    };
  });

  return record;
}

function saveCurrentUas(): SavedUasRecord {
  const current = state;
  const modelLabel =
    current.uas.uasModel === 'Other' && current.uas.uasModelOther.trim()
      ? current.uas.uasModelOther.trim()
      : current.uas.uasModel;
  const labelParts = [
    current.uas.jobNumber,
    current.uas.projectNoDesc,
    modelLabel,
  ].filter((p) => Boolean(p && p.trim()));

  const record: SavedUasRecord = {
    id: makeId('uas'),
    kind: 'uas',
    savedAtIso: new Date().toISOString(),
    label: labelParts.join(' · ') || `UAS Pre-Flight ${current.uas.date}`,
    data: JSON.parse(JSON.stringify(current.uas)) as UasPreflightData,
    weatherSnapshot: current.device.weather
      ? (JSON.parse(JSON.stringify(current.device.weather)) as WeatherSnapshot)
      : null,
    airspaceSnapshot: current.device.airspace
      ? (JSON.parse(JSON.stringify(current.device.airspace)) as AirspaceSnapshot)
      : null,
    templateSnapshot: JSON.parse(JSON.stringify(current.profile.template)) as TemplateConfig,
  };

  setState((prev) => {
    const nextHistory = [record, ...prev.history];
    const nextProfile: ProfileSettings = {
      ...prev.profile,
      pilotBrieferName: prev.uas.pilotInCommand.trim() || prev.profile.pilotBrieferName,
      faaRegNo: prev.uas.faaRegNo.trim() || prev.profile.faaRegNo,
      defaultVoName: prev.uas.observer.trim() || prev.profile.defaultVoName,
      recentJobNumbers: pushRecent(prev.profile.recentJobNumbers ?? [], prev.uas.jobNumber ?? ''),
      recentProjects: pushRecent(prev.profile.recentProjects, prev.uas.projectNoDesc),
    };
    persistValue(STORAGE_KEYS.history, nextHistory);
    persistValue(STORAGE_KEYS.profile, nextProfile);
    return {
      ...prev,
      history: nextHistory,
      profile: nextProfile,
      statusBanner: `Saved Drone Pre-Flight: ${record.label}`,
    };
  });

  return record;
}

// STRICT INDEPENDENCE: resets ONLY brief!
function resetBrief(blank = false): void {
  setState((prev) => {
    const freshDevice: DeviceContext = {
      ...prev.device,
      date: getLocalDateYmd(),
      time: getLocalTimeHm(),
    };
    let nextBrief = createDefaultJobBrief(prev.profile, freshDevice);
    if (blank) {
      nextBrief = {
        ...nextBrief,
        activePreset: 'custom',
        jobDescription: '',
        workOrderNo: '',
        taskNo: '',
      };
    }
    persistValue(STORAGE_KEYS.briefDraft, nextBrief);
    return {
      ...prev,
      device: freshDevice,
      brief: nextBrief,
      statusBanner: blank ? 'Job Brief cleared.' : 'New Job Brief started.',
    };
  });
}

// STRICT INDEPENDENCE: resets ONLY uas!
function resetUas(): void {
  setState((prev) => {
    const freshDevice: DeviceContext = {
      ...prev.device,
      date: getLocalDateYmd(),
      time: getLocalTimeHm(),
    };
    const nextUas = createDefaultUasPreflight(prev.profile, freshDevice);
    persistValue(STORAGE_KEYS.uasDraft, nextUas);
    return {
      ...prev,
      device: freshDevice,
      uas: nextUas,
      statusBanner: 'New Drone Pre-Flight checklist started.',
    };
  });
}

async function refreshWeather(
  lat?: number,
  lon?: number,
  targetDate?: string,
): Promise<WeatherSnapshot | null> {
  const useLat = lat ?? state.device.latitude;
  const useLon = lon ?? state.device.longitude;
  if (useLat === null || useLon === null) return null;

  setState((prev) => ({ ...prev, isLoadingWeather: true }));
  try {
    const weather = await fetchLiveWeather(useLat, useLon, targetDate || getLocalDateYmd());
    setState((prev) => {
      const nextDevice: DeviceContext = {
        ...prev.device,
        date: getLocalDateYmd(),
        time: getLocalTimeHm(),
        weather,
      };
      persistValue(STORAGE_KEYS.device, nextDevice);

      // Auto-populate empty UAS weather fields cleanly if not already manually filled
      const formatted = formatUasWeatherFields(weather);
      const nextUas: UasPreflightData = {
        ...prev.uas,
        weatherWind: prev.uas.weatherWind || formatted.weatherWind,
        weatherTemp: prev.uas.weatherTemp || formatted.weatherTemp,
        weatherPrecip: prev.uas.weatherPrecip || formatted.weatherPrecip,
        weatherForecastLt15: prev.uas.weatherForecastLt15 || formatted.weatherForecastLt15,
      };
      persistValue(STORAGE_KEYS.uasDraft, nextUas);

      return {
        ...prev,
        device: nextDevice,
        uas: nextUas,
        isLoadingWeather: false,
      };
    });
    return weather;
  } catch {
    setState((prev) => ({ ...prev, isLoadingWeather: false }));
    return null;
  }
}

async function refreshAirspace(
  lat?: number,
  lon?: number,
  plannedAglFt?: number | null,
): Promise<AirspaceSnapshot | null> {
  const useLat = lat ?? state.device.latitude;
  const useLon = lon ?? state.device.longitude;
  if (useLat === null || useLon === null) return null;

  const parsedAgl =
    plannedAglFt !== undefined
      ? plannedAglFt
      : state.uas.plannedAglFt.trim()
        ? Number(state.uas.plannedAglFt)
        : null;

  setState((prev) => ({ ...prev, isLoadingAirspace: true }));
  try {
    const airspace = await fetchLiveAirspace(
      useLat,
      useLon,
      parsedAgl !== null && Number.isFinite(parsedAgl) ? parsedAgl : null,
    );
    setState((prev) => {
      const nextDevice: DeviceContext = {
        ...prev.device,
        airspace,
      };
      persistValue(STORAGE_KEYS.device, nextDevice);
      return {
        ...prev,
        device: nextDevice,
        isLoadingAirspace: false,
      };
    });
    return airspace;
  } catch {
    setState((prev) => ({ ...prev, isLoadingAirspace: false }));
    return null;
  }
}

async function applySharedLocation(
  lat: number,
  lon: number,
  label: string,
  source: DeviceContext['locationSource'] = 'shared-pin',
  accuracyM: number | null = null,
): Promise<void> {
  const nowDate = getLocalDateYmd();
  const nowTime = getLocalTimeHm();
  const time12 = formatLocalTime12();
  const cleanedLabel = label.trim() || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

  setState((prev) => {
    const prevLabel = prev.device.locationLabel;
    const nextDevice: DeviceContext = {
      ...prev.device,
      date: nowDate,
      time: nowTime,
      locationLabel: cleanedLabel,
      latitude: lat,
      longitude: lon,
      gpsAccuracyM: accuracyM,
      locationSource: source,
    };
    persistValue(STORAGE_KEYS.device, nextDevice);

    const shouldUpdateBriefLoc =
      !prev.brief.jobLocation.trim() ||
      prev.brief.jobLocation.trim() === prevLabel ||
      source === 'shared-pin' ||
      prev.activeTab === 'brief';

    const nextBrief = shouldUpdateBriefLoc
      ? { ...prev.brief, jobLocation: cleanedLabel }
      : prev.brief;
    if (shouldUpdateBriefLoc) {
      persistValue(STORAGE_KEYS.briefDraft, nextBrief);
    }

    const shouldUpdateUasLoc =
      !prev.uas.locationTime.trim() ||
      (prevLabel && prev.uas.locationTime.startsWith(prevLabel)) ||
      source === 'shared-pin' ||
      prev.activeTab === 'uas';

    const nextUas = shouldUpdateUasLoc
      ? { ...prev.uas, locationTime: `${cleanedLabel} — ${time12}` }
      : prev.uas;
    if (shouldUpdateUasLoc) {
      persistValue(STORAGE_KEYS.uasDraft, nextUas);
    }

    return {
      ...prev,
      device: nextDevice,
      brief: nextBrief,
      uas: nextUas,
      statusBanner:
        source === 'shared-pin'
          ? `Shared location applied: ${cleanedLabel}`
          : prev.statusBanner,
    };
  });

  await Promise.allSettled([refreshWeather(lat, lon, nowDate), refreshAirspace(lat, lon)]);
}

async function refreshDeviceLocation(
  options: {
    fetchWeather?: boolean;
    fetchAirspace?: boolean;
    silent?: boolean;
  } = {},
): Promise<boolean> {
  const {
    fetchWeather: doWeather = true,
    fetchAirspace: doAirspace = true,
    silent = false,
  } = options;

  setState((prev) => ({ ...prev, isLocating: true }));
  try {
    const acquired = await acquireDeviceLocation();
    const label = await reverseGeocodeLocation(acquired.lat, acquired.lon);
    const nowDate = getLocalDateYmd();
    const nowTime = getLocalTimeHm();
    const time12 = formatLocalTime12();

    setState((prev) => {
      const prevLabel = prev.device.locationLabel;
      const nextDevice: DeviceContext = {
        ...prev.device,
        date: nowDate,
        time: nowTime,
        locationLabel: label,
        latitude: acquired.lat,
        longitude: acquired.lon,
        gpsAccuracyM: acquired.accuracyM,
        locationSource: 'auto-gps',
      };
      persistValue(STORAGE_KEYS.device, nextDevice);

      const updateBriefLoc =
        !prev.brief.jobLocation.trim() ||
        prev.brief.jobLocation.trim() === prevLabel ||
        prev.activeTab === 'brief';
      const nextBrief = updateBriefLoc ? { ...prev.brief, jobLocation: label } : prev.brief;
      if (updateBriefLoc) persistValue(STORAGE_KEYS.briefDraft, nextBrief);

      const updateUasLoc =
        !prev.uas.locationTime.trim() ||
        /^\d{1,2}:\d{2}\s*(AM|PM)$/i.test(prev.uas.locationTime.trim()) ||
        (prevLabel && prev.uas.locationTime.startsWith(prevLabel)) ||
        prev.activeTab === 'uas';
      const nextUas = updateUasLoc
        ? { ...prev.uas, locationTime: `${label} — ${time12}` }
        : prev.uas;
      if (updateUasLoc) persistValue(STORAGE_KEYS.uasDraft, nextUas);

      return {
        ...prev,
        device: nextDevice,
        brief: nextBrief,
        uas: nextUas,
        isLocating: false,
        statusBanner: silent ? prev.statusBanner : `GPS updated: ${label}`,
      };
    });

    const jobs: Promise<unknown>[] = [];
    if (doWeather) jobs.push(refreshWeather(acquired.lat, acquired.lon, nowDate));
    if (doAirspace) jobs.push(refreshAirspace(acquired.lat, acquired.lon));
    await Promise.allSettled(jobs);
    return true;
  } catch (err) {
    setState((prev) => ({
      ...prev,
      isLocating: false,
      statusBanner: silent
        ? prev.statusBanner
        : err instanceof Error
          ? err.message
          : 'Unable to acquire GPS location.',
    }));
    return false;
  }
}

function reopenSavedRecord(id: string): SavedChecklistRecord | null {
  const found = state.history.find((item) => item.id === id);
  if (!found) return null;

  if (found.kind === 'brief') {
    const cloned = JSON.parse(JSON.stringify(found.data)) as JobBriefingData;
    setState((prev) => {
      persistValue(STORAGE_KEYS.briefDraft, cloned);
      return {
        ...prev,
        activeTab: 'brief',
        brief: cloned,
        statusBanner: `Reopened Job Brief: ${found.label}`,
      };
    });
  } else {
    const cloned = migrateSavedUasDraft(
      JSON.parse(JSON.stringify(found.data)) as UasPreflightData,
    );
    setState((prev) => {
      persistValue(STORAGE_KEYS.uasDraft, cloned);
      return {
        ...prev,
        activeTab: 'uas',
        uas: cloned,
        statusBanner: `Reopened Drone Pre-Flight: ${found.label}`,
      };
    });
  }

  return found;
}

function duplicateSavedBrief(id: string): JobBriefingData | null {
  const found = state.history.find(
    (item): item is SavedBriefRecord => item.id === id && item.kind === 'brief',
  );
  if (!found) return null;

  const today = getLocalDateYmd();
  const sanitized: JobBriefingData = {
    ...sanitizeBriefForDuplicate(found.data, today),
    jobNumber: found.data.jobNumber ?? '',
  };
  setState((prev) => {
    persistValue(STORAGE_KEYS.briefDraft, sanitized);
    return {
      ...prev,
      activeTab: 'brief',
      brief: sanitized,
      statusBanner: `Duplicated Job Brief (safety ticks cleared): ${found.label}`,
    };
  });
  return sanitized;
}

function duplicateSavedUas(id: string): UasPreflightData | null {
  const found = state.history.find(
    (item): item is SavedUasRecord => item.id === id && item.kind === 'uas',
  );
  if (!found) return null;

  const today = getLocalDateYmd();
  const time12 = formatLocalTime12();
  const loc = state.device.locationLabel.trim();
  const locTime = loc ? `${loc} — ${time12}` : time12;
  const sanitized: UasPreflightData = {
    ...migrateSavedUasDraft(sanitizeUasForDuplicate(found.data, today, locTime)),
    jobNumber: found.data.jobNumber ?? '',
  };

  setState((prev) => {
    persistValue(STORAGE_KEYS.uasDraft, sanitized);
    return {
      ...prev,
      activeTab: 'uas',
      uas: sanitized,
      statusBanner: `Duplicated Drone Pre-Flight (24 checks reset): ${found.label}`,
    };
  });
  return sanitized;
}

function deleteSavedRecord(id: string): void {
  setState((prev) => {
    const nextHistory = prev.history.filter((item) => item.id !== id);
    persistValue(STORAGE_KEYS.history, nextHistory);
    return {
      ...prev,
      history: nextHistory,
      statusBanner: 'Deleted saved checklist.',
    };
  });
}

function exportPrivateTemplateJson(): string {
  const payload: PrivateTeamTemplateFile = {
    schemaVersion: 1,
    template: state.profile.template,
    supervisors: state.profile.supervisors,
    crewRoster: state.profile.crewRoster,
    droneFleet: state.profile.droneFleet,
  };
  return JSON.stringify(payload, null, 2);
}

function importPrivateTemplateJson(rawJson: string): { ok: boolean; error?: string } {
  try {
    const parsed = JSON.parse(rawJson) as Partial<PrivateTeamTemplateFile>;
    if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== 1) {
      return { ok: false, error: 'Invalid team template file (expected schemaVersion: 1).' };
    }

    updateProfile((prev) => ({
      ...prev,
      template: parsed.template ? mergeTemplate(prev.template, parsed.template) : prev.template,
      supervisors: Array.isArray(parsed.supervisors) ? parsed.supervisors : prev.supervisors,
      crewRoster: Array.isArray(parsed.crewRoster) ? parsed.crewRoster : prev.crewRoster,
      droneFleet:
        Array.isArray(parsed.droneFleet) && parsed.droneFleet.length > 0
          ? parsed.droneFleet
          : prev.droneFleet,
    }));

    setStatusBanner('Private Team Template imported successfully.');
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to parse JSON template.',
    };
  }
}

function exportHistoryJson(): string {
  return JSON.stringify(
    {
      schemaVersion: 1,
      exportedAtIso: new Date().toISOString(),
      records: state.history,
    },
    null,
    2,
  );
}

function importHistoryJson(
  rawJson: string,
): { ok: boolean; importedCount: number; error?: string } {
  try {
    const parsed = JSON.parse(rawJson) as
      | { records?: SavedChecklistRecord[] }
      | SavedChecklistRecord[];
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.records)
        ? parsed.records
        : null;

    if (!list) {
      return { ok: false, importedCount: 0, error: 'Backup JSON does not contain a valid records list.' };
    }

    const valid = list.filter(
      (item): item is SavedChecklistRecord =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        (item.kind === 'brief' || item.kind === 'uas') &&
        Boolean(item.data),
    );

    const existingIds = new Set(state.history.map((r) => r.id));
    const additions = valid.filter((r) => !existingIds.has(r.id));

    setState((prev) => {
      const nextHistory = [...additions, ...prev.history].sort((a, b) =>
        b.savedAtIso.localeCompare(a.savedAtIso),
      );
      persistValue(STORAGE_KEYS.history, nextHistory);
      return {
        ...prev,
        history: nextHistory,
        statusBanner: `Restored ${additions.length} checklist record(s).`,
      };
    });

    return { ok: true, importedCount: additions.length };
  } catch (err) {
    return {
      ok: false,
      importedCount: 0,
      error: err instanceof Error ? err.message : 'Invalid backup JSON.',
    };
  }
}

function exportHistoryCsv(): string {
  const headers = [
    'ID',
    'Type',
    'Date',
    'Saved At',
    'Label',
    'Lead / PIC',
    'Location',
    'Work Order / Project',
    'Task / Aircraft',
    'Status / Summary',
  ];

  const rows = state.history.map((record) => {
    if (record.kind === 'brief') {
      const status = record.data.finalized
        ? 'FINALIZED'
        : record.data.riskRows.some((r) => r.after === 'HIGH')
          ? 'RED STOP'
          : 'DRAFT';
      return [
        record.id,
        'Job Brief',
        record.data.date,
        record.savedAtIso,
        record.label,
        record.data.personGivingBrief,
        record.data.jobLocation,
        record.data.workOrderNo,
        record.data.taskNo,
        status,
      ].map(sanitizeCsvCell);
    }

    const passCount = record.data.rows.filter((r) => r.status === 'PASS' || r.status === 'NA').length;
    const stopCount = record.data.rows.filter((r) => r.status === 'STOP').length;
    const status = stopCount > 0 ? `STOP (${stopCount})` : `${passCount}/${record.data.rows.length} CHECKED`;
    const model =
      record.data.uasModel === 'Other' && record.data.uasModelOther
        ? record.data.uasModelOther
        : record.data.uasModel;

    return [
      record.id,
      'Drone Pre-Flight',
      record.data.date,
      record.savedAtIso,
      record.label,
      record.data.pilotInCommand,
      record.data.locationTime,
      record.data.projectNoDesc,
      model,
      status,
    ].map(sanitizeCsvCell);
  });

  return [headers.map(sanitizeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

export function resetChecklistStoreForTests(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      for (const key of Object.values(STORAGE_KEYS)) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // ignore
  }
  state = buildInitialState(true);
  emit();
}

const storeActions = {
  setActiveTab,
  setStatusBanner,
  clearStatusBanner,
  updateBrief,
  updateUas,
  updateProfile,
  updateTemplate,
  addSupervisor,
  addCrewMember,
  rememberRecentValue,
  saveCurrentBrief,
  saveCurrentUas,
  resetBrief,
  resetUas,
  refreshWeather,
  refreshAirspace,
  applySharedLocation,
  refreshDeviceLocation,
  reopenSavedRecord,
  duplicateSavedBrief,
  duplicateSavedUas,
  deleteSavedRecord,
  exportPrivateTemplateJson,
  importPrivateTemplateJson,
  exportHistoryJson,
  importHistoryJson,
  exportHistoryCsv,
};

export type ChecklistStoreApi = ChecklistStoreSnapshot & typeof storeActions;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): ChecklistStoreSnapshot {
  return state;
}

export const checklistStore = {
  getState: getSnapshot,
  subscribe,
  ...storeActions,
};

export function useChecklistStore(): ChecklistStoreApi {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return {
    ...snapshot,
    ...storeActions,
  };
}
