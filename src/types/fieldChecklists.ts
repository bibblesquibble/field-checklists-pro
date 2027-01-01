export type ActiveChecklistTab = 'brief' | 'uas';

export type YesNa = 'PENDING' | 'YES' | 'NA';
export type HealthFlag = 'N' | 'Y';
export type RiskLevel = 'LOW' | 'MED' | 'HIGH';
export type DroneCheckStatus = 'PENDING' | 'PASS' | 'STOP' | 'NA';

export type JobPresetKey =
  | 'boundaryStaking'
  | 'boreRouteStaking'
  | 'utilityStaking'
  | 'topo'
  | 'custom';

export type SiteContextOption = 'standard' | 'activeSubstation' | 'other';

export interface CrewMember {
  id: string;
  name: string;
  initials: string;
  role: 'Party Chief / PIC' | 'Survey Tech' | 'UAS Pilot' | 'VO' | 'Supervisor' | 'Other';
  phone: string;
  faaPart107Cert?: string;
}

export interface SupervisorEntry {
  id: string;
  name: string;
  phone: string;
  initials: string;
}

export interface MadTableRow {
  voltageLabel: string; // e.g. 'Up to 50 kV' or '138 kV'
  madText: string; // Primary / Unqualified or single MAD distance text (kept for v1.0 compatibility)
  unqualifiedText?: string; // Optional explicit Unqualified Clearance column (falls back to madText if blank)
  phaseToGroundText?: string; // Optional Qualified Phase-to-Ground column
  phaseToPhaseText?: string; // Optional Qualified Phase-to-Phase column
  notes?: string; // Optional short note (e.g. 'Avoid contact')
}

export interface TemplateConfig {
  companyName: string; // default 'Your Company'
  companyLogoDataUrl: string | null; // auto-trimmed white-backed JPEG base64
  uasFormCode: string; // default '' (hidden on PDF when blank)
  uasFooterNote: string; // default '' (hidden on PDF when blank)
  briefFormTitle: string; // default 'Field Job Briefing Tool'
  briefFormCode: string; // default '' (optional custom form code via private template; hidden when blank)
  briefEmergencyPhone: string; // default '9-1-1'
  briefDispatchPhone: string; // default '' (e.g. OCC phone via private template; tap-to-call when set)
  briefLegalFooter: string; // default '' (hidden on PDF when blank)
  madLookupTable: MadTableRow[];
  madTableTitle?: string; // default '' -> renders 'ALL MAD DISTANCES' on PDF strip when blank
  madTableEffectiveDate?: string; // default '' (e.g. 'Eff. 01/01/2027')
  madTableSourceNote?: string; // default '' (e.g. 'Verify current utility MAD card')
  madTableUserCleared?: boolean; // true only when user explicitly cleared/emptied MAD table
}

export interface DroneFleetEntry {
  id: string;
  name: string;
  airframeType: 'ROTARY' | 'FIXED_WING';
  defaultFlightMode: FlightModeOption;
  remoteIdMode: 'BUILT_IN' | 'EXTERNAL_BEACON';
  removablePayloadLanyard: boolean;
  defaultFaaRegNo: string;
  defaultRthFt: string;
}

export type FilenameDateFormat = 'MMDDYYYY' | 'YYYY-MM-DD' | 'MM-DD-YYYY';
export type FilenameSeparator = '-' | '_';

export interface ProfileSettings {
  template: TemplateConfig;
  activeUserId: string | null;
  pilotBrieferName: string;
  defaultInitials: string;
  faaRegNo: string; // Pilot FAA Part 107 / Reg No remembered on device
  defaultVoName: string;
  crewRoster: CrewMember[];
  supervisors: SupervisorEntry[];
  droneFleet: DroneFleetEntry[];
  recentJobNumbers?: string[];
  filenameDateFormat?: FilenameDateFormat;
  filenameSeparator?: FilenameSeparator;
  filenameUppercase?: boolean;
  recentWorkOrders: string[];
  recentTasks: string[];
  recentLocations: string[];
  recentProjects: string[];
  recentClearances: string[];
  recentCircuits: string[];
  recentEquipment: string[];
}

