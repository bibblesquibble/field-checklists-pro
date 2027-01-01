import type {
  CrewInitialRow,
  DeviceContext,
  EnvironmentalKey,
  JobBriefingData,
  JobPresetKey,
  MadTableRow,
  MitigationToolKey,
  PpeKey,
  ProfileSettings,
  QualityReviewBlock,
  RiskRowState,
  SiteContextOption,
  TemplateConfig,
} from '../types/fieldChecklists';

export const SUBSTATION_ENERGY_NOTE =
  "ACTIVE SUBSTATION — OBSERVE MAD / DON'T TOUCH ANYTHING / WEAR FR LONG SLEEVES";
export const SUBSTATION_STAR_NOTE = "OBSERVE MAD — DON'T TOUCH ANYTHING";
export const SUBSTATION_MAD_DEFAULT = '10 ft 0 in (Unqualified / Survey Default)';
export const SUBSTATION_ALL_MAD_TEXT = 'ALL MAD DISTANCES (See Table Below)';

export const DEFAULT_ERP_RESCUE_NOTE = 'GET TO TRUCK & DIAL 911';
export const DEFAULT_STAR_NOTE = 'AVOID SLIPS, TRIPS & FALLS';
export const DEFAULT_ERROR_TRAPS_NOTE =
  'PACE YOURSELF, TAKE BREAKS — MONITOR FOR CHANGING CONDITIONS & REASSESS AS NECESSARY';

/**
 * Verified federal 10-row OSHA Combined MAD Baseline:
 * - Unqualified clearance: 29 CFR 1926.1408 Table A
 * - Qualified P-G & P-P: 29 CFR 1910.269 Tables R-6 & R-7 / 1926.960 Tables V-5 & V-6
 *   (valid at elevations <= 900 m / 3,000 ft, rounded UP to the nearest inch).
 */
export const OSHA_COMBINED_MAD_METADATA = {
  madTableTitle: 'OSHA MAD BASELINE (Eff. 01/01/2027 — Verify Utility Card)',
  madTableEffectiveDate: 'Eff. 01/01/2027',
  madTableSourceNote:
    '1926.1408 Table A (Unqual) / 1910.269 R-6 & R-7 (Qual, <=3000 ft) — Rounded UP',
} as const;

export const OSHA_COMBINED_MAD_BASELINE: MadTableRow[] = [
  {
    voltageLabel: '50V-300V (120/240V)',
    madText: '10 ft 0 in',
    unqualifiedText: '10 ft 0 in',
    phaseToGroundText: 'Avoid Contact',
    phaseToPhaseText: 'Avoid Contact',
    notes: '1926.1408 / R-6',
  },
  {
    voltageLabel: '301V-750V (480V)',
    madText: '10 ft 0 in',
    unqualifiedText: '10 ft 0 in',
    phaseToGroundText: '1 ft 1 in',
    phaseToPhaseText: '1 ft 1 in',
    notes: '1926.1408 / R-6',
  },
  {
    voltageLabel: '751V-5.0 kV (4 kV)',
    madText: '10 ft 0 in',
    unqualifiedText: '10 ft 0 in',
    phaseToGroundText: '2 ft 1 in',
    phaseToPhaseText: '2 ft 1 in',
    notes: '1926.1408 / R-6',
  },
  {
    voltageLabel: '5.1-15.0 kV (12/13.8 kV)',
    madText: '10 ft 0 in',
    unqualifiedText: '10 ft 0 in',
    phaseToGroundText: '2 ft 2 in',
    phaseToPhaseText: '2 ft 3 in',
    notes: '1926.1408 / R-6',
  },
  {
    voltageLabel: '15.1-36.0 kV (34.5 kV)',
    madText: '10 ft 0 in',
    unqualifiedText: '10 ft 0 in',
    phaseToGroundText: '2 ft 7 in',
    phaseToPhaseText: '3 ft 0 in',
    notes: '1926.1408 / R-6',
  },
  {
    voltageLabel: '36.1-46.0 kV',
    madText: '10 ft 0 in',
    unqualifiedText: '10 ft 0 in',
    phaseToGroundText: '2 ft 10 in',
    phaseToPhaseText: '3 ft 3 in',
    notes: '1926.1408 / R-6',
  },
  {
    voltageLabel: '46.1-72.5 kV (69 kV)',
    madText: '15 ft 0 in',
    unqualifiedText: '15 ft 0 in',
    phaseToGroundText: '3 ft 4 in',
    phaseToPhaseText: '4 ft 0 in',
    notes: '1926.1408 / R-6',
  },
  {
    voltageLabel: '121.1-145 kV (138 kV)',
    madText: '15 ft 0 in',
    unqualifiedText: '15 ft 0 in',
    phaseToGroundText: '4 ft 4 in',
    phaseToPhaseText: '5 ft 5 in',
    notes: '1926.1408 / R-7',
  },
  {
    voltageLabel: '242.1-362 kV (345 kV)',
    madText: '20 ft 0 in',
    unqualifiedText: '20 ft 0 in',
    phaseToGroundText: '11 ft 3 in',
    phaseToPhaseText: '18 ft 2 in',
    notes: '1926.1408 / R-7',
  },
  {
    voltageLabel: '550.1-800 kV (765 kV)',
    madText: '45 ft 0 in',
    unqualifiedText: '45 ft 0 in',
    phaseToGroundText: '22 ft 7 in',
    phaseToPhaseText: '37 ft 5 in',
    notes: '1926.1408 / R-7',
  },
];

