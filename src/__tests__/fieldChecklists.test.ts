import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import {
  canFinalizeBrief,
  isBriefRedStopActive,
  getBriefRedStopRows,
  sanitizeCsvCell,
  sanitizeJobNumberForFilename,
  deriveInitialsForFilename,
  formatFilenameDate,
  extractLeadingJobToken,
  buildBriefFilename,
  buildUasFilename,
  type WeatherSnapshot,
  type TemplateConfig,
} from '../types/fieldChecklists';
import { JobBriefingTab } from '../components/JobBriefingTab';
import { UasPreflightTab } from '../components/UasPreflightTab';
import {
  PPE_ITEMS,
  MITIGATION_TOOL_ITEMS,
  ENVIRONMENTAL_ITEMS,
  JOB_PRESETS,
  DEFAULT_MAD_TABLE,
  OSHA_COMBINED_MAD_BASELINE,
  OSHA_COMBINED_MAD_METADATA,
  OSHA_TABLE_A_UNQUALIFIED_BASELINE,
  SUBSTATION_ENERGY_NOTE,
  SUBSTATION_STAR_NOTE,
  SUBSTATION_ALL_MAD_TEXT,
  createDefaultJobBrief,
  applyJobPreset,
  applySiteContextModifier,
  applySiteContextChange,
  formatCompactMadSummary,
  parseMadRowsFromDelimitedText,
  sanitizeBriefForDuplicate,
} from '../data/jobBriefDefaults';
import {
  AIRCRAFT_OPTIONS,
  PURPOSE_OPTIONS,
  FLIGHT_MODE_OPTIONS,
  DEFAULT_DRONE_FLEET,
  createDefaultUasRows,
  createDefaultUasPreflight,
  applyDroneModelDefaults,
  migrateUasRowsToRev3,
  sanitizeUasForDuplicate,
  evaluateWeatherGoNoGo,
} from '../data/uasDefaults';
import {
  formatUsDate,
  formatLocalTimestamp,
} from '../services/locationWeather';
import { classifyFaaAirspace } from '../services/airspaceService';
import {
  extractCoordsFromGoogleMapsUrl,
  parseShareText,
} from '../services/shareIntent';
import {
  buildJobBriefPdfDoc,
  buildUasPreflightPdfDoc,
  generateJobBriefPdf,
  generateUasPreflightPdf,
} from '../services/pdfGenerator';
import {
  DEFAULT_TEMPLATE_CONFIG,
  checklistStore,
  migrateHydratedProfile,
  resetChecklistStoreForTests,
} from '../store/useChecklistStore';

function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function unescapePdfText(raw: string): string {
  return raw.replace(/\\\(/g, '(').replace(/\\\)/g, ')').replace(/\\\\/g, '\\');
}