export interface WeatherSnapshot {
  fetchedAtIso: string;
  targetDate: string; // YYYY-MM-DD
  tempF: number | null;
  skyCondition: string;
  weatherCode: number | null;
  precipProbPct: number | null;
  precipRateInHr: number | null;
  windSpeedMph: number | null;
  windGustMph: number | null;
  wind3HrForecastMph: number | null;
  visibilityMi: number | null;
  cloudCoverPct: number | null;
  sunriseLocal: string | null;
  sunsetLocal: string | null;
  civilTwilightEndLocal: string | null;
  source: 'open-meteo' | 'cached' | 'manual';
}

export interface AirspaceShelf {
  cls: string;
  name: string;
  localType: string;
  lowerVal: number | null;
  lowerCode: string;
  upperVal: number | null;
  isSurface0To400: boolean;
}

export interface AirspaceSnapshot {
  fetchedAtIso: string;
  lat: number;
  lon: number;
  surfaceClass: string; // 'Class G' | 'Class E' | 'Class D' | 'Class C' | 'Class B' | 'Special/TFR'
  verdict: 'GREEN' | 'AMBER' | 'RED';
  verdictTitle: string;
  laancRequired: boolean;
  laancCeilingFt: number | null;
  controllingAirportIcao: string;
  controllingAirportName: string;
  laancEnabled: boolean;
  overlyingShelves: AirspaceShelf[];
  specialUseAlerts: string[];
  nsufrAlerts: string[];
  nearestAirportIcao: string;
  nearestAirportName: string;
  nearestAirportDistNm: number | null;
  nearestAirportBearingDeg: number | null;
  sourceStatus: Record<string, 'ok' | 'empty' | 'error'>;
}

export interface DeviceContext {
  date: string; // YYYY-MM-DD local auto
  time: string; // HH:mm local auto
  locationLabel: string;
  latitude: number | null;
  longitude: number | null;
  gpsAccuracyM: number | null;
  locationSource: 'auto-gps' | 'shared-pin' | 'manual' | 'none';
  weather: WeatherSnapshot | null;
  airspace: AirspaceSnapshot | null;
}

export interface CrewInitialRow {
  id: string;
  name: string;
  initials: string;
  firstBrief: boolean;
  firstBriefAt: string | null;
  secondBrief: boolean;
  secondBriefAt: string | null;
  jobLocations: string;
}

export interface WorkerAlterationRow {
  id: string;
  name: string;
  initials: string;
  action: 'JOINED' | 'LEFT';
  timeLocal: string;
  note: string;
}

export type PpeKey =
  | 'basePpe'
  | 'baseFr'
  | 'cal20'
  | 'rubberGlovesAndSleeves'
  | 'rubberGloves'
  | 'fallProtection'
  | 'highVisVest'
  | 'faceShieldGoggles'
  | 'hearingProtection'
  | 'properFootwear'
  | 'respiratoryProtection'
  | 'properWorkGloves';

export type MitigationToolKey =
  | 'testEquipment'
  | 'o2GasMonitors'
  | 'thermalImaging'
  | 'lineOfFireAboveKit'
  | 'blowerVentilator'
  | 'liveLineTools'
  | 'conesSignsBarricades'
  | 'rubberGoods'
  | 'rulesToDigByShoring'
  | 'rigidBarriers'
  | 'rescueDevicesWindlass'
  | 'loadSecurement'
  | 'reviewWorkProcedures'
  | 'eventFreeToolbook'
  | 'vehicleGround';

export type EnvironmentalKey =
  | 'leakingEquipment'
  | 'spillKitTransformerBag'
  | 'pcbsPresent'
  | 'sf6Gas'
  | 'mercury'
  | 'waterwaysWetlands'
  | 'properPumpingManhole'
  | 'vehicleIdling';

export interface RiskRowState {
  id: 'workArea' | 'seasonal' | 'energySources' | 'lineOfFire' | 'errorTraps';
  title: string;
  subHazards: string[];
  selectedSubHazards: string[];
  before: RiskLevel;
  mitigationNotes: string;
  after: RiskLevel;
}

export interface QualityReviewBlock {
  postJobBriefing: YesNa;
  followUpRequired: YesNa;
  comments: string;
  initials: string;
  date: string;
}

export interface EffectiveInsulationPeerCheck {
  na: boolean;
  primary: boolean;
  secondary: boolean;
  equipment: boolean;
  equipmentType: string;
  peerInitials: string;
  date: string;
}