/**
 * Public verified federal 29 CFR 1926.1408 Table A baseline (conservative
 * equipment / unqualified clearance). Offered ONLY as an opt-in preset button
 * in Setup — never forced as a proprietary utility table.
 */
export const OSHA_TABLE_A_UNQUALIFIED_BASELINE: MadTableRow[] = [
  {
    voltageLabel: 'Up to 50 kV',
    madText: '10 ft 0 in',
    unqualifiedText: '10 ft 0 in',
    notes: 'OSHA 1926.1408 Table A',
  },
  {
    voltageLabel: 'Over 50 to 200 kV',
    madText: '15 ft 0 in',
    unqualifiedText: '15 ft 0 in',
    notes: 'OSHA 1926.1408 Table A',
  },
  {
    voltageLabel: 'Over 200 to 350 kV',
    madText: '20 ft 0 in',
    unqualifiedText: '20 ft 0 in',
    notes: 'OSHA 1926.1408 Table A',
  },
  {
    voltageLabel: 'Over 350 to 500 kV',
    madText: '25 ft 0 in',
    unqualifiedText: '25 ft 0 in',
    notes: 'OSHA 1926.1408 Table A',
  },
  {
    voltageLabel: 'Over 500 to 750 kV',
    madText: '35 ft 0 in',
    unqualifiedText: '35 ft 0 in',
    notes: 'OSHA 1926.1408 Table A',
  },
  {
    voltageLabel: 'Over 750 to 1,000 kV',
    madText: '45 ft 0 in',
    unqualifiedText: '45 ft 0 in',
    notes: 'OSHA 1926.1408 Table A',
  },
];

export function formatCompactMadSummary(rows: MadTableRow[]): string {
  if (!Array.isArray(rows) || rows.length === 0) return '';
  return rows
    .map((row) => {
      const voltage = (row.voltageLabel || '').trim();
      const primary = (row.unqualifiedText || '').trim() || (row.madText || '').trim();
      const pg = (row.phaseToGroundText || '').trim();
      const pp = (row.phaseToPhaseText || '').trim();
      const detailParts: string[] = [];
      if (primary) detailParts.push(primary);
      if (pg) detailParts.push(`P-G ${pg}`);
      if (pp) detailParts.push(`P-P ${pp}`);
      const detail = detailParts.join(' / ');
      if (!voltage && !detail) return '';
      if (!voltage) return detail;
      if (!detail) return voltage;
      return `${voltage}: ${detail}`;
    })
    .filter(Boolean)
    .join(' · ');
}