describe('Field Checklists Pro — Core Domain & Parity Verification', () => {
  beforeEach(() => {
    cleanup();
    resetChecklistStoreForTests();
  });

  describe('1. Independence Check (Job Brief vs Drone Pre-Flight)', () => {
    it('mutating or finalizing Job Brief does not mutate Drone Pre-Flight and vice versa (including live store)', () => {
      const initialUas = JSON.stringify(checklistStore.getState().uas);
      checklistStore.updateBrief((prev) => ({
        ...prev,
        workOrderNo: 'WO-9001',
        finalized: true,
        finalizedAt: '2026-06-15T10:00:00',
        riskRows: prev.riskRows.map((r, i) => (i === 0 ? { ...r, after: 'HIGH' } : r)),
      }));
      checklistStore.saveCurrentBrief();
      expect(JSON.stringify(checklistStore.getState().uas)).toBe(initialUas);

      const briefAfterSave = JSON.stringify(checklistStore.getState().brief);
      checklistStore.updateUas((prev) => ({
        ...prev,
        projectNoDesc: 'PRJ-42 Drone Topo',
        rows: prev.rows.map((r, i) => (i === 0 ? { ...r, status: 'PASS' } : r)),
      }));
      checklistStore.saveCurrentUas();
      expect(JSON.stringify(checklistStore.getState().brief)).toBe(briefAfterSave);

      // Resetting one tab never resets the other
      checklistStore.resetBrief();
      expect(checklistStore.getState().uas.projectNoDesc).toBe('PRJ-42 Drone Topo');
      checklistStore.resetUas();
      expect(checklistStore.getState().brief.workOrderNo).toBe('');
    });

    it('Drone Pre-Flight has no Job Brief Gate field or blocking requirement', () => {
      const uas = createDefaultUasPreflight();
      expect('jobBriefRequired' in (uas as unknown as Record<string, unknown>)).toBe(false);
      expect('jobBriefGate' in (uas as unknown as Record<string, unknown>)).toBe(false);
      expect(uas.rows.every((r) => !/job brief gate/i.test(r.item))).toBe(true);
    });
  });

  describe('2. Job Brief Parity (PPE, Mitigation Tools, Environmental, ZOP/LOTO, Risk Matrix, Reviews)', () => {
    it('defines exact 12 PPE items, 15 Mitigation Tools, and 8 Environmental items', () => {
      expect(PPE_ITEMS).toHaveLength(12);
      expect(PPE_ITEMS.map((i) => i.key)).toEqual([
        'basePpe',
        'baseFr',
        'cal20',
        'rubberGlovesAndSleeves',
        'rubberGloves',
        'fallProtection',
        'highVisVest',
        'faceShieldGoggles',
        'hearingProtection',
        'properFootwear',
        'respiratoryProtection',
        'properWorkGloves',
      ]);

      expect(MITIGATION_TOOL_ITEMS).toHaveLength(15);
      expect(MITIGATION_TOOL_ITEMS.map((i) => i.key)).toEqual([
        'testEquipment',
        'o2GasMonitors',
        'thermalImaging',
        'lineOfFireAboveKit',
        'blowerVentilator',
        'liveLineTools',
        'conesSignsBarricades',
        'rubberGoods',
        'rulesToDigByShoring',
        'rigidBarriers',
        'rescueDevicesWindlass',
        'loadSecurement',
        'reviewWorkProcedures',
        'eventFreeToolbook',
        'vehicleGround',
      ]);

      expect(ENVIRONMENTAL_ITEMS).toHaveLength(8);
      expect(ENVIRONMENTAL_ITEMS.map((i) => i.key)).toEqual([
        'leakingEquipment',
        'spillKitTransformerBag',
        'pcbsPresent',
        'sf6Gas',
        'mercury',
        'waterwaysWetlands',
        'properPumpingManhole',
        'vehicleIdling',
      ]);
    });

    it('includes all ZOP/LOTO fields, 5 Risk Matrix rows in order, Effective Insulation Peer Check, and PIC/Supervisor review blocks', () => {
      const brief = createDefaultJobBrief();

      // ZOP / LOTO defaults & fields
      expect(brief.zop.masterNa).toBe(true);
      expect(brief.zop.workersAlterationNa).toBe(true);
      expect(brief.zop).toMatchObject({
        clearanceReviewed: expect.any(String),
        clearanceOrderNo: expect.any(String),
        madRequirements: expect.any(String),
        lineFeederCircuitNo: expect.any(String),
        voltages: expect.any(String),
        lockoutTagsNeeded: expect.any(String),
        equipmentNo: expect.any(String),
        lockoutTagsPlaced: expect.any(String),
        zopEstablished: expect.any(String),
        zopAccepted: expect.any(String),
        testedDeenergized: expect.any(String),
        equipmentGrounded: expect.any(String),
        undispatchedGrounds: expect.any(String),
        numGrounds: expect.any(String),
        nonElectricalHazardsIsolated: expect.any(String),
      });

      // Exact 5 Risk Matrix rows (Row 3 = energySources, Row 4 = lineOfFire)
      expect(brief.riskRows.map((r) => r.id)).toEqual([
        'workArea',
        'seasonal',
        'energySources',
        'lineOfFire',
        'errorTraps',
      ]);
      expect(brief.riskRows.every((r) => r.after === 'LOW')).toBe(true);

      // Effective Insulation Peer Check defaults
      expect(brief.peerCheck).toMatchObject({
        na: true,
        primary: false,
        secondary: false,
        equipment: false,
        equipmentType: '',
        peerInitials: '',
        date: '',
      });

      // PIC & Supervisor quality reviews
      expect(brief.picReview).toMatchObject({
        postJobBriefing: 'PENDING',
        followUpRequired: 'PENDING',
        comments: '',
        initials: '',
        date: '',
      });
      expect(brief.supervisorReview).toMatchObject({
        postJobBriefing: 'PENDING',
        followUpRequired: 'PENDING',
        comments: '',
        initials: '',
        date: '',
      });

      // Default MAD lookup table includes Unqualified / Survey Default
      expect(
        DEFAULT_MAD_TABLE.some((row) =>
          row.madText.includes('10 ft 0 in (Unqualified / Survey Default)')
        )
      ).toBe(true);
    });

    it('renders Effective Insulation Peer Check STRICTLY between Row 3 (energySources) and Row 4 (lineOfFire) in DOM', () => {
      const { container } = render(React.createElement(JobBriefingTab));
      const nodes = Array.from(
        container.querySelectorAll('[data-risk-row], [data-testid="effective-insulation-peer-check"]')
      );
      const order = nodes.map(
        (el) => el.getAttribute('data-risk-row') || el.getAttribute('data-testid')
      );
      expect(order).toEqual([
        'workArea',
        'seasonal',
        'energySources',
        'effective-insulation-peer-check',
        'lineOfFire',
        'errorTraps',
      ]);
    });
  });

  describe('3. 4 Job Presets + Site / Substation Modifier', () => {
    it('contains strictly the 4 real presets + custom, with NO Railroad preset', () => {
      const keys = Object.keys(JOB_PRESETS);
      expect(keys.sort()).toEqual(
        ['boreRouteStaking', 'boundaryStaking', 'custom', 'topo', 'utilityStaking'].sort()
      );
      const labels = Object.values(JOB_PRESETS).map((p) => p.label);
      expect(labels).toContain('Boundary & Staking');
      expect(labels).toContain('Bore Route Staking');
      expect(labels).toContain('Utility Staking');
      expect(labels).toContain('Topo');
      expect(labels.some((l) => /railroad/i.test(l))).toBe(false);
    });

    it('layers activeSubstation cleanly onto topo without erasing custom notes, and reverts cleanly to standard', () => {
      let brief = createDefaultJobBrief();
      brief = applyJobPreset(brief, 'topo');
      const customEnergyNote = 'Watch buried conduit near east gate';
      const customStarNote = 'Check radio battery before entering';

      brief = {
        ...brief,
        starDetails: `${brief.starDetails}\n${customStarNote}`,
        riskRows: brief.riskRows.map((row) =>
          row.id === 'energySources' ? { ...row, mitigationNotes: customEnergyNote } : row
        ),
      };

      // Toggle Site / Substation -> activeSubstation
      const subBrief = applySiteContextModifier(brief, 'activeSubstation');
      expect(subBrief.siteContext).toBe('activeSubstation');
      expect(subBrief.includeAllMadDistances).toBe(true);
      expect(subBrief.substationAutoSetIncludeAllMad).toBe(true);
      expect(subBrief.allMadReviewed).toBe('PENDING');
      expect(subBrief.ppe.baseFr).toBe(true);
      expect(subBrief.ppe.properWorkGloves).toBe(true);
      expect(subBrief.zop.madRequirements).toBe(SUBSTATION_ALL_MAD_TEXT);
      expect(subBrief.zop.madRequirements).toBe('ALL MAD DISTANCES (See Table Below)');

      const subEnergyRow = subBrief.riskRows.find((r) => r.id === 'energySources')!;
      expect(subEnergyRow.after).toBe('MED');
      expect(subEnergyRow.mitigationNotes).toContain(SUBSTATION_ENERGY_NOTE);
      expect(subEnergyRow.mitigationNotes).toContain(customEnergyNote);
      expect(subBrief.starDetails).toContain(` · ${SUBSTATION_STAR_NOTE}`);
      expect(subBrief.starDetails).toContain(customStarNote);
      expect(subBrief.starDetails).toContain('AVOID SLIPS, TRIPS & FALLS');

      // Re-applying activeSubstation must not duplicate notes or auto-sign review
      const subBriefAgain = applySiteContextModifier(subBrief, 'activeSubstation');
      const energyRowAgain = subBriefAgain.riskRows.find((r) => r.id === 'energySources')!;
      expect(energyRowAgain.mitigationNotes.split(SUBSTATION_ENERGY_NOTE).length - 1).toBe(1);
      expect(subBriefAgain.starDetails.split(SUBSTATION_STAR_NOTE).length - 1).toBe(1);
      expect(subBriefAgain.allMadReviewed).toBe('PENDING');

      // Toggle back to standard -> removes ONLY auto-added substation text/flags & resets includeAllMadDistances
      const reverted = applySiteContextModifier(subBriefAgain, 'standard');
      expect(reverted.siteContext).toBe('standard');
      expect(reverted.includeAllMadDistances).toBe(false);
      expect(reverted.substationAutoSetIncludeAllMad).toBe(false);
      expect(reverted.ppe.baseFr).toBe(false);
      expect(reverted.ppe.properWorkGloves).toBe(false);
      expect(reverted.zop.madRequirements).toBe('N/A (Non-Energized)');

      const revEnergyRow = reverted.riskRows.find((r) => r.id === 'energySources')!;
      expect(revEnergyRow.after).toBe('LOW');
      expect(revEnergyRow.mitigationNotes).not.toContain(SUBSTATION_ENERGY_NOTE);
      expect(revEnergyRow.mitigationNotes).toContain(customEnergyNote);
      expect(reverted.starDetails).not.toContain(SUBSTATION_STAR_NOTE);
      expect(reverted.starDetails).not.toContain(' · ');
      expect(reverted.starDetails).toContain(customStarNote);
      expect(reverted.starDetails).toContain('AVOID SLIPS, TRIPS & FALLS');

      // Manual includeAllMadDistances toggle BEFORE Active Substation is preserved when reverting!
      const manualOn = {
        ...applyJobPreset(createDefaultJobBrief(), 'topo'),
        includeAllMadDistances: true,
        substationAutoSetIncludeAllMad: false,
      };
      const manualSub = applySiteContextChange(manualOn, 'activeSubstation');
      expect(manualSub.includeAllMadDistances).toBe(true);
      expect(manualSub.substationAutoSetIncludeAllMad).toBe(false);
      const manualRev = applySiteContextChange(manualSub, 'standard');
      expect(manualRev.includeAllMadDistances).toBe(true);
    });

    it('joins default STAR note and SUBSTATION_STAR_NOTE with middot separator and cleanly reverts', () => {
      const brief = createDefaultJobBrief();
      expect(brief.starDetails).toBe('AVOID SLIPS, TRIPS & FALLS');

      const sub = applySiteContextModifier(brief, 'activeSubstation');
      expect(sub.starDetails).toBe(
        `AVOID SLIPS, TRIPS & FALLS · ${SUBSTATION_STAR_NOTE}`
      );

      const rev = applySiteContextModifier(sub, 'standard');
      expect(rev.starDetails).toBe('AVOID SLIPS, TRIPS & FALLS');
    });
  });

  describe('4. Drone Pre-Flight Parity (Exact 24 Verbatim rev3 Rows, Migration, Auto-Fill, Fleet Defaults)', () => {
    it('defines exact 18 Pre-Start (1a, 1b, 2..17) + 6 Motor Start (1..6) verbatim rev3 rows with no Post-Flight/Battery Cycle section', () => {
      const rows = createDefaultUasRows();
      expect(rows).toHaveLength(24);

      const preStart = rows.filter((r) => r.section === 'preStart');
      const motorStart = rows.filter((r) => r.section === 'motorStart');
      expect(preStart).toHaveLength(18);
      expect(motorStart).toHaveLength(6);

      expect(preStart.map((r) => r.no)).toEqual([
        '1a',
        '1b',
        '2',
        '3',
        '4',
        '5',
        '6',
        '7',
        '8',
        '9',
        '10',
        '11',
        '12',
        '13',
        '14',
        '15',
        '16',
        '17',
      ]);
      expect(preStart.map((r) => r.item)).toEqual([
        'Flight Plan',
        'Airspace',
        'Weather',
        'SUAS Airframe/Props',
        'SUAS Battery',
        'Controller',
        'Memory Card',
        'Observer',
        'Remote ID',
        'Camera/Gimbal/Sensor',
        'SUAS Status Lights',
        'Camera Check',
        'Compass Calibration',
        'Flight Limits Set',
        'Flight Return Home',
        'Flight Mode',
        'Take-Off Location',
        'Landing Gear',
      ]);
      expect(motorStart.map((r) => r.no)).toEqual(['1', '2', '3', '4', '5', '6']);
      expect(motorStart.map((r) => r.item)).toEqual([
        'SUAS Motor Start',
        'Home Point',
        'Hover Check',
        'Flight Telemetry',
        'Air Traffic',
        'Ground Obstructions',
      ]);

      // Exact allowNa flags on rev3 rows (7, 9, 11, 12)
      expect(rows.filter((r) => r.allowNa).map((r) => r.no)).toEqual(['7', '9', '11', '12']);

      // Confirm NO invented Post-Flight / Battery Cycle section
      expect(rows.some((r) => /post-?flight|battery cycle/i.test(r.item))).toBe(false);

      // Verbatim rev3 wording checks
      const row2 = preStart.find((r) => r.no === '2')!;
      expect(row2.acceptableCondition).toContain('500 ft below clouds');
      expect(row2.acceptableCondition).toContain('14 CFR §107.51(d)');

      const row8 = preStart.find((r) => r.no === '8')!;
      expect(row8.acceptableCondition).toContain('Dronetag');

      const row13 = preStart.find((r) => r.no === '13')!;
      expect(row13.acceptableCondition).toContain('< 2,640 feet');

      const row16 = preStart.find((r) => r.no === '16')!;
      expect(row16.acceptableCondition).toContain('> 25 ft radius - Rotary Wing');
      expect(row16.acceptableCondition).toContain('> 100 ft radius - Fixed Wing');
    });

    it('migrates legacy v1.0.0 UAS rows to verbatim rev3 while preserving valid statuses and resetting disallowed NA', () => {
      const legacyRows = createDefaultUasRows().map((r) => {
        if (r.no === '3' && r.section === 'preStart') {
          return { ...r, item: 'Area Hazards', status: 'PASS' as const };
        }
        if (r.no === '4' && r.section === 'preStart') {
          // v1.0.0 row 4 (Site Notification) had allowNa: true; rev3 row 4 (SUAS Battery) has allowNa: false!
          return { ...r, item: 'Site Notification', allowNa: true, status: 'NA' as const };
        }
        if (r.no === '9' && r.section === 'preStart') {
          return { ...r, status: 'NA' as const };
        }
        if (r.no === '1' && r.section === 'motorStart') {
          return { ...r, item: 'Power On Sequence', status: 'STOP' as const };
        }
        return r;
      });

      const migrated = migrateUasRowsToRev3(legacyRows);
      expect(migrated).toHaveLength(24);
      expect(migrated.find((r) => r.id === 'pre-3')).toMatchObject({
        item: 'SUAS Airframe/Props',
        status: 'PASS',
      });
      expect(migrated.find((r) => r.id === 'pre-4')).toMatchObject({
        item: 'SUAS Battery',
        allowNa: false,
        status: 'PENDING',
      });
      expect(migrated.find((r) => r.id === 'pre-9')).toMatchObject({
        item: 'Camera/Gimbal/Sensor',
        allowNa: true,
        status: 'NA',
      });
      expect(migrated.find((r) => r.id === 'motor-1')).toMatchObject({
        item: 'SUAS Motor Start',
        status: 'STOP',
      });
    });

    it('auto-syncs remembered Pilot in Command & FAA Reg No to active drafts without overwriting manual edits', () => {
      expect(checklistStore.getState().uas.pilotInCommand).toBe('');
      expect(checklistStore.getState().uas.faaRegNo).toBe('');

      checklistStore.updateProfile({
        pilotBrieferName: 'Casey Pilot',
        faaRegNo: 'FA3CASEY107',
      });
      expect(checklistStore.getState().uas.pilotInCommand).toBe('Casey Pilot');
      expect(checklistStore.getState().uas.faaRegNo).toBe('FA3CASEY107');
      expect(checklistStore.getState().brief.personGivingBrief).toBe('Casey Pilot');

      // Updating profile again updates draft when still matching previous remembered value
      checklistStore.updateProfile({
        pilotBrieferName: 'Morgan Lead',
        faaRegNo: 'FA3MORGAN99',
      });
      expect(checklistStore.getState().uas.pilotInCommand).toBe('Morgan Lead');
      expect(checklistStore.getState().uas.faaRegNo).toBe('FA3MORGAN99');

      // Manual override on UAS draft must NOT be clobbered by subsequent profile edits
      checklistStore.updateUas((prev) => ({
        ...prev,
        pilotInCommand: 'Guest Pilot',
        faaRegNo: 'FA3GUEST01',
      }));
      checklistStore.updateProfile({
        pilotBrieferName: 'Taylor Chief',
        faaRegNo: 'FA3TAYLOR88',
      });
      expect(checklistStore.getState().uas.pilotInCommand).toBe('Guest Pilot');
      expect(checklistStore.getState().uas.faaRegNo).toBe('FA3GUEST01');
    });

    it('defines exact Aircraft, Purpose, Flight Mode options and per-drone smart defaults', () => {
      expect(AIRCRAFT_OPTIONS).toEqual([
        'DJI M300 RTK',
        'Parrot Anafi UKR',
        'DJI Phantom',
        'Other',
      ]);
      expect(PURPOSE_OPTIONS).toEqual([
        'Construction',
        'Marketing',
        'Topo/Photogrammetry',
        'Topo/LiDAR',
        'Other',
      ]);
      expect(FLIGHT_MODE_OPTIONS).toEqual([
        'DJI Pilot',
        'DJI Go',
        'eMotion',
        'Litchi',
        'FreeFlight',
        'Other',
      ]);

      const base = createDefaultUasPreflight();
      const anafi = applyDroneModelDefaults(base, 'Parrot Anafi UKR', DEFAULT_DRONE_FLEET);
      expect(anafi.flightMode).toBe('FreeFlight');
      expect(anafi.remoteIdMode).toBe('BUILT_IN');
      expect(anafi.airframeType).toBe('ROTARY');

      const phantom = applyDroneModelDefaults(anafi, 'DJI Phantom', DEFAULT_DRONE_FLEET);
      expect(phantom.flightMode).toBe('DJI Go');
      expect(phantom.remoteIdMode).toBe('EXTERNAL_BEACON');
      expect(phantom.airframeType).toBe('ROTARY');

      const m300 = applyDroneModelDefaults(phantom, 'DJI M300 RTK', DEFAULT_DRONE_FLEET);
      expect(m300.flightMode).toBe('DJI Pilot');
      expect(m300.remoteIdMode).toBe('BUILT_IN');
      expect(m300.airframeType).toBe('ROTARY');
      expect(m300.rthAltitudeFt).toBe('250');
    });

    it('renders all 24 checklist rows in UasPreflightTab with zero Job Brief Gate or Post-Flight section', () => {
      const { container } = render(React.createElement(UasPreflightTab));
      const rowNodes = Array.from(container.querySelectorAll('[data-row-id]'));
      expect(rowNodes).toHaveLength(24);
      expect(container.textContent || '').not.toMatch(/job brief gate|post-flight|battery cycle/i);
    });
  });

  describe('5. FAA Airspace & Weather Logic', () => {
    it('separates 0-400 ft AGL surface from overlying shelves and ignores MODE C', () => {
      const classFeats = [
        {
          attributes: {
            CLASS: 'B',
            NAME: 'METRO CLASS B SHELF',
            LOCAL_TYPE: 'CLASS_B',
            LOWER_VAL: 3000,
            LOWER_CODE: 'MSL',
            UPPER_VAL: 10000,
          },
        },
        {
          attributes: {
            CLASS: 'B',
            NAME: 'MODE C VEIL',
            LOCAL_TYPE: 'MODE C',
            LOWER_VAL: 0,
            LOWER_CODE: 'SFC',
            UPPER_VAL: 10000,
          },
        },
      ];

      const snap = classifyFaaAirspace(classFeats, [], [], [], [], 41.88, -87.63, 200);
      expect(snap.surfaceClass).toBe('Class G');
      expect(snap.verdict).toBe('GREEN');
      expect(snap.laancRequired).toBe(false);
      expect(snap.overlyingShelves).toHaveLength(1);
      expect(snap.overlyingShelves[0].cls).toBe('B');
      expect(snap.overlyingShelves[0].isSurface0To400).toBe(false);
    });

    it('returns RED when plannedAglFt exceeds laancCeilingFt', () => {
      const classFeats = [
        {
          attributes: {
            CLASS: 'D',
            NAME: 'LOCAL TOWER CLASS D',
            LOCAL_TYPE: 'CLASS_D',
            LOWER_VAL: 0,
            LOWER_CODE: 'SFC',
            UPPER_VAL: 2500,
          },
        },
      ];
      const laancFeats = [
        {
          attributes: {
            CEILING: 100,
            APT1_ICAO: 'KDPA',
            APT1_NAME: 'DUPAGE AIRPORT',
            APT1_LAANC: 1,
          },
        },
      ];

      const snapOk = classifyFaaAirspace(classFeats, laancFeats, [], [], [], 41.91, -88.25, 100);
      expect(snapOk.surfaceClass).toBe('Class D');
      expect(snapOk.laancRequired).toBe(true);
      expect(snapOk.laancCeilingFt).toBe(100);
      expect(snapOk.verdict).toBe('AMBER');

      const snapExceeded = classifyFaaAirspace(
        classFeats,
        laancFeats,
        [],
        [],
        [],
        41.91,
        -88.25,
        200
      );
      expect(snapExceeded.verdict).toBe('RED');
    });

    it('flags 14 CFR §107.29 twilight/night strobe alert and weather NOGO conditions', () => {
      const baseWeather: WeatherSnapshot = {
        fetchedAtIso: '2026-06-15T19:00:00Z',
        targetDate: '2026-06-15',
        tempF: 72,
        skyCondition: 'Clear',
        weatherCode: 0,
        precipProbPct: 5,
        precipRateInHr: 0,
        windSpeedMph: 8,
        windGustMph: 12,
        wind3HrForecastMph: 10,
        visibilityMi: 10,
        cloudCoverPct: 10,
        sunriseLocal: '05:15',
        sunsetLocal: '20:25',
        civilTwilightEndLocal: '20:53',
        source: 'open-meteo',
      };

      const daytime = evaluateWeatherGoNoGo(baseWeather, new Date(2026, 5, 15, 13, 0, 0));
      expect(daytime.status).toBe('GO');
      expect(daytime.twilightAlert).toBe(false);

      const twilight = evaluateWeatherGoNoGo(baseWeather, new Date(2026, 5, 15, 20, 40, 0));
      expect(twilight.twilightAlert).toBe(true);
      expect(twilight.reasons.some((r) => /107\.29|strobe|twilight|night/i.test(r))).toBe(true);

      const lowVis = evaluateWeatherGoNoGo(
        { ...baseWeather, visibilityMi: 2.0 },
        new Date(2026, 5, 15, 13, 0, 0)
      );
      expect(lowVis.status).toBe('NOGO');
    });
  });

  describe('6. RED STOP Gate', () => {
    it('blocks canFinalizeBrief when ANY row has after === HIGH until lowered or supervisor call logged', () => {
      const brief = createDefaultJobBrief();
      expect(isBriefRedStopActive(brief)).toBe(false);
      expect(canFinalizeBrief(brief)).toBe(true);

      const highBrief = {
        ...brief,
        riskRows: brief.riskRows.map((r) =>
          r.id === 'lineOfFire' ? { ...r, after: 'HIGH' as const } : r
        ),
      };
      expect(isBriefRedStopActive(highBrief)).toBe(true);
      expect(getBriefRedStopRows(highBrief).map((r) => r.id)).toEqual(['lineOfFire']);
      expect(canFinalizeBrief(highBrief)).toBe(false);

      // Unlock option 1: supervisor call logged
      const loggedBrief = {
        ...highBrief,
        redStopSupervisorCallLogged: true,
        redStopCallTimestamp: '2026-06-15 09:12 AM',
      };
      expect(canFinalizeBrief(loggedBrief)).toBe(true);

      // Unlock option 2: lower after risk to MED
      const loweredBrief = {
        ...highBrief,
        riskRows: highBrief.riskRows.map((r) =>
          r.id === 'lineOfFire' ? { ...r, after: 'MED' as const } : r
        ),
      };
      expect(isBriefRedStopActive(loweredBrief)).toBe(false);
      expect(canFinalizeBrief(loweredBrief)).toBe(true);
    });
  });

  describe('7. Safe Duplicate, Share Intent, Private Template, CSV Guard', () => {
    it('Safe Duplicate clears ticks, signatures, reviews, and resets UAS checks', () => {
      const brief = createDefaultJobBrief();
      brief.date = '2026-01-01';
      brief.workOrderNo = 'WO-1234';
      brief.walkDownComplete = 'YES';
      brief.erpVerified = 'YES';
      brief.crewRows = [
        {
          id: 'c1',
          name: 'Alex Field',
          initials: 'AF',
          firstBrief: true,
          firstBriefAt: '08:00 AM',
          secondBrief: true,
          secondBriefAt: '12:30 PM',
          jobLocations: 'Site A',
        },
      ];
      brief.zop.testedDeenergized = 'YES';
      brief.zop.equipmentGrounded = 'YES';
      brief.picReview = {
        postJobBriefing: 'YES',
        followUpRequired: 'NA',
        comments: 'All clear',
        initials: 'AF',
        date: '2026-01-01',
      };
      brief.supervisorReview = {
        postJobBriefing: 'YES',
        followUpRequired: 'NA',
        comments: 'Reviewed',
        initials: 'SV',
        date: '2026-01-01',
      };
      brief.peerCheck = {
        na: false,
        primary: true,
        secondary: false,
        equipment: false,
        equipmentType: 'Cover',
        peerInitials: 'JD',
        date: '2026-01-01',
      };
      brief.redStopSupervisorCallLogged = true;
      brief.finalized = true;
      brief.finalizedAt = '2026-01-01T15:00:00';

      const dupBrief = sanitizeBriefForDuplicate(brief, '2026-06-15');
      expect(dupBrief.date).toBe('2026-06-15');
      expect(dupBrief.workOrderNo).toBe('WO-1234');
      expect(dupBrief.walkDownComplete).toBe('PENDING');
      expect(dupBrief.erpVerified).toBe('PENDING');
      expect(dupBrief.crewRows[0].firstBrief).toBe(false);
      expect(dupBrief.crewRows[0].firstBriefAt).toBeNull();
      expect(dupBrief.crewRows[0].secondBrief).toBe(false);
      expect(dupBrief.crewRows[0].secondBriefAt).toBeNull();
      expect(dupBrief.zop.testedDeenergized).toBe('PENDING');
      expect(dupBrief.zop.equipmentGrounded).toBe('PENDING');
      expect(dupBrief.picReview.postJobBriefing).toBe('PENDING');
      expect(dupBrief.picReview.initials).toBe('');
      expect(dupBrief.supervisorReview.initials).toBe('');
      expect(dupBrief.peerCheck.peerInitials).toBe('');
      expect(dupBrief.redStopSupervisorCallLogged).toBe(false);
      expect(dupBrief.finalized).toBe(false);
      expect(dupBrief.finalizedAt).toBeNull();

      const uas = createDefaultUasPreflight();
      uas.projectNoDesc = 'PRJ-555';
      uas.uasModel = 'Parrot Anafi UKR';
      uas.rows = uas.rows.map((r) => ({ ...r, status: 'PASS' }));
      const dupUas = sanitizeUasForDuplicate(uas, '2026-06-15', 'Site B — 09:00 AM');
      expect(dupUas.date).toBe('2026-06-15');
      expect(dupUas.locationTime).toBe('Site B — 09:00 AM');
      expect(dupUas.projectNoDesc).toBe('PRJ-555');
      expect(dupUas.uasModel).toBe('Parrot Anafi UKR');
      expect(dupUas.rows.every((r) => r.status === 'PENDING')).toBe(true);
    });

    it('Share Intent prioritizes !3d<lat>!4d<lon> (last match) over @lat,lon viewport center', () => {
      const mapsUrl =
        'https://www.google.com/maps/place/Test+Site/@41.100000,-87.100000,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d41.881832!4d-87.623177!16s%2Fg%2F11c';
      const coords = extractCoordsFromGoogleMapsUrl(mapsUrl);
      expect(coords).not.toBeNull();
      expect(coords!.lat).toBeCloseTo(41.881832, 5);
      expect(coords!.lon).toBeCloseTo(-87.623177, 5);

      const parsed = parseShareText(`Shared pin ${mapsUrl}`);
      expect(parsed.source).toBe('google-maps');
      expect(parsed.lat).toBeCloseTo(41.881832, 5);
      expect(parsed.lon).toBeCloseTo(-87.623177, 5);
    });

    it('Private Team Template JSON import/export round-trips cleanly via store (including multi-column MAD table & metadata)', () => {
      checklistStore.updateTemplate({
        companyName: 'Acme Field Survey LLC',
        briefFormCode: 'FORM-TEST-100 REV 1',
        briefDispatchPhone: '555-0100',
        madTableTitle: 'SUBSTATION MAD DISTANCES',
        madTableEffectiveDate: 'Eff. 01/01/2027',
        madTableSourceNote: 'Verify current utility MAD card',
        madLookupTable: [
          {
            voltageLabel: '138 kV',
            madText: '15 ft 0 in',
            unqualifiedText: '15 ft 0 in',
            phaseToGroundText: '3 ft 6 in',
            phaseToPhaseText: '4 ft 11 in',
            notes: 'Verify card',
          },
        ],
      });
      checklistStore.addSupervisor({ name: 'Sam Supervisor', phone: '555-0199', initials: 'SS' });

      const exported = checklistStore.exportPrivateTemplateJson();
      resetChecklistStoreForTests();
      expect(checklistStore.getState().profile.template.companyName).toBe('Your Company');
      expect(checklistStore.getState().profile.template.briefFormCode).toBe('');

      const res = checklistStore.importPrivateTemplateJson(exported);
      expect(res.ok).toBe(true);
      const importedTpl = checklistStore.getState().profile.template;
      expect(importedTpl.companyName).toBe('Acme Field Survey LLC');
      expect(importedTpl.briefFormCode).toBe('FORM-TEST-100 REV 1');
      expect(importedTpl.briefDispatchPhone).toBe('555-0100');
      expect(importedTpl.madTableTitle).toBe('SUBSTATION MAD DISTANCES');
      expect(importedTpl.madTableEffectiveDate).toBe('Eff. 01/01/2027');
      expect(importedTpl.madTableSourceNote).toBe('Verify current utility MAD card');
      expect(importedTpl.madLookupTable).toHaveLength(1);
      expect(importedTpl.madLookupTable[0]).toMatchObject({
        voltageLabel: '138 kV',
        madText: '15 ft 0 in',
        unqualifiedText: '15 ft 0 in',
        phaseToGroundText: '3 ft 6 in',
        phaseToPhaseText: '4 ft 11 in',
        notes: 'Verify card',
      });
      expect(checklistStore.getState().profile.supervisors).toHaveLength(1);
    });

    it('store CSV export uses sanitizeCsvCell on every cell', () => {
      checklistStore.updateBrief((prev) => ({
        ...prev,
        workOrderNo: '=HYPERLINK("http://evil")',
        jobLocation: '-87.6298',
      }));
      checklistStore.saveCurrentBrief();
      const csv = checklistStore.exportHistoryCsv();
      expect(csv).toContain('"\'=HYPERLINK(""http://evil"")"');
      expect(csv).toContain('"-87.6298"');
    });

    it('sanitizeCsvCell neutralizes formula injection while preserving negative numbers', () => {
      expect(sanitizeCsvCell('=CMD()')).toBe('"\'=CMD()"');
      expect(sanitizeCsvCell('+1+2')).toBe('"\'+1+2"');
      expect(sanitizeCsvCell('-SUM(A1:A2)')).toBe('"\'-SUM(A1:A2)"');
      expect(sanitizeCsvCell('@HYPERLINK("x")')).toBe('"\'@HYPERLINK(""x"")"');
      expect(sanitizeCsvCell('-87.6298')).toBe('"-87.6298"');
      expect(sanitizeCsvCell('-42')).toBe('"-42"');
      expect(sanitizeCsvCell('Normal text')).toBe('"Normal text"');
    });

    it('builds v1.0.2 zero-space ALL-CAPS MMDDYYYY filenames with dots, fallbacks, path-traversal safety, and no dangling dash', () => {
      // Exact primary Job Brief & Drone Pre-Flight formats
      const brief = createDefaultJobBrief();
      brief.jobNumber = '2600357.430';
      brief.date = '2026-12-30';
      brief.personGivingBrief = 'Chris Reed';
      expect(buildBriefFilename(brief)).toBe('2600357.430-JOB_BRIEF-12302026-CR.pdf');

      const uas = createDefaultUasPreflight();
      uas.jobNumber = '2600357.430';
      uas.date = '2026-12-30';
      uas.pilotInCommand = 'Chris Reed';
      expect(buildUasFilename(uas)).toBe('2600357.430-PREFLIGHT_CHECKLIST-12302026-CR.pdf');

      // Zero spaces even with extra whitespace inputs
      brief.jobNumber = '2600357.430  phase 1';
      const spacedBriefName = buildBriefFilename(brief);
      expect(spacedBriefName).toBe('2600357.430_PHASE_1-JOB_BRIEF-12302026-CR.pdf');
      expect(/\s/.test(spacedBriefName)).toBe(false);

      // Lowercase job number uppercased cleanly
      brief.jobNumber = '26-352a';
      expect(buildBriefFilename(brief)).toBe('26-352A-JOB_BRIEF-12302026-CR.pdf');

      // Job Brief taskNo / workOrderNo fallback when jobNumber is blank
      brief.jobNumber = '';
      brief.taskNo = 'TSK 402/A';
      brief.workOrderNo = 'WO-999';
      expect(buildBriefFilename(brief)).toBe('TSK_402_A-JOB_BRIEF-12302026-CR.pdf');

      brief.taskNo = '';
      expect(buildBriefFilename(brief)).toBe('WO-999-JOB_BRIEF-12302026-CR.pdf');

      // Drone leading job-number extraction from projectNoDesc
      uas.jobNumber = '';
      uas.projectNoDesc = '2600357.430 - Substation Topo';
      expect(extractLeadingJobToken(uas.projectNoDesc)).toBe('2600357.430');
      expect(buildUasFilename(uas)).toBe('2600357.430-PREFLIGHT_CHECKLIST-12302026-CR.pdf');

      // Path-traversal safety
      const safeToken = sanitizeJobNumberForFilename('../2600357.430/a:b');
      expect(safeToken).not.toContain('..');
      expect(safeToken).not.toMatch(/[\\/:*?"<>|\s]/);
      expect(safeToken).toBe('2600357.430_a_b');
      brief.jobNumber = '../2600357.430/a:b';
      expect(buildBriefFilename(brief)).toBe('2600357.430_A_B-JOB_BRIEF-12302026-CR.pdf');

      // Blank initials -> NO dangling dash
      brief.jobNumber = '2600357.430';
      brief.personGivingBrief = '';
      brief.crewRows = [];
      expect(buildBriefFilename(brief, { defaultInitials: '' })).toBe(
        '2600357.430-JOB_BRIEF-12302026.pdf'
      );
      uas.jobNumber = '2600357.430';
      uas.pilotInCommand = '';
      expect(buildUasFilename(uas, { defaultInitials: '' })).toBe(
        '2600357.430-PREFLIGHT_CHECKLIST-12302026.pdf'
      );

      // Custom profile filename formatting options (date format, separator, case)
      expect(formatFilenameDate('2026-12-30', 'YYYY-MM-DD')).toBe('2026-12-30');
      expect(formatFilenameDate('2026-12-30', 'MM-DD-YYYY')).toBe('12-30-2026');
      expect(deriveInitialsForFilename('Chris Reed')).toBe('CR');
      brief.personGivingBrief = 'Chris Reed';
      expect(
        buildBriefFilename(brief, {
          filenameDateFormat: 'YYYY-MM-DD',
          filenameSeparator: '_',
          filenameUppercase: true,
        })
      ).toBe('2600357.430_JOB_BRIEF_2026-12-30_CR.pdf');
    });
  });

  describe('8. STRICT PDF Page Counts, US Dates, Clean N/A Cascade, Notes Clamp & Blank Template Fields', () => {
    it('formats dates as US MM/DD/YYYY in locationWeather helpers', () => {
      expect(formatUsDate('2026-12-29')).toBe('12/29/2026');
      expect(formatUsDate('2026-01-05')).toBe('01/05/2026');
      expect(formatUsDate('N/A')).toBe('N/A');
      expect(formatUsDate('')).toBe('');

      const ts = formatLocalTimestamp(new Date(2026, 11, 29, 20, 31, 0));
      expect(ts).toBe('12/29/2026 8:31 PM');
    });

    it('generateJobBriefPdf produces %PDF- with STRICTLY 2 pages, US dates, ZOP N/A cascade, no duplicate body N/A, and omits Sub-Hazards: None flagged', async () => {
      let brief = createDefaultJobBrief();
      brief = applySiteContextModifier(brief, 'activeSubstation');
      brief.date = '2026-12-29';
      brief.workOrderNo = 'WO-2026-101';
      brief.jobLocation = '320 Marhill Court, Crystal Lake, Illinois';
      brief.crewRows = [
        {
          id: 'c1',
          name: 'Alex Field',
          initials: 'AF',
          firstBrief: true,
          firstBriefAt: '8:15 AM',
          secondBrief: false,
          secondBriefAt: null,
          jobLocations: '320 Marhill Court, Crystal Lake, Illinois',
        },
      ];
      const blankTemplate: TemplateConfig = {
        ...DEFAULT_TEMPLATE_CONFIG,
        briefFormCode: '',
        briefDispatchPhone: '',
        briefLegalFooter: '',
      };

      const doc = buildJobBriefPdfDoc(brief, blankTemplate);
      expect(doc.getNumberOfPages()).toBe(2);

      const res = await generateJobBriefPdf(brief, blankTemplate);
      expect(res.pageCount).toBe(2);
      const header = bytesToLatin1(res.bytes.slice(0, 5));
      expect(header).toBe('%PDF-');

      const rawText = unescapePdfText(bytesToLatin1(res.bytes));
      expect(rawText).not.toMatch(/\\\\[a-zA-Z0-9_.-]+\\/);
      expect(rawText).not.toContain('placeholder');
      // US Date format MM/DD/YYYY (not YYYY-MM-DD)
      expect(rawText).toContain('12/29/2026');
      expect(rawText).not.toContain('2026-12-29');
      // Omit "Sub-Hazards: None flagged" when 0 sub-hazards selected (Error Traps defaults to [])
      expect(rawText).not.toContain('None flagged');
      // Still prints MAD distances on Page 1 even when ZOP masterNa is true
      expect(rawText).toContain('See ALL MAD table below');
      expect(rawText).toContain('All MAD Reviewed w/ Crew:');
      expect(rawText).toContain('121.1-145 kV (138 kV)');
      expect(rawText).toContain('15 ft 0 in');
      // Preserves middot in STAR Points
      expect(rawText).toContain("AVOID SLIPS, TRIPS & FALLS \u00b7 OBSERVE MAD");
      // No duplicate body "(N/A) Tj" when header N/A boxes are checked:
      // Compare against toggling midShiftNa/conditionChangeNa/workersAlterationNa off (still empty body)
      const briefUncheckedNa = {
        ...brief,
        midShiftNa: false,
        conditionChangeNa: false,
        zop: { ...brief.zop, masterNa: false, workersAlterationNa: false },
      };
      const uncheckedRes = await generateJobBriefPdf(briefUncheckedNa, blankTemplate);
      const countNaLabels = (pdfBytes: Uint8Array) =>
        (bytesToLatin1(pdfBytes).match(/\(N\/A\) Tj/g) || []).length;
      // Same exact count of "(N/A) Tj" labels (header labels only — ZERO extra body "N/A" strings!)
      expect(countNaLabels(res.bytes)).toBe(countNaLabels(uncheckedRes.bytes));
      // ZOP master N/A cascade draws additional vector checkmarks on all PENDING ZOP sub-rows
      const countCheckCap = (pdfBytes: Uint8Array) =>
        (bytesToLatin1(pdfBytes).match(/\b1 J\b/g) || []).length;
      expect(countCheckCap(res.bytes)).toBeGreaterThan(countCheckCap(uncheckedRes.bytes) + 5);
    });

    it('v1.0.3: Standard Topo job stays strictly 2 pages with includeAllMadDistances=false; Active Substation 6-row OSHA (3-panel), 10-row multi-column (2-panel), and empty MAD table ALL stay strictly 2 pages on Page 1', async () => {
      // 1. Standard Topo job (standard site)
      const stdBrief = applyJobPreset(createDefaultJobBrief(), 'topo');
      expect(stdBrief.includeAllMadDistances).toBe(false);
      const stdRes = await generateJobBriefPdf(stdBrief, DEFAULT_TEMPLATE_CONFIG);
      expect(stdRes.pageCount).toBe(2);
      const stdText = unescapePdfText(bytesToLatin1(stdRes.bytes));
      expect(stdText).toContain('Page 1 of 2');
      expect(stdText).toContain('Page 2 of 2');
      expect(stdText).not.toContain('Page 3 of');
      expect(stdText).not.toContain('All MAD Reviewed w/ Crew:');

      // Helper assertions: OSHA baseline & compact summary & CSV/tab parser
      expect(OSHA_TABLE_A_UNQUALIFIED_BASELINE).toHaveLength(6);
      const summary = formatCompactMadSummary(OSHA_TABLE_A_UNQUALIFIED_BASELINE);
      expect(summary).toContain('Up to 50 kV: 10 ft 0 in');
      expect(summary).toContain('Over 750 to 1,000 kV: 45 ft 0 in');
      const parsedCsv = parseMadRowsFromDelimitedText(
        'Voltage, MAD\n138 kV, 15 ft 0 in, 3 ft 6 in, 4 ft 11 in\n345 kV, 20 ft 0 in, 8 ft 6 in, 12 ft 0 in'
      );
      expect(parsedCsv).toHaveLength(2);
      expect(parsedCsv[0]).toMatchObject({
        voltageLabel: '138 kV',
        madText: '15 ft 0 in',
        phaseToGroundText: '3 ft 6 in',
        phaseToPhaseText: '4 ft 11 in',
      });

      // 2. Active Substation + 6-row OSHA baseline (Voltage | MAD -> 3-panel mode)
      const oshaBrief = applySiteContextModifier(
        applyJobPreset(createDefaultJobBrief(), 'topo'),
        'activeSubstation'
      );
      expect(oshaBrief.includeAllMadDistances).toBe(true);
      expect(oshaBrief.allMadReviewed).toBe('PENDING');
      const oshaTemplate: TemplateConfig = {
        ...DEFAULT_TEMPLATE_CONFIG,
        madTableTitle: 'OSHA 1926.1408 Table A (Unqualified)',
        madTableEffectiveDate: 'Eff. 01/01/2027',
        madTableSourceNote: 'Verify current utility MAD card',
        madLookupTable: OSHA_TABLE_A_UNQUALIFIED_BASELINE.map((r) => ({ ...r })),
      };
      const oshaRes = await generateJobBriefPdf(oshaBrief, oshaTemplate);
      expect(oshaRes.pageCount).toBe(2);
      const oshaRaw = unescapePdfText(bytesToLatin1(oshaRes.bytes));
      expect(oshaRaw).toContain('Page 1 of 2');
      expect(oshaRaw).toContain('Page 2 of 2');
      expect(oshaRaw).not.toContain('Page 3 of');
      for (const row of OSHA_TABLE_A_UNQUALIFIED_BASELINE) {
        expect(oshaRaw).toContain(row.voltageLabel);
        expect(oshaRaw).toContain(row.madText);
      }

      // 3. Active Substation + 10-row multi-column stress test (Voltage | Unqual | P-G | P-P -> 2-panel mode)
      const stressRows = [
        { voltageLabel: '0.3 - 0.75 kV', madText: '10 ft 0 in', unqualifiedText: '10 ft 0 in', phaseToGroundText: 'Avoid Contact', phaseToPhaseText: 'Avoid Contact' },
        { voltageLabel: '4 kV', madText: '10 ft 0 in', unqualifiedText: '10 ft 0 in', phaseToGroundText: '2 ft 2 in', phaseToPhaseText: '2 ft 3 in' },
        { voltageLabel: '12 kV', madText: '10 ft 0 in', unqualifiedText: '10 ft 0 in', phaseToGroundText: '2 ft 3 in', phaseToPhaseText: '2 ft 4 in' },
        { voltageLabel: '34.5 kV', madText: '10 ft 0 in', unqualifiedText: '10 ft 0 in', phaseToGroundText: '2 ft 7 in', phaseToPhaseText: '2 ft 10 in' },
        { voltageLabel: '69 kV', madText: '15 ft 0 in', unqualifiedText: '15 ft 0 in', phaseToGroundText: '3 ft 4 in', phaseToPhaseText: '3 ft 11 in' },
        { voltageLabel: '138 kV', madText: '15 ft 0 in', unqualifiedText: '15 ft 0 in', phaseToGroundText: '3 ft 7 in', phaseToPhaseText: '5 ft 0 in' },
        { voltageLabel: '161 kV', madText: '15 ft 0 in', unqualifiedText: '15 ft 0 in', phaseToGroundText: '4 ft 0 in', phaseToPhaseText: '5 ft 8 in' },
        { voltageLabel: '230 kV', madText: '20 ft 0 in', unqualifiedText: '20 ft 0 in', phaseToGroundText: '5 ft 3 in', phaseToPhaseText: '7 ft 6 in' },
        { voltageLabel: '345 kV', madText: '20 ft 0 in', unqualifiedText: '20 ft 0 in', phaseToGroundText: '8 ft 6 in', phaseToPhaseText: '12 ft 0 in' },
        { voltageLabel: '765 kV', madText: '45 ft 0 in', unqualifiedText: '45 ft 0 in', phaseToGroundText: '15 ft 0 in', phaseToPhaseText: '21 ft 0 in' },
      ];
      const stressBrief = {
        ...oshaBrief,
        allMadReviewed: 'YES' as const,
      };
      const stressTemplate: TemplateConfig = {
        ...DEFAULT_TEMPLATE_CONFIG,
        madTableTitle: 'SUBSTATION MAD DISTANCES',
        madTableEffectiveDate: 'Eff. 01/01/2027',
        madTableSourceNote: 'Verify current utility MAD card',
        madLookupTable: stressRows,
      };
      const stressRes = await generateJobBriefPdf(stressBrief, stressTemplate);
      expect(stressRes.pageCount).toBe(2);
      const stressRaw = unescapePdfText(bytesToLatin1(stressRes.bytes));
      expect(stressRaw).toContain('Page 1 of 2');
      expect(stressRaw).toContain('Page 2 of 2');
      expect(stressRaw).not.toContain('Page 3 of');
      expect(stressRaw).toContain('Qual P-G');
      expect(stressRaw).toContain('Qual P-P');
      for (const row of stressRows) {
        expect(stressRaw).toContain(row.voltageLabel);
        expect(stressRaw).toContain(row.unqualifiedText);
        expect(stressRaw).toContain(row.phaseToGroundText);
        expect(stressRaw).toContain(row.phaseToPhaseText);
      }

      // 4. Empty madLookupTable + Active Substation -> strictly 2 pages, clean warning notice, zero crash
      const emptyTemplate: TemplateConfig = {
        ...DEFAULT_TEMPLATE_CONFIG,
        madLookupTable: [],
      };
      const emptyRes = await generateJobBriefPdf(oshaBrief, emptyTemplate);
      expect(emptyRes.pageCount).toBe(2);
      const emptyRaw = unescapePdfText(bytesToLatin1(emptyRes.bytes));
      expect(emptyRaw).toContain('MAD Table not configured');
      expect(emptyRaw).toContain('Page 1 of 2');
      expect(emptyRaw).toContain('Page 2 of 2');
      expect(emptyRaw).not.toContain('Page 3 of');
    });

    it('v1.0.4: fresh DEFAULT_TEMPLATE_CONFIG seeds verified 10-row OSHA Combined MAD Baseline (Unqual + R-6/R-7), preserves non-destructive hydration migration, and prints strictly 2 pages cleanly', async () => {
      // 1. Fresh DEFAULT_TEMPLATE_CONFIG asserts exact 10 rows + metadata
      expect(OSHA_COMBINED_MAD_BASELINE).toHaveLength(10);
      expect(DEFAULT_TEMPLATE_CONFIG.madLookupTable).toHaveLength(10);
      expect(DEFAULT_TEMPLATE_CONFIG.madTableTitle).toBe(OSHA_COMBINED_MAD_METADATA.madTableTitle);
      expect(DEFAULT_TEMPLATE_CONFIG.madTableEffectiveDate).toBe('Eff. 01/01/2027');
      expect(DEFAULT_TEMPLATE_CONFIG.madTableSourceNote).toContain('1910.269 R-6 & R-7');

      // Explicitly assert critical verified OSHA values (Row 7 69kV, Row 9 345kV, Row 10 765kV)
      const row7 = DEFAULT_TEMPLATE_CONFIG.madLookupTable[6];
      expect(row7).toMatchObject({
        voltageLabel: '46.1-72.5 kV (69 kV)',
        madText: '15 ft 0 in',
        unqualifiedText: '15 ft 0 in',
        phaseToGroundText: '3 ft 4 in',
        phaseToPhaseText: '4 ft 0 in',
      });

      const row9 = DEFAULT_TEMPLATE_CONFIG.madLookupTable[8];
      expect(row9).toMatchObject({
        voltageLabel: '242.1-362 kV (345 kV)',
        madText: '20 ft 0 in',
        unqualifiedText: '20 ft 0 in',
        phaseToGroundText: '11 ft 3 in',
        phaseToPhaseText: '18 ft 2 in',
      });
      expect(row9.phaseToGroundText).not.toBe('11 ft 0 in');
      expect(row9.phaseToPhaseText).not.toBe('15 ft 9 in');

      const row10 = DEFAULT_TEMPLATE_CONFIG.madLookupTable[9];
      expect(row10).toMatchObject({
        voltageLabel: '550.1-800 kV (765 kV)',
        madText: '45 ft 0 in',
        unqualifiedText: '45 ft 0 in',
        phaseToGroundText: '22 ft 7 in',
        phaseToPhaseText: '37 ft 5 in',
      });

      // Every row keeps BOTH madText and unqualifiedText populated for v1.0 compatibility
      for (const row of DEFAULT_TEMPLATE_CONFIG.madLookupTable) {
        expect(row.madText).toBeTruthy();
        expect(row.unqualifiedText).toBe(row.madText);
      }

      // 2. Hydration migration tests:
      // 2a. Legacy empty madLookupTable (madTableUserCleared unset) -> seeds 10-row baseline
      const hydratedLegacyEmpty = migrateHydratedProfile({
        template: {
          ...DEFAULT_TEMPLATE_CONFIG,
          madLookupTable: [],
          madTableTitle: '',
          madTableEffectiveDate: '',
          madTableSourceNote: '',
          madTableUserCleared: undefined,
        },
      });
      expect(hydratedLegacyEmpty.template.madLookupTable).toHaveLength(10);
      expect(hydratedLegacyEmpty.template.madLookupTable[8].phaseToPhaseText).toBe('18 ft 2 in');
      expect(hydratedLegacyEmpty.template.madTableTitle).toBe(
        OSHA_COMBINED_MAD_METADATA.madTableTitle
      );

      // 2b. Legacy custom non-empty rows -> NEVER overwritten!
      const customRows = [
        { voltageLabel: 'Custom 69 kV', madText: '12 ft 0 in', phaseToGroundText: '3 ft 5 in' },
      ];
      const hydratedCustom = migrateHydratedProfile({
        template: {
          ...DEFAULT_TEMPLATE_CONFIG,
          madLookupTable: customRows,
          madTableTitle: 'My Utility Card',
          madTableEffectiveDate: 'Eff. 01/01/2027',
          madTableSourceNote: 'Internal card',
        },
      });
      expect(hydratedCustom.template.madLookupTable).toHaveLength(1);
      expect(hydratedCustom.template.madLookupTable[0].voltageLabel).toBe('Custom 69 kV');
      expect(hydratedCustom.template.madTableTitle).toBe('My Utility Card');

      // 2c. Explicitly user-cleared table (madTableUserCleared: true) -> stays empty!
      const hydratedCleared = migrateHydratedProfile({
        template: {
          ...DEFAULT_TEMPLATE_CONFIG,
          madLookupTable: [],
          madTableUserCleared: true,
        },
      });
      expect(hydratedCleared.template.madLookupTable).toHaveLength(0);
      expect(hydratedCleared.template.madTableUserCleared).toBe(true);

      // Importing a Private Team Template JSON with madLookupTable: [] sets madTableUserCleared: true
      const emptyTplJson = JSON.stringify({
        schemaVersion: 1,
        template: { madLookupTable: [] },
      });
      const impRes = checklistStore.importPrivateTemplateJson(emptyTplJson);
      expect(impRes.ok).toBe(true);
      expect(checklistStore.getState().profile.template.madLookupTable).toHaveLength(0);
      expect(checklistStore.getState().profile.template.madTableUserCleared).toBe(true);

      // 3. Topo + Active Substation with seeded 10-row baseline -> strictly 2-page PDF with ALL 10 rows unclipped!
      const freshSubBrief = applySiteContextModifier(
        applyJobPreset(createDefaultJobBrief(), 'topo'),
        'activeSubstation'
      );
      expect(freshSubBrief.allMadReviewed).toBe('PENDING');
      const freshPdfRes = await generateJobBriefPdf(freshSubBrief, DEFAULT_TEMPLATE_CONFIG);
      expect(freshPdfRes.pageCount).toBe(2);
      const freshRaw = unescapePdfText(bytesToLatin1(freshPdfRes.bytes));
      expect(freshRaw).toContain('Page 1 of 2');
      expect(freshRaw).toContain('Page 2 of 2');
      expect(freshRaw).not.toContain('Page 3 of');
      expect(freshRaw).toContain('18 ft 2 in');
      expect(freshRaw).toContain('37 ft 5 in');
      for (const row of OSHA_COMBINED_MAD_BASELINE) {
        expect(freshRaw).toContain(row.voltageLabel);
        expect(freshRaw).toContain(row.unqualifiedText!);
        expect(freshRaw).toContain(row.phaseToGroundText!);
        expect(freshRaw).toContain(row.phaseToPhaseText!);
      }
    });

    it('generateUasPreflightPdf produces %PDF- with STRICTLY 1 page, US dates, verbatim rev3 items, and clean 600+ char notes clamp', async () => {
      const uas = createDefaultUasPreflight();
      uas.date = '2026-12-29';
      uas.jobNumber = '2600357.430';
      uas.pilotInCommand = 'Jordan Pilot';
      uas.faaRegNo = 'FA3TEST107';
      uas.projectNoDesc = 'Corridor Topo Survey 2026';
      uas.airspaceAttachedNoted = true;
      uas.notes =
        'Long field mission notes checking strict single-page truncation behavior: ' +
        'Wind shifts expected near tree line after 11:00 AM, maintain visual line of sight ' +
        'with VO stationed on south berm, keep minimum 50 ft lateral offset from utility poles, ' +
        'verify battery temperatures remain above 60F before launch, confirm RTK fix status ' +
        'prior to photogrammetry grid start, log landing reserve at 30 percent, inspect props ' +
        'between flights, coordinate site access with superintendent on channel 2, and confirm ' +
        'no low-flying agricultural aircraft operating in the vicinity of the survey boundary. ' +
        'Verify spare controller battery and landing pad anchors prior to final motor start. ' +
        'Additional overflow verification text confirming multi-line clamp appends ellipsis ' +
        'cleanly without ever spilling onto a second page under any field note length.';
      expect(uas.notes.length).toBeGreaterThanOrEqual(800);

      const blankTemplate: TemplateConfig = {
        ...DEFAULT_TEMPLATE_CONFIG,
        uasFormCode: '',
        uasFooterNote: '',
      };

      const doc = buildUasPreflightPdfDoc(uas, blankTemplate);
      expect(doc.getNumberOfPages()).toBe(1);

      const res = await generateUasPreflightPdf(uas, blankTemplate, {
        filenameDateFormat: 'MMDDYYYY',
        filenameSeparator: '-',
        filenameUppercase: true,
      });
      expect(res.pageCount).toBe(1);
      expect(res.filename).toBe('2600357.430-PREFLIGHT_CHECKLIST-12292026-JP.pdf');
      const header = bytesToLatin1(res.bytes.slice(0, 5));
      expect(header).toBe('%PDF-');

      const rawText = unescapePdfText(bytesToLatin1(res.bytes));
      expect(rawText).not.toMatch(/\\\\[a-zA-Z0-9_.-]+\\/);
      expect(rawText).toContain('12/29/2026');
      expect(rawText).not.toContain('2026-12-29');
      expect(rawText).toContain('2600357.430 - Corridor Topo Survey 2026');
      expect(rawText).toContain('Dronetag');
      expect(rawText).toContain('2,640 feet');
      expect(rawText).toContain('Ground Obstructions');
      expect(rawText).toContain('<<Airspace map noted attached>>');
      expect(rawText).toContain('...');
    });
  });
});