export interface JobBriefZopLoto {
  masterNa: boolean; // default true
  clearanceReviewed: YesNa;
  clearanceOrderNo: string;
  madRequirements: string;
  lineFeederCircuitNo: string;
  voltages: string;
  lockoutTagsNeeded: YesNa;
  equipmentNo: string;
  lockoutTagsPlaced: YesNa;
  zopEstablished: YesNa;
  zopAccepted: YesNa;
  testedDeenergized: YesNa;
  equipmentGrounded: YesNa;
  undispatchedGrounds: YesNa;
  numGrounds: string;
  workersAlterationNa: boolean;
  workersAlterationRows: WorkerAlterationRow[];
  workersAlterationNotes: string;
  nonElectricalHazardsIsolated: YesNa;
  nonElectricalHazardTags: string[];
}

export interface JobBriefingData {
  jobNumber?: string;
  workOrderNo: string;
  taskNo: string;
  date: string;
  jobLocation: string;
  jobDescription: string;
  activePreset: JobPresetKey;
  siteContext: SiteContextOption; // default 'standard'; 'activeSubstation' layers MAD/FR notes cleanly onto any job!
  siteContextOther: string;
  includeAllMadDistances?: boolean; // default false; auto-enabled on activeSubstation
  allMadReviewed?: YesNa; // default 'PENDING', NEVER auto-set to 'YES'
  substationAutoSetIncludeAllMad?: boolean; // tracks auto-toggle so reverting to standard cleans up without overriding manual toggles
  supervisorId: string;
  supervisorName: string;
  supervisorPhone: string;
  personGivingBrief: string;
  walkDownComplete: YesNa;
  specialHealthConcerns: HealthFlag; // default 'N'
  specialHealthNotes: string;
  specialHealthKeepPrivate: boolean;
  erpRescueNotes: string; // default 'GET TO TRUCK & DIAL 911'
  erpRescueTags: string[];
  erpVerified: YesNa;
  crewRows: CrewInitialRow[];
  zop: JobBriefZopLoto;
  midShiftNa: boolean;
  midShiftDetails: string;
  starNa: boolean;
  starGloveChange: string;
  starDetails: string; // default 'AVOID SLIPS, TRIPS & FALLS'
  conditionChangeNa: boolean;
  conditionChangeDetails: string;
  picReview: QualityReviewBlock;
  supervisorReview: QualityReviewBlock;
  ppe: Record<PpeKey, boolean>;
  rubberGloveClass: string;
  ppeOther: string;
  mitigationTools: Record<MitigationToolKey, boolean>;
  conesLightsSuffix: boolean;
  mitigationToolsOther: string;
  environmentalMasterNa: boolean; // default true
  environmental: Record<EnvironmentalKey, boolean>;
  environmentalOther: string;
  safetyForLifeDiscussed: boolean;
  riskRows: RiskRowState[];
  peerCheck: EffectiveInsulationPeerCheck;
  redStopSupervisorCallLogged: boolean;
  redStopCallTimestamp: string | null;
  redStopCallNotes: string;
  finalized: boolean;
  finalizedAt: string | null;
}

export type AircraftOption = 'DJI M300 RTK' | 'Parrot Anafi UKR' | 'DJI Phantom' | 'Other';
export type MissionPurposeOption =
  | 'Construction'
  | 'Marketing'
  | 'Topo/Photogrammetry'
  | 'Topo/LiDAR'
  | 'Other';
export type FlightModeOption =
  | 'DJI Pilot'
  | 'DJI Go'
  | 'eMotion'
  | 'Litchi'
  | 'FreeFlight'
  | 'Other';

export interface UasChecklistRow {
  id: string;
  section: 'preStart' | 'motorStart';
  no: string; // Exact rev3 numbers: '1a', '1b', '2'..'17', and '1'..'6'
  item: string;
  acceptableCondition: string;
  status: DroneCheckStatus;
  allowNa: boolean;
}

export interface UasPreflightData {
  jobNumber?: string;
  // Exact rev3 Header Block
  pilotInCommand: string;
  faaRegNo: string;
  date: string; // YYYY-MM-DD auto
  observer: string;
  uasModel: AircraftOption;
  uasModelOther: string;
  airframeType: 'ROTARY' | 'FIXED_WING';
  remoteIdMode: 'BUILT_IN' | 'EXTERNAL_BEACON';
  projectNoDesc: string;
  locationTime: string; // auto-populated "Location — hh:mm AM/PM"
  purposeOfFlight: MissionPurposeOption;
  purposeOther: string;