export function parseMadRowsFromDelimitedText(raw: string): MadTableRow[] {
  const lines = String(raw ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const parsed: MadTableRow[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    // Support tab-delimited (spreadsheet paste) or comma-delimited CSV
    const delimiter = line.includes('\t') ? '\t' : ',';
    const cells = line
      .split(delimiter)
      .map((c) => c.trim().replace(/^"(.*)"$/, '$1').trim());

    if (cells.length < 2) continue;
    const voltageLabel = cells[0];
    const primaryMad = cells[1];
    if (!voltageLabel && !primaryMad) continue;

    // Skip obvious header row on line 0
    if (
      i === 0 &&
      /^voltage/i.test(voltageLabel) &&
      /(mad|unqual|clearance|distance)/i.test(primaryMad)
    ) {
      continue;
    }

    const row: MadTableRow = {
      voltageLabel,
      madText: primaryMad,
    };
    if (cells[2]) row.phaseToGroundText = cells[2];
    if (cells[3]) row.phaseToPhaseText = cells[3];
    if (cells[4]) row.notes = cells[4];
    if (row.phaseToGroundText || row.phaseToPhaseText) {
      row.unqualifiedText = primaryMad;
    }
    parsed.push(row);
  }
  return parsed;
}

export const DEFAULT_MAD_TABLE: MadTableRow[] = [
  {
    voltageLabel: 'Unqualified / Survey Default',
    madText: SUBSTATION_MAD_DEFAULT,
  },
  { voltageLabel: '<= 750V', madText: 'Avoid Contact (Qualified) / 10 ft 0 in (Unqualified)' },
  { voltageLabel: '751V - 15kV', madText: '2 ft 2 in' },
  { voltageLabel: '15.1kV - 36kV', madText: '2 ft 7 in' },
  { voltageLabel: '36.1kV - 46kV', madText: '2 ft 9 in' },
  { voltageLabel: '46.1kV - 72.5kV', madText: '3 ft 3 in' },
  { voltageLabel: '72.6kV - 138kV', madText: '4 ft 0 in' },
  { voltageLabel: '138.1kV - 345kV', madText: '8 ft 6 in' },
  { voltageLabel: '345.1kV - 765kV', madText: '15 ft 0 in' },
];

export const PPE_ITEMS: { key: PpeKey; label: string }[] = [
  { key: 'basePpe', label: 'Base PPE (Hard Hat, Safety Glasses, Boots)' },
  { key: 'baseFr', label: 'Base FR (Arc-Rated Clothing)' },
  { key: 'cal20', label: '20 Cal / Arc Flash Suit' },
  { key: 'rubberGlovesAndSleeves', label: 'Rubber Gloves & Sleeves' },
  { key: 'rubberGloves', label: 'Rubber Gloves' },
  { key: 'fallProtection', label: 'Fall Protection' },
  { key: 'highVisVest', label: 'High-Vis Vest / Gear' },
  { key: 'faceShieldGoggles', label: 'Face Shield / Goggles' },
  { key: 'hearingProtection', label: 'Hearing Protection' },
  { key: 'properFootwear', label: 'Proper Footwear' },
  { key: 'respiratoryProtection', label: 'Respiratory Protection' },
  { key: 'properWorkGloves', label: 'Proper Work Gloves' },
];

export const MITIGATION_TOOL_ITEMS: { key: MitigationToolKey; label: string }[] = [
  { key: 'testEquipment', label: 'Test Equipment' },
  { key: 'o2GasMonitors', label: 'O2 / Gas Monitors' },
  { key: 'thermalImaging', label: 'Thermal Imaging' },
  { key: 'lineOfFireAboveKit', label: 'Line of Fire Above Kit' },
  { key: 'blowerVentilator', label: 'Blower / Ventilator' },
  { key: 'liveLineTools', label: 'Live Line Tools' },
  { key: 'conesSignsBarricades', label: 'Cones / Signs / Barricades' },
  { key: 'rubberGoods', label: 'Rubber Goods' },
  { key: 'rulesToDigByShoring', label: 'Rules to Dig By / Shoring' },
  { key: 'rigidBarriers', label: 'Rigid Barriers' },
  { key: 'rescueDevicesWindlass', label: 'Rescue Devices / Windlass' },
  { key: 'loadSecurement', label: 'Load Securement' },
  { key: 'reviewWorkProcedures', label: 'Review Work Procedures' },
  { key: 'eventFreeToolbook', label: 'Event-Free Toolbook' },
  { key: 'vehicleGround', label: 'Vehicle Ground' },
];

export const ENVIRONMENTAL_ITEMS: { key: EnvironmentalKey; label: string }[] = [
  { key: 'leakingEquipment', label: 'Leaking Equipment' },
  { key: 'spillKitTransformerBag', label: 'Spill Kit / Transformer Bag' },
  { key: 'pcbsPresent', label: 'PCBs Present' },
  { key: 'sf6Gas', label: 'SF6 Gas' },
  { key: 'mercury', label: 'Mercury' },
  { key: 'waterwaysWetlands', label: 'Waterways / Wetlands' },
  { key: 'properPumpingManhole', label: 'Proper Pumping / Manhole' },
  { key: 'vehicleIdling', label: 'Vehicle Idling' },
];

export const JOB_PRESETS: Record<JobPresetKey, { label: string; description: string }> = {
  boundaryStaking: {
    label: 'Boundary & Staking',
    description: 'Boundary & Staking — property monument search, line clearing, and stakeout',
  },
  boreRouteStaking: {
    label: 'Bore Route Staking',
    description: 'Bore Route Staking — directional bore path alignment and corridor stakeout',
  },
  utilityStaking: {
    label: 'Utility Staking',
    description: 'Utility Staking — utility offset layout, pole/structure and corridor stakeout',
  },
  topo: {
    label: 'Topo',
    description: 'Topo — topographic field survey, ground control, and feature collection',
  },
  custom: {
    label: 'Other / Custom',
    description: '',
  },
};

export const ERP_QUICK_CHIPS: string[] = [
  DEFAULT_ERP_RESCUE_NOTE,
  'MUSTER AT TRUCK / SAFE ZONE',
  'FIRST AID KIT & AED LOCATION VERIFIED',
  'CELL SIGNAL / RADIO CHECKED',
  'NEAREST ER ROUTE IDENTIFIED',
];

export const NON_ELECTRICAL_LOTO_TAGS: string[] = [
  'Roadway / Traffic Control',
  'Underground Utilities Marked',
  'Heavy Equipment Clear Zone',
  'Stored Mechanical / Hydraulic Energy',
  'Pressurized Gas / Water Lines',
  'Overhead Loads / Cranes',
];

export const GLOVE_CLASS_OPTIONS: string[] = [
  '',
  'Class 00 (500V)',
  'Class 0 (1,000V)',
  'Class 1 (7,500V)',
  'Class 2 (17,000V)',
  'Class 3 (26,500V)',
  'Class 4 (36,000V)',
];

export const STAR_GLOVE_CHANGE_OPTIONS: string[] = [
  '',
  'N/A',
  'Ground-to-Ground',
  'Lock-to-Lock',
  'Before Entering MAD',
  'Task Transition',
];

export const NUM_GROUNDS_OPTIONS: string[] = ['', '0', '1', '2', '3', '4', '5', '6+'];

function getLocalYmdFallback(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createSurveyPpeState(): Record<PpeKey, boolean> {
  return {
    basePpe: true,
    baseFr: false,
    cal20: false,
    rubberGlovesAndSleeves: false,
    rubberGloves: false,
    fallProtection: false,
    highVisVest: true,
    faceShieldGoggles: false,
    hearingProtection: false,
    properFootwear: true,
    respiratoryProtection: false,
    properWorkGloves: false,
  };
}

export function createDefaultMitigationToolsState(): Record<MitigationToolKey, boolean> {
  return {
    testEquipment: false,
    o2GasMonitors: false,
    thermalImaging: false,
    lineOfFireAboveKit: false,
    blowerVentilator: false,
    liveLineTools: false,
    conesSignsBarricades: true,
    rubberGoods: false,
    rulesToDigByShoring: false,
    rigidBarriers: false,
    rescueDevicesWindlass: false,
    loadSecurement: false,
    reviewWorkProcedures: false,
    eventFreeToolbook: false,
    vehicleGround: false,
  };
}

export function createDefaultEnvironmentalState(): Record<EnvironmentalKey, boolean> {
  return {
    leakingEquipment: false,
    spillKitTransformerBag: false,
    pcbsPresent: false,
    sf6Gas: false,
    mercury: false,
    waterwaysWetlands: false,
    properPumpingManhole: false,
    vehicleIdling: false,
  };
}

export function createEmptyQualityReview(): QualityReviewBlock {
  return {
    postJobBriefing: 'PENDING',
    followUpRequired: 'PENDING',
    comments: '',
    initials: '',
    date: '',
  };
}

export function createDefaultRiskRows(): RiskRowState[] {
  return [
    {
      id: 'workArea',
      title: 'Work Area Protection',
      subHazards: [
        'Traffic / Roadway',
        'Pedestrians / Public',
        'Uneven Terrain / Brush',
        'Excavation / Trench',
        'Confined Space',
        'Heavy Equipment',
        'Parking / Backing',
      ],
      selectedSubHazards: ['Traffic / Roadway', 'Uneven Terrain / Brush'],
      before: 'LOW',
      mitigationNotes: 'Set cones/strobes, wear high-vis vest, maintain situational awareness.',
      after: 'LOW',
    },
    {
      id: 'seasonal',
      title: 'Seasonal Conditions',
      subHazards: [
        'Heat / Sun Exposure',
        'Cold / Wind Chill',
        'Slips / Trips / Falls',
        'High Winds',
        'Lightning / Storms',
        'Low Visibility / Glare',
        'Insects / Wildlife / Poisonous Plants',
      ],
      selectedSubHazards: ['Slips / Trips / Falls'],
      before: 'LOW',
      mitigationNotes: 'Hydrate, dress for weather, watch footing on wet/uneven ground.',
      after: 'LOW',
    },
    {
      id: 'energySources',
      title: 'Energy Sources',
      subHazards: [
        'Overhead Electric Lines',
        'Underground Utilities',
        'Active Substation / Energized Equipment',
        'Stored Mechanical / Tension',
        'Pressurized Gas / Water',
        'Hydraulic / Pneumatic',
        'Chemical / Thermal',
      ],
      selectedSubHazards: ['Overhead Electric Lines', 'Underground Utilities'],
      before: 'LOW',
      mitigationNotes: 'Identify overhead/underground utilities; maintain MAD clearance at all times.',
      after: 'LOW',
    },
    {
      id: 'lineOfFire',
      title: 'Line-Of-Fire',
      subHazards: [
        'Moving Vehicles / Traffic',
        'Driving Stakes / Hammering',
        'Heavy Equipment / Swing Radius',
        'Overhead Loads / Falling Limbs',
        'Pinch / Crush Points',
        'Boring / Excavation Equipment',
      ],
      selectedSubHazards: ['Moving Vehicles / Traffic'],
      before: 'LOW',
      mitigationNotes: 'Stay visible to drivers/operators, keep clear of moving vehicles & swing zones.',
      after: 'LOW',
    },
    {
      id: 'errorTraps',
      title: 'Error Traps',
      subHazards: [
        'Time Pressure / Rushing',
        'Fatigue / Stress',
        'Distractions / Interruptions',
        'First-Time / Infrequent Task',
        'Scope / Condition Change',
        'Communication Gaps',
        'Complacency / Overconfidence',
      ],
      selectedSubHazards: [],
      before: 'LOW',
      mitigationNotes: DEFAULT_ERROR_TRAPS_NOTE,
      after: 'LOW',
    },
  ];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function appendNoteLine(existing: string, note: string): string {
  const trimmed = existing.trim();
  if (!trimmed) return note;
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.includes(note)) {
    return lines.join('\n');
  }
  return [...lines, note].join('\n');
}

function removeNoteLine(existing: string, note: string): string {
  const trimmed = existing.trim();
  if (!trimmed) return '';
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l !== note);
  return lines.join('\n');
}

function appendInlineNote(existing: string, note: string, separator = ' · '): string {
  const trimmed = existing.trim();
  if (!trimmed) return note;
  if (trimmed.includes(note)) return trimmed;
  return `${trimmed}${separator}${note}`;
}

function removeInlineNote(existing: string, note: string): string {
  const trimmed = existing.trim();
  if (!trimmed || !trimmed.includes(note)) return trimmed;

  const escaped = escapeRegExp(note);
  const cleanedLines = trimmed
    .split(/\r?\n/)
    .map((line) => {
      let next = line.trim();
      if (!next.includes(note)) return next;
      next = next.replace(new RegExp(`\\s*·\\s*${escaped}\\s*·\\s*`, 'g'), ' · ');
      next = next.replace(new RegExp(`\\s*·\\s*${escaped}\\s*$`, 'g'), '');
      next = next.replace(new RegExp(`^\\s*${escaped}\\s*·\\s*`, 'g'), '');
      next = next.replace(new RegExp(`\\s*${escaped}\\s*`, 'g'), ' ');
      return next.replace(/\s*·\s*$/, '').replace(/^\s*·\s*/, '').trim();
    })
    .filter((line) => line.length > 0);

  return cleanedLines.join('\n');
}

export function createDefaultJobBrief(
  profile?: Partial<ProfileSettings>,
  device?: Partial<DeviceContext>
): JobBriefingData {
  const today = device?.date || getLocalYmdFallback();
  const loc = device?.locationLabel || '';
  const brieferName = profile?.pilotBrieferName?.trim() || '';
  const brieferInitials = profile?.defaultInitials?.trim() || '';

  const crewRows: CrewInitialRow[] =
    brieferName || brieferInitials
      ? [
          {
            id: 'crew-primary',
            name: brieferName,
            initials: brieferInitials,
            firstBrief: false,
            firstBriefAt: null,
            secondBrief: false,
            secondBriefAt: null,
            jobLocations: loc,
          },
        ]
      : [];

  return {
    jobNumber: '',
    workOrderNo: '',
    taskNo: '',
    date: today,
    jobLocation: loc,
    jobDescription: JOB_PRESETS.topo.description,
    activePreset: 'topo',
    siteContext: 'standard',
    siteContextOther: '',
    includeAllMadDistances: false,
    allMadReviewed: 'PENDING',
    substationAutoSetIncludeAllMad: false,
    supervisorId: '',
    supervisorName: '',
    supervisorPhone: '',
    personGivingBrief: brieferName,
    walkDownComplete: 'PENDING',
    specialHealthConcerns: 'N',
    specialHealthNotes: '',
    specialHealthKeepPrivate: false,
    erpRescueNotes: DEFAULT_ERP_RESCUE_NOTE,
    erpRescueTags: [DEFAULT_ERP_RESCUE_NOTE],
    erpVerified: 'PENDING',
    crewRows,
    zop: {
      masterNa: true,
      clearanceReviewed: 'PENDING',
      clearanceOrderNo: '',
      madRequirements: '',
      lineFeederCircuitNo: '',
      voltages: '',
      lockoutTagsNeeded: 'PENDING',
      equipmentNo: '',
      lockoutTagsPlaced: 'PENDING',
      zopEstablished: 'PENDING',
      zopAccepted: 'PENDING',
      testedDeenergized: 'PENDING',
      equipmentGrounded: 'PENDING',
      undispatchedGrounds: 'PENDING',
      numGrounds: '',
      workersAlterationNa: true,
      workersAlterationRows: [],
      workersAlterationNotes: '',
      nonElectricalHazardsIsolated: 'PENDING',
      nonElectricalHazardTags: [],
    },
    midShiftNa: true,
    midShiftDetails: '',
    starNa: false,
    starGloveChange: '',
    starDetails: DEFAULT_STAR_NOTE,
    conditionChangeNa: true,
    conditionChangeDetails: '',
    picReview: createEmptyQualityReview(),
    supervisorReview: createEmptyQualityReview(),
    ppe: createSurveyPpeState(),
    rubberGloveClass: '',
    ppeOther: '',
    mitigationTools: createDefaultMitigationToolsState(),
    conesLightsSuffix: false,
    mitigationToolsOther: '',
    environmentalMasterNa: true,
    environmental: createDefaultEnvironmentalState(),
    environmentalOther: '',
    safetyForLifeDiscussed: false,
    riskRows: createDefaultRiskRows(),
    peerCheck: {
      na: true,
      primary: false,
      secondary: false,
      equipment: false,
      equipmentType: '',
      peerInitials: '',
      date: '',
    },
    redStopSupervisorCallLogged: false,
    redStopCallTimestamp: null,
    redStopCallNotes: '',
    finalized: false,
    finalizedAt: null,
  };
}

export function applySiteContextModifier(
  current: JobBriefingData,
  siteContext: SiteContextOption
): JobBriefingData {
  if (siteContext === 'activeSubstation') {
    const nextRiskRows = current.riskRows.map((row) => {
      if (row.id !== 'energySources') return row;
      const selectedSubHazards = row.selectedSubHazards.includes(
        'Active Substation / Energized Equipment'
      )
        ? row.selectedSubHazards
        : [...row.selectedSubHazards, 'Active Substation / Energized Equipment'];
      return {
        ...row,
        selectedSubHazards,
        after: row.after === 'LOW' ? ('MED' as const) : row.after,
        mitigationNotes: appendNoteLine(row.mitigationNotes, SUBSTATION_ENERGY_NOTE),
      };
    });

    const trimmedMad = current.zop.madRequirements.trim();
    const madIsAutoReplaceable =
      !trimmedMad ||
      /^n\/a(\s*\(non-energized\))?$/i.test(trimmedMad) ||
      trimmedMad === SUBSTATION_MAD_DEFAULT ||
      trimmedMad === SUBSTATION_ALL_MAD_TEXT;

    const alreadyManuallyEnabled =
      current.includeAllMadDistances === true && current.substationAutoSetIncludeAllMad !== true;

    const nextAllMadReviewed =
      current.siteContext === 'activeSubstation' && current.allMadReviewed
        ? current.allMadReviewed
        : 'PENDING';

    return {
      ...current,
      siteContext: 'activeSubstation',
      includeAllMadDistances: true,
      substationAutoSetIncludeAllMad: alreadyManuallyEnabled ? false : true,
      allMadReviewed: nextAllMadReviewed,
      ppe: {
        ...current.ppe,
        baseFr: true,
        properWorkGloves: true,
      },
      zop: {
        ...current.zop,
        madRequirements: madIsAutoReplaceable
          ? SUBSTATION_ALL_MAD_TEXT
          : current.zop.madRequirements,
      },
      starDetails: appendInlineNote(current.starDetails, SUBSTATION_STAR_NOTE, ' · '),
      riskRows: nextRiskRows,
    };
  }

  // Switching back to 'standard' (or away from 'activeSubstation' to 'other')
  const shouldCleanSubstation =
    siteContext === 'standard' || current.siteContext === 'activeSubstation';

  if (!shouldCleanSubstation) {
    return {
      ...current,
      siteContext,
    };
  }

  const nextRiskRows = current.riskRows.map((row) => {
    if (row.id !== 'energySources') return row;
    return {
      ...row,
      selectedSubHazards: row.selectedSubHazards.filter(
        (h) => h !== 'Active Substation / Energized Equipment'
      ),
      after: row.after === 'MED' ? ('LOW' as const) : row.after,
      mitigationNotes: removeNoteLine(row.mitigationNotes, SUBSTATION_ENERGY_NOTE),
    };
  });

  const autoSetIncludeAllMad = current.substationAutoSetIncludeAllMad === true;
  const nextIncludeAllMad = autoSetIncludeAllMad ? false : Boolean(current.includeAllMadDistances);
  const nextSubstationAutoSet = false;

  const trimmedMad = current.zop.madRequirements.trim();
  const isAutoFilledMad =
    trimmedMad === SUBSTATION_MAD_DEFAULT || trimmedMad === SUBSTATION_ALL_MAD_TEXT;
  const nextMad = isAutoFilledMad
    ? autoSetIncludeAllMad
      ? current.zop.masterNa
        ? 'N/A (Non-Energized)'
        : ''
      : ''
    : current.zop.madRequirements;

  return {
    ...current,
    siteContext,
    includeAllMadDistances: nextIncludeAllMad,
    substationAutoSetIncludeAllMad: nextSubstationAutoSet,
    ppe: {
      ...current.ppe,
      baseFr: false,
      properWorkGloves: false,
    },
    zop: {
      ...current.zop,
      madRequirements: nextMad,
    },
    starDetails: removeInlineNote(current.starDetails, SUBSTATION_STAR_NOTE),
    riskRows: nextRiskRows,
  };
}

export function applySiteContextChange(
  brief: JobBriefingData,
  nextContext: SiteContextOption,
  otherText?: string,
  _template?: Partial<TemplateConfig>
): JobBriefingData {
  const updated = applySiteContextModifier(brief, nextContext);
  if (otherText !== undefined) {
    return {
      ...updated,
      siteContextOther: otherText,
    };
  }
  return updated;
}

const PRESET_ROW_OVERRIDES: Record<
  Exclude<JobPresetKey, 'custom'>,
  Partial<Record<RiskRowState['id'], { selectedSubHazards: string[]; mitigationNotes: string }>>
> = {
  boundaryStaking: {
    workArea: {
      selectedSubHazards: ['Traffic / Roadway', 'Uneven Terrain / Brush'],
      mitigationNotes: 'Set cones along roadway, wear high-vis vest, watch brush & property fences.',
    },
    lineOfFire: {
      selectedSubHazards: ['Moving Vehicles / Traffic', 'Driving Stakes / Hammering'],
      mitigationNotes: 'Wear safety glasses when driving stakes/hubs; keep clear of traffic lanes.',
    },
  },
  boreRouteStaking: {
    workArea: {
      selectedSubHazards: ['Traffic / Roadway', 'Heavy Equipment', 'Excavation / Trench'],
      mitigationNotes: 'Set cones/signs along bore corridor; coordinate with drill crew & spotters.',
    },
    energySources: {
      selectedSubHazards: ['Overhead Electric Lines', 'Underground Utilities'],
      mitigationNotes: 'Verify 811 locate marks along bore route; maintain MAD from overhead lines.',
    },
    lineOfFire: {
      selectedSubHazards: ['Moving Vehicles / Traffic', 'Boring / Excavation Equipment', 'Driving Stakes / Hammering'],
      mitigationNotes: 'Stay outside drill rig swing/rod radius; maintain eye contact with operators.',
    },
  },
  utilityStaking: {
    workArea: {
      selectedSubHazards: ['Traffic / Roadway', 'Uneven Terrain / Brush', 'Heavy Equipment'],
      mitigationNotes: 'Deploy cones/signs & high-vis gear; maintain clear work zone along utility ROW.',
    },
    energySources: {
      selectedSubHazards: ['Overhead Electric Lines', 'Underground Utilities'],
      mitigationNotes: 'Maintain 10 ft unqualified MAD from overhead lines; respect buried utility locates.',
    },
    lineOfFire: {
      selectedSubHazards: ['Moving Vehicles / Traffic', 'Driving Stakes / Hammering'],
      mitigationNotes: 'Eye protection for staking; maintain safe offset from roadway traffic.',
    },
  },
  topo: {
    workArea: {
      selectedSubHazards: ['Traffic / Roadway', 'Uneven Terrain / Brush'],
      mitigationNotes: 'Set cones/strobes, wear high-vis vest, watch footing across survey terrain.',
    },
    energySources: {
      selectedSubHazards: ['Overhead Electric Lines', 'Underground Utilities'],
      mitigationNotes: 'Keep prism/GPS pole clear of overhead conductors; maintain MAD clearance.',
    },
    lineOfFire: {
      selectedSubHazards: ['Moving Vehicles / Traffic'],
      mitigationNotes: 'Stay visible to motorists & site vehicles; never turn back to live traffic.',
    },
  },
};

export function applyJobPreset(
  current: JobBriefingData,
  preset: JobPresetKey
): JobBriefingData {
  const isCustom = preset === 'custom';
  const baseRows = createDefaultRiskRows();
  const overrides = isCustom ? undefined : PRESET_ROW_OVERRIDES[preset];

  const nextRiskRows = baseRows.map((row) => {
    if (isCustom) {
      return {
        ...row,
        selectedSubHazards: [],
        before: 'LOW' as const,
        mitigationNotes: row.id === 'errorTraps' ? DEFAULT_ERROR_TRAPS_NOTE : '',
        after: 'LOW' as const,
      };
    }
    const ov = overrides?.[row.id];
    return {
      ...row,
      selectedSubHazards: ov ? [...ov.selectedSubHazards] : row.selectedSubHazards,
      mitigationNotes: ov ? ov.mitigationNotes : row.mitigationNotes,
      before: 'LOW' as const,
      after: 'LOW' as const,
    };
  });

  const baseApplied: JobBriefingData = {
    ...current,
    activePreset: preset,
    jobDescription: isCustom ? '' : JOB_PRESETS[preset].description,
    ppe: createSurveyPpeState(),
    mitigationTools: {
      ...createDefaultMitigationToolsState(),
      conesSignsBarricades: true,
    },
    zop: {
      ...current.zop,
      masterNa: true,
    },
    environmentalMasterNa: true,
    peerCheck: {
      ...current.peerCheck,
      na: true,
    },
    riskRows: nextRiskRows,
  };

  if (current.siteContext === 'activeSubstation') {
    return applySiteContextModifier(baseApplied, 'activeSubstation');
  }

  return baseApplied;
}

export function sanitizeBriefForDuplicate(
  source: JobBriefingData,
  todayYmd: string
): JobBriefingData {
  return {
    ...source,
    jobNumber: source.jobNumber ?? '',
    date: todayYmd,
    walkDownComplete: 'PENDING',
    erpVerified: 'PENDING',
    allMadReviewed: 'PENDING',
    safetyForLifeDiscussed: false,
    crewRows: source.crewRows.map((row) => ({
      ...row,
      firstBrief: false,
      firstBriefAt: null,
      secondBrief: false,
      secondBriefAt: null,
    })),
    zop: {
      ...source.zop,
      clearanceReviewed: 'PENDING',
      testedDeenergized: 'PENDING',
      equipmentGrounded: 'PENDING',
      lockoutTagsPlaced: 'PENDING',
      zopEstablished: 'PENDING',
      zopAccepted: 'PENDING',
      nonElectricalHazardsIsolated: 'PENDING',
      workersAlterationRows: [],
      workersAlterationNotes: '',
    },
    picReview: createEmptyQualityReview(),
    supervisorReview: createEmptyQualityReview(),
    ppe: { ...source.ppe },
    mitigationTools: { ...source.mitigationTools },
    environmental: { ...source.environmental },
    erpRescueTags: [...source.erpRescueTags],
    riskRows: source.riskRows.map((row) => ({
      ...row,
      selectedSubHazards: [...row.selectedSubHazards],
    })),
    peerCheck: {
      ...source.peerCheck,
      peerInitials: '',
      date: '',
    },
    redStopSupervisorCallLogged: false,
    redStopCallTimestamp: null,
    redStopCallNotes: '',
    finalized: false,
    finalizedAt: null,
  };
}