  // Exact rev3 Restricted Airspace Block
  restrictedAirspaceAuth: string; // default 'NA' or LAANC Auth #
  restrictedAuthorizedBy: string;
  restrictedAuthorizedTitle: string;

  // Inline rev3 Item Sub-Fields (1a, 2, 9, 14, 15)
  planApprovedBy: string; // Item 1a
  weatherWind: string; // Item 2 auto-populated from Open-Meteo
  weatherTemp: string; // Item 2 auto-populated
  weatherPrecip: string; // Item 2 auto-populated
  weatherForecastLt15: string; // Item 2 3-hr forecast mph
  sensorApprovedBy: string; // Item 9
  rthAltitudeFt: string; // Item 14
  flightMode: FlightModeOption; // Item 15 dropdown
  flightModeOther: string;

  // Exact 24 rows (18 Pre-Start: 1a, 1b, 2..17 + 6 Motor Start: 1..6)
  rows: UasChecklistRow[];

  // Compact Notes (squeezed cleanly onto bottom of Page 1!)
  notes: string;
  airspaceAttachedNoted: boolean;
  laancApprovalRef: string;
  plannedAglFt: string;
}

export interface SavedBriefRecord {
  id: string;
  kind: 'brief';
  savedAtIso: string;
  label: string;
  data: JobBriefingData;
  templateSnapshot: TemplateConfig;
}

export interface SavedUasRecord {
  id: string;
  kind: 'uas';
  savedAtIso: string;
  label: string;
  data: UasPreflightData;
  weatherSnapshot: WeatherSnapshot | null;
  airspaceSnapshot: AirspaceSnapshot | null;
  templateSnapshot: TemplateConfig;
}

export type SavedChecklistRecord = SavedBriefRecord | SavedUasRecord;

export interface PrivateTeamTemplateFile {
  schemaVersion: 1;
  template: Partial<TemplateConfig>;
  supervisors?: SupervisorEntry[];
  crewRoster?: CrewMember[];
  droneFleet?: DroneFleetEntry[];
}

export function getBriefRedStopRows(brief: JobBriefingData): RiskRowState[] {
  return brief.riskRows.filter((row) => row.after === 'HIGH');
}

export function isBriefRedStopActive(brief: JobBriefingData): boolean {
  return getBriefRedStopRows(brief).length > 0;
}

export function canFinalizeBrief(brief: JobBriefingData): boolean {
  return !isBriefRedStopActive(brief) || brief.redStopSupervisorCallLogged;
}

export function sanitizeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  const trimmed = s.replace(/\r?\n/g, ' ');
  const isNegNum = /^-\d+(\.\d+)?$/.test(trimmed.trim());
  const safe = !isNegNum && /^[=+\-@\t\r]/.test(trimmed) ? "'" + trimmed : trimmed;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function sanitizeJobNumberForFilename(raw: string): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  return s
    // Replace path separators, illegal OS chars, and all whitespace with underscore (ZERO spaces)
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    // Keep only alphanumerics, periods, hyphens, and underscores
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    // Collapse repeated dots (blocks path traversal `..`), underscores, and hyphens
    .replace(/\.{2,}/g, '.')
    .replace(/_+/g, '_')
    .replace(/-+/g, '-')
    // Clean up awkward underscore/dot/hyphen boundaries like `._` or `_.`
    .replace(/\._+/g, '_')
    .replace(/_+\./g, '_')
    // Trim leading/trailing dots, dashes, underscores
    .replace(/^[._-]+|[._-]+$/g, '');
}

function cleanInitialsToken(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/[^A-Za-z0-9]+/g, '')
    .toUpperCase()
    .slice(0, 5);
}

export function deriveInitialsForFilename(
  fullName: string,
  crewRoster?: CrewMember[],
  fallbackInitials?: string
): string {
  const trimmed = String(fullName ?? '').trim();

  // 1st: Match crew roster entry by case-insensitive name
  if (trimmed && Array.isArray(crewRoster)) {
    const lower = trimmed.toLowerCase();
    const match = crewRoster.find(
      (m) => m.name && m.name.trim().toLowerCase() === lower && m.initials?.trim()
    );
    if (match) {
      const cleaned = cleanInitialsToken(match.initials);
      if (cleaned) return cleaned;
    }
  }

  // 2nd: Already 2-4 short letters (e.g. "cr" / "CR")
  if (trimmed && /^[A-Za-z]{2,4}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }

  // 3rd: Derive uppercase initials from words of fullName
  if (trimmed) {
    const words = trimmed
      .split(/[^A-Za-z0-9]+/)
      .map((w) => w.trim())
      .filter(Boolean);
    if (words.length > 0) {
      const derived = words
        .map((w) => w[0])
        .join('')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 5);
      if (derived) return derived;
    }
  }

  // 4th: Fallback initials
  return cleanInitialsToken(fallbackInitials);
}

export function formatFilenameDate(
  isoDate: string,
  format: FilenameDateFormat = 'MMDDYYYY'
): string {
  let yyyy: string;
  let mm: string;
  let dd: string;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate ?? '').trim());
  if (match) {
    yyyy = match[1];
    mm = match[2];
    dd = match[3];
  } else {
    const now = new Date();
    yyyy = String(now.getFullYear());
    mm = String(now.getMonth() + 1).padStart(2, '0');
    dd = String(now.getDate()).padStart(2, '0');
  }

  if (format === 'YYYY-MM-DD') {
    return `${yyyy}-${mm}-${dd}`;
  }
  if (format === 'MM-DD-YYYY') {
    return `${mm}-${dd}-${yyyy}`;
  }
  return `${mm}${dd}${yyyy}`;
}

export function extractLeadingJobToken(projectDesc: string): string {
  const trimmed = String(projectDesc ?? '').trim();
  if (!trimmed) return '';
  const m = /^([A-Za-z0-9][A-Za-z0-9._-]*\d[A-Za-z0-9._-]*)(?:\s*[-–—:|/]\s+|\s+|$)/.exec(trimmed);
  if (m && m[1]) {
    return sanitizeJobNumberForFilename(m[1]);
  }
  return sanitizeJobNumberForFilename(trimmed);
}

export function buildBriefFilename(
  brief: JobBriefingData,
  profile?: Partial<ProfileSettings>
): string {
  const jobRaw =
    brief.jobNumber?.trim() || brief.taskNo?.trim() || brief.workOrderNo?.trim() || 'JOB';
  const jobPart = sanitizeJobNumberForFilename(jobRaw) || 'JOB';
  const dateFmt: FilenameDateFormat = profile?.filenameDateFormat ?? 'MMDDYYYY';
  const sep: FilenameSeparator = profile?.filenameSeparator === '_' ? '_' : '-';
  const uppercase = profile?.filenameUppercase !== false;

  const datePart = formatFilenameDate(brief.date, dateFmt);
  const initialsPart = deriveInitialsForFilename(
    brief.personGivingBrief || '',
    profile?.crewRoster,
    brief.crewRows?.[0]?.initials || profile?.defaultInitials || ''
  );

  const parts = [jobPart, 'JOB_BRIEF', datePart];
  if (initialsPart) parts.push(initialsPart);

  let stem = parts.join(sep).replace(/\s+/g, '_');
  if (uppercase) {
    stem = stem.toUpperCase();
  }
  return `${stem}.pdf`;
}

export function buildUasFilename(
  uas: UasPreflightData,
  profile?: Partial<ProfileSettings>
): string {
  let jobPart = '';
  if (uas.jobNumber?.trim()) {
    jobPart = sanitizeJobNumberForFilename(uas.jobNumber);
  } else if (uas.projectNoDesc?.trim()) {
    jobPart = extractLeadingJobToken(uas.projectNoDesc);
  } else if (uas.uasModel?.trim()) {
    jobPart = sanitizeJobNumberForFilename(uas.uasModel);
  }
  if (!jobPart) jobPart = 'PREFLIGHT';

  const dateFmt: FilenameDateFormat = profile?.filenameDateFormat ?? 'MMDDYYYY';
  const sep: FilenameSeparator = profile?.filenameSeparator === '_' ? '_' : '-';
  const uppercase = profile?.filenameUppercase !== false;

  const datePart = formatFilenameDate(uas.date, dateFmt);
  const initialsPart = deriveInitialsForFilename(
    uas.pilotInCommand || '',
    profile?.crewRoster,
    profile?.defaultInitials || ''
  );

  const parts = [jobPart, 'PREFLIGHT_CHECKLIST', datePart];
  if (initialsPart) parts.push(initialsPart);

  let stem = parts.join(sep).replace(/\s+/g, '_');
  if (uppercase) {
    stem = stem.toUpperCase();
  }
  return `${stem}.pdf`;
}
