import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudSun,
  FileDown,
  HardHat,
  Leaf,
  Lock,
  MapPin,
  Phone,
  Plus,
  RotateCcw,
  Save,
  Settings,
  ShieldAlert,
  Trash2,
  Unlock,
  UserPlus,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  buildBriefFilename,
  canFinalizeBrief,
  getBriefRedStopRows,
  isBriefRedStopActive,
  type CrewInitialRow,
  type EnvironmentalKey,
  type JobPresetKey,
  type MitigationToolKey,
  type PpeKey,
  type QualityReviewBlock,
  type RiskLevel,
  type RiskRowState,
  type SiteContextOption,
  type WorkerAlterationRow,
  type YesNa,
} from '../types/fieldChecklists';
import {
  DEFAULT_MAD_TABLE,
  ENVIRONMENTAL_ITEMS,
  ERP_QUICK_CHIPS,
  GLOVE_CLASS_OPTIONS,
  JOB_PRESETS,
  MITIGATION_TOOL_ITEMS,
  NON_ELECTRICAL_LOTO_TAGS,
  NUM_GROUNDS_OPTIONS,
  PPE_ITEMS,
  STAR_GLOVE_CHANGE_OPTIONS,
  applyJobPreset,
  applySiteContextModifier,
} from '../data/jobBriefDefaults';
import { checklistStore, useChecklistStore } from '../store/useChecklistStore';
import {
  deriveSeasonalBriefFlags,
  formatLocalTime12,
  formatLocalTimestamp,
} from '../services/locationWeather';
import { generateJobBriefPdf } from '../services/pdfGenerator';

const PRESET_BUTTON_KEYS: Exclude<JobPresetKey, 'custom'>[] = [
  'boundaryStaking',
  'boreRouteStaking',
  'utilityStaking',
  'topo',
];

function sanitizeTelHref(phone: string): string {
  const cleaned = phone.replace(/[^0-9+*#]/g, '');
  return cleaned ? `tel:${cleaned}` : 'tel:911';
}

function makeRowId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function YesNaToggle({
  label,
  value,
  onChange,
  compact = false,
}: {
  label: string;
  value: YesNa;
  onChange: (next: YesNa) => void;
  compact?: boolean;
}) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 ${
        compact ? 'py-1.5' : 'py-2'
      }`}
    >
      <span className="text-sm font-semibold text-slate-800">{label}</span>
      <div className="flex shrink-0 items-center gap-1.5" role="group" aria-label={label}>
        <button
          type="button"
          onClick={() => onChange(value === 'YES' ? 'PENDING' : 'YES')}
          aria-pressed={value === 'YES'}
          className={`min-h-[44px] min-w-[60px] rounded-lg border px-3 text-sm font-bold transition-colors ${
            value === 'YES'
              ? 'border-emerald-700 bg-emerald-700 text-white'
              : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
          }`}
        >
          Yes
        </button>
        <button
          type="button"
          onClick={() => onChange(value === 'NA' ? 'PENDING' : 'NA')}
          aria-pressed={value === 'NA'}
          className={`min-h-[44px] min-w-[60px] rounded-lg border px-3 text-sm font-bold transition-colors ${
            value === 'NA'
              ? 'border-slate-700 bg-slate-700 text-white'
              : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
          }`}
        >
          N/A
        </button>
      </div>
    </div>
  );
}

function RiskLevelSelector({
  ariaLabel,
  value,
  onChange,
}: {
  ariaLabel: string;
  value: RiskLevel;
  onChange: (next: RiskLevel) => void;
}) {
  const levels: { level: RiskLevel; activeClass: string; idleClass: string }[] = [
    {
      level: 'LOW',
      activeClass: 'border-emerald-700 bg-emerald-700 text-white shadow-sm',
      idleClass: 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100',
    },
    {
      level: 'MED',
      activeClass: 'border-amber-600 bg-amber-500 text-slate-950 shadow-sm',
      idleClass: 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100',
    },
    {
      level: 'HIGH',
      activeClass: 'border-red-800 bg-red-700 text-white shadow-sm',
      idleClass: 'border-red-300 bg-red-50 text-red-900 hover:bg-red-100',
    },
  ];

  return (
    <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={ariaLabel}>
      {levels.map(({ level, activeClass, idleClass }) => {
        const active = value === level;
        return (
          <button
            key={level}
            type="button"
            onClick={() => onChange(level)}
            aria-pressed={active}
            className={`min-h-[44px] rounded-lg border px-2 text-xs font-extrabold tracking-wide transition-colors ${
              active ? activeClass : idleClass
            }`}
          >
            {level}
          </button>
        );
      })}
    </div>
  );
}

function QualityReviewCard({
  title,
  block,
  onChange,
}: {
  title: string;
  block: QualityReviewBlock;
  onChange: (patch: Partial<QualityReviewBlock>) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-300 bg-slate-50/70 p-3.5">
      <h3 className="mb-2 border-b border-slate-200 pb-1.5 text-sm font-extrabold uppercase tracking-wide text-[#0f1f38]">
        {title}
      </h3>
      <div className="divide-y divide-slate-200">
        <YesNaToggle
          label="Post Job Briefing"
          value={block.postJobBriefing}
          onChange={(v) => onChange({ postJobBriefing: v })}
          compact
        />
        <YesNaToggle
          label="Follow Up Required"
          value={block.followUpRequired}
          onChange={(v) => onChange({ followUpRequired: v })}
          compact
        />
      </div>
      <div className="mt-2.5 space-y-2.5">
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
            Comments
          </span>
          <textarea
            rows={2}
            value={block.comments}
            onChange={(e) => onChange({ comments: e.target.value })}
            placeholder="Quality review comments..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400"
          />
        </label>
        <div className="grid grid-cols-2 gap-2.5">
          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
              Initials
            </span>
            <input
              type="text"
              maxLength={8}
              value={block.initials}
              onChange={(e) => onChange({ initials: e.target.value.toUpperCase() })}
              placeholder="Initials"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold uppercase text-slate-900"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
              Date
            </span>
            <input
              type="date"
              value={block.date}
              onChange={(e) => onChange({ date: e.target.value })}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
            />
          </label>
        </div>
      </div>
    </div>
  );
}

export interface JobBriefingTabProps {
  onOpenSettings?: () => void;
}

export function JobBriefingTab({ onOpenSettings }: JobBriefingTabProps = {}) {
  const {
    brief,
    profile,
    device,
    isLocating,
    isLoadingWeather,
    updateBrief,
    addSupervisor,
    rememberRecentValue,
    saveCurrentBrief,
    resetBrief,
    refreshDeviceLocation,
    refreshWeather,
    setStatusBanner,
  } = useChecklistStore();

  const [zopExpanded, setZopExpanded] = useState<boolean>(() => !brief.zop.masterNa);
  const [showAddSupervisor, setShowAddSupervisor] = useState(false);
  const [newSupName, setNewSupName] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');
  const [newSupInitials, setNewSupInitials] = useState('');
  const [brieferCustomMode, setBrieferCustomMode] = useState(false);
  const [altName, setAltName] = useState('');
  const [altInitials, setAltInitials] = useState('');
  const [altAction, setAltAction] = useState<'JOINED' | 'LEFT'>('JOINED');
  const [altNote, setAltNote] = useState('');
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const configuredMadTable = profile.template.madLookupTable;
  const madTable =
    configuredMadTable.length > 0 ? configuredMadTable : DEFAULT_MAD_TABLE;
  const showMadPreviewCard =
    brief.includeAllMadDistances === true || brief.siteContext === 'activeSubstation';
  const hasMadPgCol = configuredMadTable.some((r) => Boolean(r.phaseToGroundText?.trim()));
  const hasMadPpCol = configuredMadTable.some((r) => Boolean(r.phaseToPhaseText?.trim()));
  const hasMadNotesCol = configuredMadTable.some((r) => Boolean(r.notes?.trim()));

  const redStopActive = useMemo(() => isBriefRedStopActive(brief), [brief]);
  const redStopRows = useMemo(() => getBriefRedStopRows(brief), [brief]);
  const finalizeAllowed = useMemo(() => canFinalizeBrief(brief), [brief]);
  const pdfFilenamePreview = useMemo(
    () => buildBriefFilename(brief, profile),
    [brief, profile]
  );

  const emergencyPhone = profile.template.briefEmergencyPhone.trim() || '9-1-1';
  const dispatchPhone = profile.template.briefDispatchPhone.trim();

  const rosterNames = useMemo(() => {
    const names = new Set<string>();
    if (profile.pilotBrieferName.trim()) names.add(profile.pilotBrieferName.trim());
    for (const member of profile.crewRoster) {
      if (member.name.trim()) names.add(member.name.trim());
    }
    return Array.from(names);
  }, [profile.crewRoster, profile.pilotBrieferName]);

  const isBrieferInRoster =
    Boolean(brief.personGivingBrief.trim()) &&
    rosterNames.includes(brief.personGivingBrief.trim());
  const showCustomBrieferInput =
    brieferCustomMode ||
    rosterNames.length === 0 ||
    (Boolean(brief.personGivingBrief.trim()) && !isBrieferInRoster);

  const anyMitigationToolChecked = useMemo(
    () =>
      Object.values(brief.mitigationTools).some(Boolean) ||
      Boolean(brief.mitigationToolsOther.trim()),
    [brief.mitigationTools, brief.mitigationToolsOther]
  );

  // ---- Handlers ----

  const handleSelectPreset = (preset: JobPresetKey) => {
    updateBrief((prev) => applyJobPreset(prev, preset));
  };

  const handleSiteContextChange = (nextContext: SiteContextOption) => {
    updateBrief((prev) => applySiteContextModifier(prev, nextContext));
  };

  const handleSupervisorSelect = (supId: string) => {
    if (!supId) {
      updateBrief((prev) => ({
        ...prev,
        supervisorId: '',
        supervisorName: '',
        supervisorPhone: '',
      }));
      return;
    }
    const found = profile.supervisors.find((s) => s.id === supId);
    if (!found) return;
    updateBrief((prev) => ({
      ...prev,
      supervisorId: found.id,
      supervisorName: found.name,
      supervisorPhone: found.phone,
    }));
  };

  const handleQuickAddSupervisor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSupName.trim()) return;
    const created = addSupervisor({
      name: newSupName.trim(),
      phone: newSupPhone.trim(),
      initials: newSupInitials.trim().toUpperCase(),
    });
    updateBrief((prev) => ({
      ...prev,
      supervisorId: created.id,
      supervisorName: created.name,
      supervisorPhone: created.phone,
    }));
    setNewSupName('');
    setNewSupPhone('');
    setNewSupInitials('');
    setShowAddSupervisor(false);
    setStatusBanner(`Supervisor added: ${created.name}`);
  };

  const handleAddCrewFromRoster = (name: string, initials: string) => {
    updateBrief((prev) => {
      const exists = prev.crewRows.some(
        (r) =>
          r.name.trim().toLowerCase() === name.trim().toLowerCase() &&
          r.initials.trim().toUpperCase() === initials.trim().toUpperCase()
      );
      if (exists) return prev;
      const nextRow: CrewInitialRow = {
        id: makeRowId('crew'),
        name,
        initials: initials.toUpperCase(),
        firstBrief: false,
        firstBriefAt: null,
        secondBrief: false,
        secondBriefAt: null,
        jobLocations: prev.jobLocation || '',
      };
      return {
        ...prev,
        crewRows: [...prev.crewRows, nextRow],
      };
    });
  };

  const handleAddCustomCrewRow = () => {
    updateBrief((prev) => ({
      ...prev,
      crewRows: [
        ...prev.crewRows,
        {
          id: makeRowId('crew'),
          name: '',
          initials: '',
          firstBrief: false,
          firstBriefAt: null,
          secondBrief: false,
          secondBriefAt: null,
          jobLocations: prev.jobLocation || '',
        },
      ],
    }));
  };

  const handleUpdateCrewRow = (id: string, patch: Partial<CrewInitialRow>) => {
    updateBrief((prev) => ({
      ...prev,
      crewRows: prev.crewRows.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    }));
  };

  const handleRemoveCrewRow = (id: string) => {
    updateBrief((prev) => ({
      ...prev,
      crewRows: prev.crewRows.filter((row) => row.id !== id),
    }));
  };

  const handleToggleErpChip = (chip: string) => {
    updateBrief((prev) => {
      const hasTag = prev.erpRescueTags.includes(chip);
      const nextTags = hasTag
        ? prev.erpRescueTags.filter((t) => t !== chip)
        : [...prev.erpRescueTags, chip];
      const existingLines = prev.erpRescueNotes
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const nextNotes = hasTag
        ? existingLines.filter((l) => l !== chip).join('\n')
        : existingLines.includes(chip)
          ? existingLines.join('\n')
          : [...existingLines, chip].join('\n');
      return {
        ...prev,
        erpRescueTags: nextTags,
        erpRescueNotes: nextNotes,
      };
    });
  };

  const handleToggleNonElectricalTag = (tag: string) => {
    updateBrief((prev) => {
      const exists = prev.zop.nonElectricalHazardTags.includes(tag);
      return {
        ...prev,
        zop: {
          ...prev.zop,
          nonElectricalHazardTags: exists
            ? prev.zop.nonElectricalHazardTags.filter((t) => t !== tag)
            : [...prev.zop.nonElectricalHazardTags, tag],
        },
      };
    });
  };

  const handleToggleZopMasterNa = () => {
    updateBrief((prev) => {
      const nextMasterNa = !prev.zop.masterNa;
      setZopExpanded(!nextMasterNa);
      return {
        ...prev,
        zop: {
          ...prev.zop,
          masterNa: nextMasterNa,
        },
      };
    });
  };

  const handleVoltageSelect = (voltageLabel: string) => {
    const matched = madTable.find((row) => row.voltageLabel === voltageLabel);
    updateBrief((prev) => ({
      ...prev,
      zop: {
        ...prev.zop,
        voltages: voltageLabel,
        madRequirements: matched ? matched.madText : prev.zop.madRequirements,
      },
    }));
  };

  const handleAddWorkerAlteration = () => {
    if (!altName.trim() && !altInitials.trim()) return;
    const entry: WorkerAlterationRow = {
      id: makeRowId('alt'),
      name: altName.trim(),
      initials: altInitials.trim().toUpperCase(),
      action: altAction,
      timeLocal: formatLocalTime12(),
      note: altNote.trim(),
    };
    updateBrief((prev) => ({
      ...prev,
      zop: {
        ...prev.zop,
        workersAlterationNa: false,
        workersAlterationRows: [...prev.zop.workersAlterationRows, entry],
      },
    }));
    setAltName('');
    setAltInitials('');
    setAltNote('');
  };

  const handleRemoveWorkerAlteration = (id: string) => {
    updateBrief((prev) => ({
      ...prev,
      zop: {
        ...prev.zop,
        workersAlterationRows: prev.zop.workersAlterationRows.filter((r) => r.id !== id),
      },
    }));
  };

  const handleTogglePpe = (key: PpeKey) => {
    updateBrief((prev) => ({
      ...prev,
      ppe: {
        ...prev.ppe,
        [key]: !prev.ppe[key],
      },
    }));
  };

  const handleToggleMitigationTool = (key: MitigationToolKey) => {
    updateBrief((prev) => ({
      ...prev,
      mitigationTools: {
        ...prev.mitigationTools,
        [key]: !prev.mitigationTools[key],
      },
    }));
  };

  const handleClearMitigationToolsNa = () => {
    updateBrief((prev) => ({
      ...prev,
      mitigationTools: {
        testEquipment: false,
        o2GasMonitors: false,
        thermalImaging: false,
        lineOfFireAboveKit: false,
        blowerVentilator: false,
        liveLineTools: false,
        conesSignsBarricades: false,
        rubberGoods: false,
        rulesToDigByShoring: false,
        rigidBarriers: false,
        rescueDevicesWindlass: false,
        loadSecurement: false,
        reviewWorkProcedures: false,
        eventFreeToolbook: false,
        vehicleGround: false,
      },
      conesLightsSuffix: false,
      mitigationToolsOther: '',
    }));
  };

  const handleToggleEnvironmental = (key: EnvironmentalKey) => {
    updateBrief((prev) => {
      const nextVal = !prev.environmental[key];
      const nextEnv = { ...prev.environmental, [key]: nextVal };
      return {
        ...prev,
        environmentalMasterNa: nextVal ? false : prev.environmentalMasterNa,
        environmental: nextEnv,
      };
    });
  };

  const handleUpdateRiskRow = (
    rowId: RiskRowState['id'],
    updater: (row: RiskRowState) => RiskRowState
  ) => {
    updateBrief((prev) => ({
      ...prev,
      riskRows: prev.riskRows.map((row) => (row.id === rowId ? updater(row) : row)),
    }));
  };

  const handleFlagFromLiveWeather = async () => {
    let weather = device.weather;
    if (!weather) {
      if (device.latitude !== null && device.longitude !== null) {
        weather = await refreshWeather(device.latitude, device.longitude, brief.date);
      } else {
        await refreshDeviceLocation({ fetchWeather: true, fetchAirspace: false });
        weather = checklistStore.getState().device.weather;
      }
    }

    if (!weather) {
      setStatusBanner('Live weather unavailable — refresh GPS or enter seasonal conditions manually.');
      return;
    }

    const derived = deriveSeasonalBriefFlags(weather);
    handleUpdateRiskRow('seasonal', (row) => {
      const mergedHazards = Array.from(new Set([...row.selectedSubHazards, ...derived.flags]));
      const existingNote = row.mitigationNotes.trim();
      const noteAlreadyPresent =
        derived.summaryNote && existingNote.includes(derived.summaryNote);
      const nextNotes =
        derived.summaryNote && !noteAlreadyPresent
          ? existingNote
            ? `${existingNote}\n${derived.summaryNote}`
            : derived.summaryNote
          : row.mitigationNotes;

      const nextBefore: RiskLevel =
        row.before === 'LOW' && derived.suggestedRiskLevel === 'MED' ? 'MED' : row.before;

      return {
        ...row,
        selectedSubHazards: mergedHazards,
        before: nextBefore,
        mitigationNotes: nextNotes,
      };
    });

    setStatusBanner(
      derived.flags.length > 0
        ? `Live weather flagged: ${derived.flags.join(', ')}`
        : `Live weather logged (${derived.summaryNote || 'No severe seasonal flags'}).`
    );
  };

  const handleToggleRedStopCallLogged = () => {
    updateBrief((prev) => {
      const nextLogged = !prev.redStopSupervisorCallLogged;
      return {
        ...prev,
        redStopSupervisorCallLogged: nextLogged,
        redStopCallTimestamp: nextLogged ? formatLocalTimestamp() : null,
      };
    });
  };

  const handleFinalizeBrief = () => {
    if (!finalizeAllowed) {
      setStatusBanner('RED STOP ACTIVE: Must call supervisor and log call before finalizing.');
      return;
    }
    const stampedAt = formatLocalTimestamp();
    if (brief.jobNumber?.trim()) {
      rememberRecentValue('recentJobNumbers', brief.jobNumber.trim());
    }
    updateBrief((prev) => ({
      ...prev,
      finalized: true,
      finalizedAt: stampedAt,
    }));
    saveCurrentBrief();
    setStatusBanner(`Job Briefing finalized and saved (${stampedAt}).`);
  };

  const handleSaveBrief = () => {
    if (brief.jobNumber?.trim()) {
      rememberRecentValue('recentJobNumbers', brief.jobNumber.trim());
    }
    saveCurrentBrief();
  };

  const handleExportPdf = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      if (brief.jobNumber?.trim()) {
        rememberRecentValue('recentJobNumbers', brief.jobNumber.trim());
      }
      const res = await generateJobBriefPdf(brief, profile.template, profile);
      setStatusBanner(`Exported ${res.filename} (${res.pageCount} pages).`);
    } catch (err) {
      setStatusBanner(
        err instanceof Error ? `PDF export failed: ${err.message}` : 'PDF export failed.'
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Helper to render one Risk Matrix row
  const renderRiskRow = (row: RiskRowState, indexNumber: number) => {
    const isSeasonal = row.id === 'seasonal';
    const isAfterHigh = row.after === 'HIGH';

    return (
      <div
        key={row.id}
        data-risk-row={row.id}
        className={`rounded-xl border p-3.5 transition-colors ${
          isAfterHigh
            ? 'border-red-600 bg-red-50/70 ring-2 ring-red-300'
            : 'border-slate-300 bg-white'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0f1f38] text-xs font-extrabold text-white">
              {indexNumber}
            </span>
            <h3 className="text-base font-extrabold text-slate-900">{row.title}</h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSeasonal && (
              <button
                type="button"
                onClick={handleFlagFromLiveWeather}
                disabled={isLoadingWeather || isLocating}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-sky-700 bg-sky-700 px-3 text-xs font-bold text-white hover:bg-sky-800 disabled:opacity-60"
              >
                <CloudSun className="h-4 w-4 shrink-0" />
                <span>{isLoadingWeather ? 'Loading Weather...' : 'Flag From Live Weather'}</span>
              </button>
            )}
            <span
              className={`rounded-md px-2.5 py-1 text-xs font-extrabold uppercase ${
                row.after === 'HIGH'
                  ? 'bg-red-700 text-white'
                  : row.after === 'MED'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-emerald-700 text-white'
              }`}
            >
              After: {row.after}
            </span>
          </div>
        </div>

        {isSeasonal && device.weather && (
          <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-950">
            Live Weather:{' '}
            {device.weather.tempF !== null ? `${device.weather.tempF}°F` : '--'}{' '}
            {device.weather.skyCondition} · Wind{' '}
            {device.weather.windSpeedMph !== null ? `${device.weather.windSpeedMph} mph` : '--'}
            {device.weather.windGustMph !== null &&
            device.weather.windSpeedMph !== null &&
            device.weather.windGustMph > device.weather.windSpeedMph
              ? ` (G${device.weather.windGustMph})`
              : ''}
            {device.weather.precipProbPct !== null
              ? ` · Precip ${device.weather.precipProbPct}%`
              : ''}
          </div>
        )}

        <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
          {/* Before Mitigation */}
          <div className="lg:col-span-3">
            <span className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600">
              Risk Before Mitigation
            </span>
            <RiskLevelSelector
              ariaLabel={`${row.title} Before Mitigation`}
              value={row.before}
              onChange={(level) =>
                handleUpdateRiskRow(row.id, (r) => ({ ...r, before: level }))
              }
            />
          </div>

          {/* Sub-hazards & Mitigation Notes */}
          <div className="space-y-2.5 lg:col-span-6">
            <div>
              <span className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600">
                Hazards Identified
              </span>
              <div className="flex flex-wrap gap-1.5">
                {row.subHazards.map((hazard) => {
                  const selected = row.selectedSubHazards.includes(hazard);
                  return (
                    <button
                      key={hazard}
                      type="button"
                      onClick={() =>
                        handleUpdateRiskRow(row.id, (r) => ({
                          ...r,
                          selectedSubHazards: selected
                            ? r.selectedSubHazards.filter((h) => h !== hazard)
                            : [...r.selectedSubHazards, hazard],
                        }))
                      }
                      aria-pressed={selected}
                      className={`min-h-[44px] rounded-lg border px-2.5 py-1.5 text-left text-xs font-bold transition-colors ${
                        selected
                          ? 'border-[#0f1f38] bg-[#0f1f38] text-white'
                          : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {hazard}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs font-extrabold uppercase tracking-wide text-slate-600">
                Mitigation Strategy / Controls
              </span>
              <textarea
                rows={2}
                value={row.mitigationNotes}
                onChange={(e) =>
                  handleUpdateRiskRow(row.id, (r) => ({
                    ...r,
                    mitigationNotes: e.target.value,
                  }))
                }
                placeholder={`Document controls for ${row.title}...`}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400"
              />
            </label>
          </div>

          {/* After Mitigation */}
          <div className="lg:col-span-3">
            <span className="mb-1.5 block text-xs font-extrabold uppercase tracking-wide text-slate-600">
              Risk After Mitigation
            </span>
            <RiskLevelSelector
              ariaLabel={`${row.title} After Mitigation`}
              value={row.after}
              onChange={(level) =>
                handleUpdateRiskRow(row.id, (r) => ({ ...r, after: level }))
              }
            />
            {isAfterHigh && (
              <p className="mt-1.5 text-xs font-extrabold text-red-800">
                RED STOP — Call supervisor before proceeding!
              </p>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 pb-8">
      {/* 1. Top Red Emergency Banner */}
      <div className="rounded-xl border-2 border-red-800 bg-red-700 px-3.5 py-2.5 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <a
            href={sanitizeTelHref(emergencyPhone)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-red-900/50 px-3 py-1.5 text-sm font-extrabold tracking-wide text-white hover:bg-red-900/75"
          >
            <Phone className="h-4 w-4 shrink-0" />
            <span>For emergency dial {emergencyPhone}</span>
          </a>

          {dispatchPhone && (
            <a
              href={sanitizeTelHref(dispatchPhone)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-red-300/60 bg-white/15 px-3 py-1.5 text-sm font-bold text-white hover:bg-white/25"
            >
              <Phone className="h-4 w-4 shrink-0" />
              <span>Dispatch / OCC: {dispatchPhone}</span>
            </a>
          )}
        </div>
      </div>

      {/* Finalized indicator if already finalized */}
      {brief.finalized && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-700 bg-emerald-50 px-3.5 py-2.5 text-emerald-950">
          <div className="flex items-center gap-2 text-sm font-bold">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
            <span>
              Briefing Finalized{brief.finalizedAt ? ` · ${brief.finalizedAt}` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => updateBrief((prev) => ({ ...prev, finalized: false, finalizedAt: null }))}
            className="min-h-[44px] rounded-lg border border-emerald-700 bg-white px-3 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
          >
            Reopen Draft
          </button>
        </div>
      )}

      {/* 2. Job Presets Bar (STRICTLY 4 Real Presets + Blank/Clear) */}
      <section className="fcp-card p-3.5" aria-label="Job Presets">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
            Quick Job Presets
          </h2>
          {brief.siteContext === 'activeSubstation' && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-500 bg-amber-100 px-2 py-0.5 text-xs font-extrabold text-amber-950">
              <Zap className="h-3.5 w-3.5" />
              Active Substation Layer Active
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {PRESET_BUTTON_KEYS.map((key) => {
            const active = brief.activePreset === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleSelectPreset(key)}
                aria-pressed={active}
                className={`min-h-[44px] rounded-lg border px-3 py-2 text-center text-sm font-bold transition-colors ${
                  active
                    ? 'border-[#0f1f38] bg-[#0f1f38] text-white shadow-sm'
                    : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                }`}
              >
                {JOB_PRESETS[key].label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => handleSelectPreset('custom')}
            aria-pressed={brief.activePreset === 'custom'}
            className={`col-span-2 min-h-[44px] rounded-lg border px-3 py-2 text-center text-sm font-bold transition-colors sm:col-span-1 ${
              brief.activePreset === 'custom'
                ? 'border-slate-800 bg-slate-800 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            Blank / Clear
          </button>
        </div>
      </section>

      {/* 3. Page 1 Header Grid */}
      <section className="fcp-card p-4">
        <h2 className="mb-3 border-b border-slate-200 pb-2 text-base font-extrabold uppercase tracking-wide text-[#0f1f38]">
          {profile.template.briefFormTitle || 'Field Job Briefing Tool'} — Job Information
        </h2>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {/* Top 4 compact identifiers: Job # (File Name), Work Order #, Task #, Date */}
          <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2 lg:col-span-3 lg:grid-cols-4">
            {/* Job # (File Name) */}
            <label className="block">
              <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
                Job # (File Name)
              </span>
              <input
                type="text"
                list="fcp-recent-job-numbers"
                value={brief.jobNumber ?? ''}
                onChange={(e) => updateBrief((p) => ({ ...p, jobNumber: e.target.value }))}
                placeholder="e.g. 2600357.430"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
              />
              <datalist id="fcp-recent-job-numbers">
                {(profile.recentJobNumbers ?? []).map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </label>

            {/* Work Order # */}
            <label className="block">
              <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
                Work Order #
              </span>
              <input
                type="text"
                list="fcp-recent-work-orders"
                value={brief.workOrderNo}
                onChange={(e) => updateBrief((p) => ({ ...p, workOrderNo: e.target.value }))}
                placeholder="WO #"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
              />
              <datalist id="fcp-recent-work-orders">
                {profile.recentWorkOrders.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </label>

            {/* Task # */}
            <label className="block">
              <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
                Task #
              </span>
              <input
                type="text"
                list="fcp-recent-tasks"
                value={brief.taskNo}
                onChange={(e) => updateBrief((p) => ({ ...p, taskNo: e.target.value }))}
                placeholder="Task / Project #"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
              />
              <datalist id="fcp-recent-tasks">
                {profile.recentTasks.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </label>

            {/* Date */}
            <label className="block">
              <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
                Date
              </span>
              <input
                type="date"
                value={brief.date}
                onChange={(e) => updateBrief((p) => ({ ...p, date: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
              />
            </label>
          </div>

          {/* Job Location + GPS Refresh */}
          <div className="sm:col-span-2 lg:col-span-3">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
              Job Location
            </span>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                list="fcp-recent-locations"
                value={brief.jobLocation}
                onChange={(e) => updateBrief((p) => ({ ...p, jobLocation: e.target.value }))}
                placeholder="Address, intersection, station, or coordinates"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
              />
              <datalist id="fcp-recent-locations">
                {profile.recentLocations.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
              <button
                type="button"
                onClick={() =>
                  void refreshDeviceLocation({ fetchWeather: true, fetchAirspace: false })
                }
                disabled={isLocating}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#0f1f38] bg-[#0f1f38] px-4 text-sm font-bold text-white hover:bg-[#162c4e] disabled:opacity-60"
              >
                <MapPin className="h-4 w-4 shrink-0" />
                <span>{isLocating ? 'Locating...' : 'Refresh GPS'}</span>
              </button>
            </div>
          </div>

          {/* Supervisor Select + Phone + Call Link + Inline +Add */}
          <div className="sm:col-span-2 lg:col-span-2">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
                Supervisor &amp; Phone
              </span>
              <button
                type="button"
                onClick={() => setShowAddSupervisor((v) => !v)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-bold text-[#0f1f38] hover:bg-slate-100"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{showAddSupervisor ? 'Close' : '+ Add Supervisor'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                aria-label="Supervisor"
                value={brief.supervisorId}
                onChange={(e) => handleSupervisorSelect(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
              >
                <option value="">-- Select Supervisor --</option>
                {profile.supervisors.map((sup) => (
                  <option key={sup.id} value={sup.id}>
                    {sup.name}
                    {sup.phone ? ` (${sup.phone})` : ''}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1.5">
                <input
                  type="tel"
                  aria-label="Supervisor Phone"
                  value={brief.supervisorPhone}
                  onChange={(e) =>
                    updateBrief((p) => ({ ...p, supervisorPhone: e.target.value }))
                  }
                  placeholder="Supervisor Phone"
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
                />
                {brief.supervisorPhone.trim() && (
                  <a
                    href={sanitizeTelHref(brief.supervisorPhone)}
                    aria-label="Call Supervisor"
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg bg-emerald-700 px-3 text-sm font-bold text-white hover:bg-emerald-800"
                  >
                    <Phone className="h-4 w-4" />
                  </a>
                )}
              </div>
            </div>

            {!brief.supervisorId && (
              <input
                type="text"
                aria-label="Supervisor Name"
                value={brief.supervisorName}
                onChange={(e) =>
                  updateBrief((p) => ({ ...p, supervisorName: e.target.value }))
                }
                placeholder="Or type supervisor name directly"
                className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
              />
            )}

            {showAddSupervisor && (
              <form
                onSubmit={handleQuickAddSupervisor}
                className="mt-2 rounded-xl border border-blue-300 bg-blue-50/70 p-3"
              >
                <p className="mb-2 text-xs font-extrabold uppercase text-blue-950">
                  Quick-Add Supervisor to Roster
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    value={newSupName}
                    onChange={(e) => setNewSupName(e.target.value)}
                    placeholder="Full Name"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <input
                    type="tel"
                    value={newSupPhone}
                    onChange={(e) => setNewSupPhone(e.target.value)}
                    placeholder="Phone Number"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    maxLength={6}
                    value={newSupInitials}
                    onChange={(e) => setNewSupInitials(e.target.value.toUpperCase())}
                    placeholder="Initials"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm uppercase"
                  />
                </div>
                <div className="mt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddSupervisor(false)}
                    className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="min-h-[44px] rounded-lg bg-[#0f1f38] px-4 text-sm font-bold text-white"
                  >
                    Save Supervisor
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Person Giving Job Brief */}
          <div>
            <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
              Person Giving Job Brief
            </span>
            {rosterNames.length > 0 && (
              <select
                aria-label="Person Giving Job Brief"
                value={showCustomBrieferInput ? '__custom__' : brief.personGivingBrief}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__custom__') {
                    setBrieferCustomMode(true);
                  } else {
                    setBrieferCustomMode(false);
                    updateBrief((p) => ({ ...p, personGivingBrief: val }));
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900"
              >
                <option value="">-- Select Briefer --</option>
                {rosterNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
                <option value="__custom__">Other / Custom Name...</option>
              </select>
            )}
            {showCustomBrieferInput && (
              <input
                type="text"
                aria-label="Custom Person Giving Job Brief"
                value={brief.personGivingBrief}
                onChange={(e) =>
                  updateBrief((p) => ({ ...p, personGivingBrief: e.target.value }))
                }
                placeholder="Enter briefer name"
                className={`${rosterNames.length > 0 ? 'mt-2' : ''} w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900`}
              />
            )}
          </div>

          {/* Job Description / Overview + Site / Substation Modifier RIGHT BESIDE IT */}
          <div className="sm:col-span-2 lg:col-span-2">
            <label className="block">
              <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
                Job Description / Overview
              </span>
              <textarea
                rows={2}
                value={brief.jobDescription}
                onChange={(e) =>
                  updateBrief((p) => ({ ...p, jobDescription: e.target.value }))
                }
                placeholder="Describe scope of work..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </label>
          </div>

          <div>
            <label className="block">
              <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
                Site / Substation
              </span>
              <select
                aria-label="Site / Substation"
                value={brief.siteContext}
                onChange={(e) => handleSiteContextChange(e.target.value as SiteContextOption)}
                className={`w-full rounded-lg border px-3 py-2 font-bold ${
                  brief.siteContext === 'activeSubstation'
                    ? 'border-amber-600 bg-amber-50 text-amber-950'
                    : 'border-slate-300 bg-white text-slate-900'
                }`}
              >
                <option value="standard">Standard / Open Site</option>
                <option value="activeSubstation">Active Substation</option>
                <option value="other">Other...</option>
              </select>
            </label>

            {brief.siteContext === 'activeSubstation' && (
              <p className="mt-1.5 rounded-lg border border-amber-400 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-950">
                FR Clothing, Work Gloves, Full MAD Table &amp; Substation Energy/STAR notes applied.
              </p>
            )}

            {brief.siteContext === 'other' && (
              <input
                type="text"
                aria-label="Other Site Context"
                value={brief.siteContextOther}
                onChange={(e) =>
                  updateBrief((p) => ({ ...p, siteContextOther: e.target.value }))
                }
                placeholder="Specify site / facility type"
                className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            )}

            <label className="mt-2 flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 hover:bg-slate-100">
              <input
                type="checkbox"
                aria-label="Include All MAD Distances on Job Brief (Page 1 Table)"
                checked={brief.includeAllMadDistances === true}
                onChange={(e) => {
                  const checked = e.target.checked;
                  updateBrief((p) => ({
                    ...p,
                    includeAllMadDistances: checked,
                    substationAutoSetIncludeAllMad: false,
                    allMadReviewed: checked ? p.allMadReviewed ?? 'PENDING' : p.allMadReviewed,
                  }));
                }}
                className="h-5 w-5 shrink-0 rounded border-slate-400 accent-[#0f1f38]"
              />
              <span className="text-xs font-bold leading-snug text-slate-900">
                Include All MAD Distances on Job Brief (Page 1 Table)
              </span>
            </label>
          </div>

          {showMadPreviewCard && (
            <div
              data-testid="substation-mad-preview-card"
              className="sm:col-span-2 lg:col-span-3 rounded-xl border-2 border-[#0f1f38] bg-slate-50 overflow-hidden shadow-sm"
            >
              {/* Card Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0f1f38] px-3.5 py-2.5 text-white">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Zap className="h-4 w-4 shrink-0 text-amber-300" />
                    <h3 className="text-sm font-extrabold uppercase tracking-wide break-words">
                      {profile.template.madTableTitle?.trim() || 'Substation MAD Distances'}
                    </h3>
                    {profile.template.madTableEffectiveDate?.trim() && (
                      <span className="rounded bg-amber-400 px-2 py-0.5 text-[11px] font-extrabold text-slate-950">
                        {profile.template.madTableEffectiveDate.trim()}
                      </span>
                    )}
                  </div>
                  {profile.template.madTableSourceNote?.trim() && (
                    <p className="mt-0.5 text-xs text-slate-200 break-words">
                      {profile.template.madTableSourceNote.trim()}
                    </p>
                  )}
                </div>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-white/30 bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/20"
                  >
                    <Settings className="h-3.5 w-3.5 shrink-0" />
                    <span>Edit MAD Table</span>
                  </button>
                )}
              </div>

              <div className="p-3 space-y-3">
                {configuredMadTable.length === 0 ? (
                  <div
                    role="alert"
                    data-testid="mad-table-empty-warning"
                    className="rounded-lg border-2 border-amber-500 bg-amber-50 p-3 space-y-2.5"
                  >
                    <div className="flex items-start gap-2.5 text-amber-950">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                      <p className="text-xs sm:text-sm font-bold leading-snug">
                        MAD table is empty! Open Setup &rarr; MAD Table to load your official
                        substation MAD distances before printing.
                      </p>
                    </div>
                    {onOpenSettings && (
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 text-xs font-extrabold text-white hover:bg-amber-700"
                      >
                        <Settings className="h-4 w-4 shrink-0" />
                        <span>Open Setup &rarr; MAD Table</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {/* Mobile-friendly responsive stacked cards on narrow screens (< sm), crisp table on sm+ */}
                    <div className="grid grid-cols-1 gap-1.5 sm:hidden">
                      {configuredMadTable.map((row, idx) => {
                        const primaryMad =
                          row.unqualifiedText?.trim() || row.madText?.trim() || '--';
                        return (
                          <div
                            key={`${row.voltageLabel}-${idx}`}
                            className={`rounded-lg border border-slate-200 px-3 py-2 text-xs ${
                              idx % 2 === 1 ? 'bg-slate-100/80' : 'bg-white'
                            }`}
                          >
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="font-extrabold text-[#0f1f38] break-words">
                                {row.voltageLabel || '--'}
                              </span>
                              <span className="font-bold text-slate-900 text-right break-words">
                                {primaryMad}
                              </span>
                            </div>
                            {(row.phaseToGroundText?.trim() || row.phaseToPhaseText?.trim()) && (
                              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-700">
                                {row.phaseToGroundText?.trim() && (
                                  <span>
                                    <strong>Qual. P-G:</strong> {row.phaseToGroundText.trim()}
                                  </span>
                                )}
                                {row.phaseToPhaseText?.trim() && (
                                  <span>
                                    <strong>Qual. P-P:</strong> {row.phaseToPhaseText.trim()}
                                  </span>
                                )}
                              </div>
                            )}
                            {row.notes?.trim() && (
                              <div className="mt-0.5 text-[11px] text-slate-600 break-words">
                                {row.notes.trim()}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="hidden sm:block rounded-lg border border-slate-300 bg-white overflow-hidden">
                      <table className="w-full table-fixed border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-200/80 text-left text-[11px] font-extrabold uppercase tracking-wide text-[#0f1f38]">
                            <th className="px-2.5 py-1.5 border-b border-slate-300">Voltage</th>
                            <th className="px-2.5 py-1.5 border-b border-slate-300">
                              {hasMadPgCol || hasMadPpCol ? 'Unqual / Primary' : 'MAD Distance'}
                            </th>
                            {hasMadPgCol && (
                              <th className="px-2.5 py-1.5 border-b border-slate-300">Qual. P-G</th>
                            )}
                            {hasMadPpCol && (
                              <th className="px-2.5 py-1.5 border-b border-slate-300">Qual. P-P</th>
                            )}
                            {hasMadNotesCol && (
                              <th className="px-2.5 py-1.5 border-b border-slate-300">Notes</th>
                            )}
                          </tr>
                        </thead>
                        <tbody>
                          {configuredMadTable.map((row, idx) => {
                            const primaryMad =
                              row.unqualifiedText?.trim() || row.madText?.trim() || '--';
                            return (
                              <tr
                                key={`${row.voltageLabel}-${idx}`}
                                className={idx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}
                              >
                                <td className="px-2.5 py-1.5 border-b border-slate-200 font-bold text-[#0f1f38] break-words">
                                  {row.voltageLabel || '--'}
                                </td>
                                <td className="px-2.5 py-1.5 border-b border-slate-200 font-semibold text-slate-900 break-words">
                                  {primaryMad}
                                </td>
                                {hasMadPgCol && (
                                  <td className="px-2.5 py-1.5 border-b border-slate-200 text-slate-800 break-words">
                                    {row.phaseToGroundText?.trim() || '--'}
                                  </td>
                                )}
                                {hasMadPpCol && (
                                  <td className="px-2.5 py-1.5 border-b border-slate-200 text-slate-800 break-words">
                                    {row.phaseToPhaseText?.trim() || '--'}
                                  </td>
                                )}
                                {hasMadNotesCol && (
                                  <td className="px-2.5 py-1.5 border-b border-slate-200 text-slate-600 break-words">
                                    {row.notes?.trim() || ''}
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Deliberate Crew Review Check (Pending | Yes | N/A — NEVER auto-checked!) */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2">
                  <div className="min-w-0">
                    <span className="block text-xs sm:text-sm font-extrabold text-slate-900">
                      All MAD Distances Reviewed w/ Crew
                    </span>
                    <span className="block text-[11px] font-semibold text-slate-600">
                      Deliberate crew sign-off printed on Page 1 MAD header bar
                    </span>
                  </div>
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    role="group"
                    aria-label="All MAD Distances Reviewed with Crew"
                  >
                    {(
                      [
                        {
                          val: 'PENDING' as YesNa,
                          label: 'Pending',
                          activeClass: 'border-amber-600 bg-amber-100 text-amber-950',
                        },
                        {
                          val: 'YES' as YesNa,
                          label: 'Yes',
                          activeClass: 'border-emerald-700 bg-emerald-700 text-white',
                        },
                        {
                          val: 'NA' as YesNa,
                          label: 'N/A',
                          activeClass: 'border-slate-700 bg-slate-700 text-white',
                        },
                      ] as const
                    ).map(({ val, label, activeClass }) => {
                      const active = (brief.allMadReviewed ?? 'PENDING') === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => updateBrief((p) => ({ ...p, allMadReviewed: val }))}
                          aria-pressed={active}
                          className={`min-h-[44px] min-w-[64px] rounded-lg border px-3 text-xs font-extrabold transition-colors ${
                            active
                              ? activeClass
                              : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 4. Legible Employee Initials Table */}
      <section className="fcp-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
          <h2 className="text-base font-extrabold uppercase tracking-wide text-[#0f1f38]">
            Legible Employee Initials
          </h2>
          <button
            type="button"
            onClick={handleAddCustomCrewRow}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#0f1f38] bg-[#0f1f38] px-3 text-xs font-bold text-white hover:bg-[#162c4e]"
          >
            <UserPlus className="h-4 w-4" />
            <span>Add Crew Row</span>
          </button>
        </div>

        {/* Quick-Add pills from Crew Roster */}
        {profile.crewRoster.length > 0 && (
          <div className="mb-3">
            <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-600">
              Quick-Add from Crew Roster
            </span>
            <div className="flex flex-wrap gap-1.5">
              {profile.crewRoster.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => handleAddCrewFromRoster(member.name, member.initials)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-bold text-slate-800 hover:bg-slate-100"
                >
                  <Plus className="h-3.5 w-3.5 text-[#0f1f38]" />
                  <span>
                    {member.name}
                    {member.initials ? ` (${member.initials})` : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {brief.crewRows.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-sm text-slate-600">
            No crew members added yet. Tap <strong>Add Crew Row</strong> or pick from your Crew
            Roster above.
          </div>
        ) : (
          <div className="space-y-2.5">
            {brief.crewRows.map((row) => (
              <div
                key={row.id}
                className="rounded-xl border border-slate-300 bg-slate-50/60 p-3"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center">
                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      aria-label="Crew Name"
                      value={row.name}
                      onChange={(e) => handleUpdateCrewRow(row.id, { name: e.target.value })}
                      placeholder="Employee Name"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <input
                      type="text"
                      maxLength={8}
                      aria-label="Employee Initials"
                      value={row.initials}
                      onChange={(e) =>
                        handleUpdateCrewRow(row.id, {
                          initials: e.target.value.toUpperCase(),
                        })
                      }
                      placeholder="Initials"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold uppercase text-slate-900"
                    />
                  </div>

                  {/* 1st Brief & 2nd Brief Checkboxes with local timestamps */}
                  <div className="grid grid-cols-2 gap-2 sm:col-span-4">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateCrewRow(row.id, {
                          firstBrief: !row.firstBrief,
                          firstBriefAt: !row.firstBrief ? formatLocalTime12() : null,
                        })
                      }
                      aria-pressed={row.firstBrief}
                      className={`flex min-h-[44px] flex-col items-center justify-center rounded-lg border px-2 py-1 text-xs font-bold transition-colors ${
                        row.firstBrief
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <span>{row.firstBrief ? '✓ 1st Brief' : '1st Brief'}</span>
                      {row.firstBriefAt && (
                        <span className="text-[10px] font-semibold opacity-90">
                          {row.firstBriefAt}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateCrewRow(row.id, {
                          secondBrief: !row.secondBrief,
                          secondBriefAt: !row.secondBrief ? formatLocalTime12() : null,
                        })
                      }
                      aria-pressed={row.secondBrief}
                      className={`flex min-h-[44px] flex-col items-center justify-center rounded-lg border px-2 py-1 text-xs font-bold transition-colors ${
                        row.secondBrief
                          ? 'border-emerald-700 bg-emerald-700 text-white'
                          : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <span>{row.secondBrief ? '✓ 2nd Brief' : '2nd Brief'}</span>
                      {row.secondBriefAt && (
                        <span className="text-[10px] font-semibold opacity-90">
                          {row.secondBriefAt}
                        </span>
                      )}
                    </button>
                  </div>

                  {/* Job Locations + Delete */}
                  <div className="flex items-center gap-1.5 sm:col-span-3">
                    <input
                      type="text"
                      aria-label="Employee Job Locations"
                      value={row.jobLocations}
                      onChange={(e) =>
                        handleUpdateCrewRow(row.id, { jobLocations: e.target.value })
                      }
                      placeholder="Job Locations"
                      className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveCrewRow(row.id)}
                      aria-label="Remove Crew Row"
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:border-red-400 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 5. Special Health, Walk Down, ERP & Non-Electrical LOTO */}
      <section className="fcp-card space-y-4 p-4">
        {/* Special Health Concerns */}
        <div className="border-b border-slate-200 pb-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Special Health Concerns?
              </h3>
              <p className="text-xs text-slate-600">
                Allergies, medications, medical conditions affecting safe work
              </p>
            </div>
            <div className="flex items-center gap-1.5" role="group" aria-label="Special Health Concerns">
              <button
                type="button"
                onClick={() =>
                  updateBrief((p) => ({ ...p, specialHealthConcerns: 'N' }))
                }
                aria-pressed={brief.specialHealthConcerns === 'N'}
                className={`min-h-[44px] min-w-[56px] rounded-lg border px-3 text-sm font-extrabold ${
                  brief.specialHealthConcerns === 'N'
                    ? 'border-emerald-700 bg-emerald-700 text-white'
                    : 'border-slate-300 bg-white text-slate-800'
                }`}
              >
                N
              </button>
              <button
                type="button"
                onClick={() =>
                  updateBrief((p) => ({ ...p, specialHealthConcerns: 'Y' }))
                }
                aria-pressed={brief.specialHealthConcerns === 'Y'}
                className={`min-h-[44px] min-w-[56px] rounded-lg border px-3 text-sm font-extrabold ${
                  brief.specialHealthConcerns === 'Y'
                    ? 'border-amber-600 bg-amber-500 text-slate-950'
                    : 'border-slate-300 bg-white text-slate-800'
                }`}
              >
                Y
              </button>
            </div>
          </div>

          {brief.specialHealthConcerns === 'Y' && (
            <div className="mt-3 space-y-2 rounded-lg border border-amber-300 bg-amber-50/70 p-3">
              <textarea
                rows={2}
                value={brief.specialHealthNotes}
                onChange={(e) =>
                  updateBrief((p) => ({ ...p, specialHealthNotes: e.target.value }))
                }
                placeholder="Notes or accommodations..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={brief.specialHealthKeepPrivate}
                  onChange={(e) =>
                    updateBrief((p) => ({
                      ...p,
                      specialHealthKeepPrivate: e.target.checked,
                    }))
                  }
                  className="h-5 w-5 rounded border-slate-400 accent-[#0f1f38]"
                />
                <span>Keep Private on PDF (prints &ldquo;Private / Discussed&rdquo;)</span>
              </label>
            </div>
          )}
        </div>

        {/* Walk Down Complete */}
        <div className="border-b border-slate-200 pb-2.5">
          <YesNaToggle
            label="Walk Down Complete"
            value={brief.walkDownComplete}
            onChange={(v) => updateBrief((p) => ({ ...p, walkDownComplete: v }))}
          />
        </div>

        {/* Discuss Emergency Response Plan */}
        <div className="border-b border-slate-200 pb-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900">
              Discuss Emergency Response Plan / Rescue
            </h3>
          </div>

          <div className="mb-2 flex flex-wrap gap-1.5">
            {ERP_QUICK_CHIPS.map((chip) => {
              const active = brief.erpRescueTags.includes(chip);
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleToggleErpChip(chip)}
                  aria-pressed={active}
                  className={`min-h-[44px] rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors ${
                    active
                      ? 'border-red-700 bg-red-700 text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {chip}
                </button>
              );
            })}
          </div>

          <textarea
            rows={2}
            aria-label="Emergency Response Plan Notes"
            value={brief.erpRescueNotes}
            onChange={(e) =>
              updateBrief((p) => ({ ...p, erpRescueNotes: e.target.value }))
            }
            placeholder="Emergency response and rescue details..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />

          <div className="mt-2">
            <YesNaToggle
              label="ERP Verified with Crew"
              value={brief.erpVerified}
              onChange={(v) => updateBrief((p) => ({ ...p, erpVerified: v }))}
              compact
            />
          </div>
        </div>

        {/* Non-Electrical Hazards Isolated per LOTO */}
        <div>
          <YesNaToggle
            label="Identified & isolated non-electrical hazards per LOTO"
            value={brief.zop.nonElectricalHazardsIsolated}
            onChange={(v) =>
              updateBrief((p) => ({
                ...p,
                zop: { ...p.zop, nonElectricalHazardsIsolated: v },
              }))
            }
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {NON_ELECTRICAL_LOTO_TAGS.map((tag) => {
              const selected = brief.zop.nonElectricalHazardTags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => handleToggleNonElectricalTag(tag)}
                  aria-pressed={selected}
                  className={`min-h-[44px] rounded-lg border px-2.5 py-1 text-xs font-bold ${
                    selected
                      ? 'border-[#0f1f38] bg-[#0f1f38] text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 6. Collapsible Zone Of Protection Information / LOTO */}
      <section className="fcp-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0f1f38] px-4 py-3 text-white">
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold uppercase tracking-wide">
              Zone Of Protection Information / LOTO
            </h2>
            <p className="text-xs font-bold tracking-wider text-amber-300">
              USE PROPER TESTING EQUIPMENT
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleZopMasterNa}
              aria-pressed={brief.zop.masterNa}
              className={`min-h-[44px] rounded-lg border px-3 text-xs font-extrabold uppercase transition-colors ${
                brief.zop.masterNa
                  ? 'border-amber-300 bg-amber-400 text-slate-950'
                  : 'border-white/40 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {brief.zop.masterNa ? '✓ ZOP / LOTO: N/A' : 'Mark ZOP N/A'}
            </button>

            <button
              type="button"
              onClick={() => setZopExpanded((v) => !v)}
              aria-expanded={zopExpanded}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/30 bg-white/10 px-2.5 text-white hover:bg-white/20"
            >
              {zopExpanded ? (
                <ChevronUp className="h-5 w-5" />
              ) : (
                <ChevronDown className="h-5 w-5" />
              )}
            </button>
          </div>
        </div>

        {/* Always show quick MAD readout if set while collapsed */}
        {!zopExpanded && brief.zop.madRequirements.trim() && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-950">
            <span>MAD Requirements: {brief.zop.madRequirements}</span>
            <button
              type="button"
              onClick={() => setZopExpanded(true)}
              className="min-h-[44px] px-2 font-extrabold text-[#0f1f38] underline"
            >
              Edit ZOP / MAD
            </button>
          </div>
        )}

        {zopExpanded && (
          <div className="space-y-4 p-4">
            {brief.zop.masterNa && (
              <div className="rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700">
                ZOP / LOTO is currently marked <strong>N/A</strong>. Toggle &ldquo;ZOP / LOTO:
                N/A&rdquo; above if electrical clearance or LOTO applies.
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1">
                <YesNaToggle
                  label="Clearance / Admin Order Reviewed"
                  value={brief.zop.clearanceReviewed}
                  onChange={(v) =>
                    updateBrief((p) => ({
                      ...p,
                      zop: { ...p.zop, clearanceReviewed: v },
                    }))
                  }
                  compact
                />
              </div>

              <label className="block">
                <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
                  MAD Requirements
                </span>
                <select
                  aria-label="MAD Requirements"
                  value={brief.zop.madRequirements}
                  onChange={(e) =>
                    updateBrief((p) => ({
                      ...p,
                      zop: { ...p.zop, madRequirements: e.target.value },
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="">-- Select MAD --</option>
                  {madTable.map((row) => (
                    <option key={`${row.voltageLabel}-${row.madText}`} value={row.madText}>
                      {row.voltageLabel}: {row.madText}
                    </option>
                  ))}
                  {brief.zop.madRequirements &&
                    !madTable.some((r) => r.madText === brief.zop.madRequirements) && (
                      <option value={brief.zop.madRequirements}>
                        {brief.zop.madRequirements}
                      </option>
                    )}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
                  Clearance / Admin Order #
                </span>
                <input
                  type="text"
                  list="fcp-recent-clearances"
                  value={brief.zop.clearanceOrderNo}
                  onChange={(e) =>
                    updateBrief((p) => ({
                      ...p,
                      zop: { ...p.zop, clearanceOrderNo: e.target.value },
                    }))
                  }
                  placeholder="Clearance #"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
                <datalist id="fcp-recent-clearances">
                  {profile.recentClearances.map((v) => (
                    <option key={v} value={v} />
                  ))}
                </datalist>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
                  Line / Feeder / Circuit #
                </span>
                <input
                  type="text"
                  list="fcp-recent-circuits"
                  value={brief.zop.lineFeederCircuitNo}
                  onChange={(e) =>
                    updateBrief((p) => ({
                      ...p,
                      zop: { ...p.zop, lineFeederCircuitNo: e.target.value },
                    }))
                  }
                  placeholder="Line / Feeder / Circuit #"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
                <datalist id="fcp-recent-circuits">
                  {profile.recentCircuits.map((v) => (
                    <option key={v} value={v} />
                  ))}
                </datalist>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
                  Voltage(s)
                </span>
                <select
                  aria-label="Voltages"
                  value={brief.zop.voltages}
                  onChange={(e) => handleVoltageSelect(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="">-- Select Voltage Range --</option>
                  {madTable.map((row) => (
                    <option key={row.voltageLabel} value={row.voltageLabel}>
                      {row.voltageLabel}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
                  Equipment #
                </span>
                <input
                  type="text"
                  list="fcp-recent-equipment"
                  value={brief.zop.equipmentNo}
                  onChange={(e) =>
                    updateBrief((p) => ({
                      ...p,
                      zop: { ...p.zop, equipmentNo: e.target.value },
                    }))
                  }
                  placeholder="Equipment #"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
                <datalist id="fcp-recent-equipment">
                  {profile.recentEquipment.map((v) => (
                    <option key={v} value={v} />
                  ))}
                </datalist>
              </label>
            </div>

            {/* ZOP Yes/NA Checklist Grid */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3">
                <YesNaToggle
                  label="Equipment Lock Out Tag(s) Needed"
                  value={brief.zop.lockoutTagsNeeded}
                  onChange={(v) =>
                    updateBrief((p) => ({
                      ...p,
                      zop: { ...p.zop, lockoutTagsNeeded: v },
                    }))
                  }
                  compact
                />
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3">
                <YesNaToggle
                  label="Lock Out Tag(s) Placed"
                  value={brief.zop.lockoutTagsPlaced}
                  onChange={(v) =>
                    updateBrief((p) => ({
                      ...p,
                      zop: { ...p.zop, lockoutTagsPlaced: v },
                    }))
                  }
                  compact
                />
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3">
                <YesNaToggle
                  label="ZOP Established w/ Grounds & Barriers"
                  value={brief.zop.zopEstablished}
                  onChange={(v) =>
                    updateBrief((p) => ({
                      ...p,
                      zop: { ...p.zop, zopEstablished: v },
                    }))
                  }
                  compact
                />
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3">
                <YesNaToggle
                  label="ZOP Accepted from Designated Authority"
                  value={brief.zop.zopAccepted}
                  onChange={(v) =>
                    updateBrief((p) => ({
                      ...p,
                      zop: { ...p.zop, zopAccepted: v },
                    }))
                  }
                  compact
                />
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3">
                <YesNaToggle
                  label="Tested De-energized & Communicated"
                  value={brief.zop.testedDeenergized}
                  onChange={(v) =>
                    updateBrief((p) => ({
                      ...p,
                      zop: { ...p.zop, testedDeenergized: v },
                    }))
                  }
                  compact
                />
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3">
                <YesNaToggle
                  label="Equipment / Line Grounded"
                  value={brief.zop.equipmentGrounded}
                  onChange={(v) =>
                    updateBrief((p) => ({
                      ...p,
                      zop: { ...p.zop, equipmentGrounded: v },
                    }))
                  }
                  compact
                />
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3">
                <YesNaToggle
                  label="Undispatched Grounds"
                  value={brief.zop.undispatchedGrounds}
                  onChange={(v) =>
                    updateBrief((p) => ({
                      ...p,
                      zop: { ...p.zop, undispatchedGrounds: v },
                    }))
                  }
                  compact
                />
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
                <label className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800"># of Grnds</span>
                  <select
                    aria-label="Number of Grounds"
                    value={brief.zop.numGrounds}
                    onChange={(e) =>
                      updateBrief((p) => ({
                        ...p,
                        zop: { ...p.zop, numGrounds: e.target.value },
                      }))
                    }
                    className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-bold text-slate-900"
                  >
                    {NUM_GROUNDS_OPTIONS.map((opt) => (
                      <option key={opt || 'blank'} value={opt}>
                        {opt || '--'}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {/* Workers Alteration Log */}
            <div className="rounded-xl border border-slate-300 bg-slate-50/70 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#0f1f38]">
                  Workers Alteration Log (Joined / Left ZOP)
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    updateBrief((p) => ({
                      ...p,
                      zop: {
                        ...p.zop,
                        workersAlterationNa: !p.zop.workersAlterationNa,
                      },
                    }))
                  }
                  aria-pressed={brief.zop.workersAlterationNa}
                  className={`min-h-[44px] rounded-lg border px-3 text-xs font-extrabold ${
                    brief.zop.workersAlterationNa
                      ? 'border-slate-700 bg-slate-700 text-white'
                      : 'border-slate-300 bg-white text-slate-800'
                  }`}
                >
                  {brief.zop.workersAlterationNa ? '✓ N/A' : 'Mark N/A'}
                </button>
              </div>

              {!brief.zop.workersAlterationNa && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <input
                      type="text"
                      value={altName}
                      onChange={(e) => setAltName(e.target.value)}
                      placeholder="Worker Name"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm sm:col-span-3"
                    />
                    <input
                      type="text"
                      maxLength={8}
                      value={altInitials}
                      onChange={(e) => setAltInitials(e.target.value.toUpperCase())}
                      placeholder="Init"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm uppercase sm:col-span-2"
                    />
                    <div className="grid grid-cols-2 gap-1 sm:col-span-3">
                      <button
                        type="button"
                        onClick={() => setAltAction('JOINED')}
                        className={`min-h-[44px] rounded-lg border text-xs font-bold ${
                          altAction === 'JOINED'
                            ? 'border-emerald-700 bg-emerald-700 text-white'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        Joined
                      </button>
                      <button
                        type="button"
                        onClick={() => setAltAction('LEFT')}
                        className={`min-h-[44px] rounded-lg border text-xs font-bold ${
                          altAction === 'LEFT'
                            ? 'border-amber-600 bg-amber-500 text-slate-950'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        Left
                      </button>
                    </div>
                    <input
                      type="text"
                      value={altNote}
                      onChange={(e) => setAltNote(e.target.value)}
                      placeholder="Note"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm sm:col-span-2"
                    />
                    <button
                      type="button"
                      onClick={handleAddWorkerAlteration}
                      className="min-h-[44px] rounded-lg bg-[#0f1f38] px-3 text-xs font-bold text-white sm:col-span-2"
                    >
                      + Log
                    </button>
                  </div>

                  {brief.zop.workersAlterationRows.length > 0 && (
                    <ul className="space-y-1.5">
                      {brief.zop.workersAlterationRows.map((entry) => (
                        <li
                          key={entry.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded px-2 py-0.5 font-extrabold ${
                                entry.action === 'JOINED'
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {entry.action}
                            </span>
                            <span className="font-bold text-slate-900">
                              {entry.name || entry.initials}
                              {entry.name && entry.initials ? ` (${entry.initials})` : ''}
                            </span>
                            <span className="text-slate-600">{entry.timeLocal}</span>
                            {entry.note && <span className="text-slate-700">· {entry.note}</span>}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveWorkerAlteration(entry.id)}
                            aria-label="Remove Alteration Entry"
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <textarea
                    rows={2}
                    value={brief.zop.workersAlterationNotes}
                    onChange={(e) =>
                      updateBrief((p) => ({
                        ...p,
                        zop: { ...p.zop, workersAlterationNotes: e.target.value },
                      }))
                    }
                    placeholder="Additional worker alteration notes..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 7. Mid-Shift Briefing, STAR Points, Condition / Scope Change */}
      <section className="fcp-card space-y-4 p-4">
        {/* Mid-Shift */}
        <div className="border-b border-slate-200 pb-3.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#0f1f38]">
              Mid-Shift Job Briefing
            </h3>
            <button
              type="button"
              onClick={() => updateBrief((p) => ({ ...p, midShiftNa: !p.midShiftNa }))}
              aria-pressed={brief.midShiftNa}
              className={`min-h-[44px] rounded-lg border px-3 text-xs font-extrabold ${
                brief.midShiftNa
                  ? 'border-slate-700 bg-slate-700 text-white'
                  : 'border-slate-300 bg-white text-slate-800'
              }`}
            >
              {brief.midShiftNa ? '✓ N/A' : 'Mark N/A'}
            </button>
          </div>
          {!brief.midShiftNa && (
            <textarea
              rows={2}
              value={brief.midShiftDetails}
              onChange={(e) =>
                updateBrief((p) => ({ ...p, midShiftDetails: e.target.value }))
              }
              placeholder="Document mid-shift briefing updates..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          )}
        </div>

        {/* STAR Points */}
        <div className="border-b border-slate-200 pb-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#0f1f38]">
              STAR Points (Stop · Think · Act · Review)
            </h3>
            <button
              type="button"
              onClick={() => updateBrief((p) => ({ ...p, starNa: !p.starNa }))}
              aria-pressed={brief.starNa}
              className={`min-h-[44px] rounded-lg border px-3 text-xs font-extrabold ${
                brief.starNa
                  ? 'border-slate-700 bg-slate-700 text-white'
                  : 'border-slate-300 bg-white text-slate-800'
              }`}
            >
              {brief.starNa ? '✓ N/A' : 'Mark N/A'}
            </button>
          </div>
          {!brief.starNa && (
            <div className="space-y-2.5">
              <label className="block sm:max-w-xs">
                <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
                  Glove Change
                </span>
                <select
                  aria-label="STAR Glove Change"
                  value={brief.starGloveChange}
                  onChange={(e) =>
                    updateBrief((p) => ({ ...p, starGloveChange: e.target.value }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {STAR_GLOVE_CHANGE_OPTIONS.map((opt) => (
                    <option key={opt || 'none'} value={opt}>
                      {opt || '-- Select Glove Change --'}
                    </option>
                  ))}
                </select>
              </label>
              <textarea
                rows={2}
                aria-label="STAR Details"
                value={brief.starDetails}
                onChange={(e) =>
                  updateBrief((p) => ({ ...p, starDetails: e.target.value }))
                }
                placeholder="Key STAR focus points..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>
          )}
        </div>

        {/* Condition / Scope Change */}
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#0f1f38]">
              Condition / Scope Change
            </h3>
            <button
              type="button"
              onClick={() =>
                updateBrief((p) => ({ ...p, conditionChangeNa: !p.conditionChangeNa }))
              }
              aria-pressed={brief.conditionChangeNa}
              className={`min-h-[44px] rounded-lg border px-3 text-xs font-extrabold ${
                brief.conditionChangeNa
                  ? 'border-slate-700 bg-slate-700 text-white'
                  : 'border-slate-300 bg-white text-slate-800'
              }`}
            >
              {brief.conditionChangeNa ? '✓ N/A' : 'Mark N/A'}
            </button>
          </div>
          {!brief.conditionChangeNa && (
            <textarea
              rows={2}
              value={brief.conditionChangeDetails}
              onChange={(e) =>
                updateBrief((p) => ({ ...p, conditionChangeDetails: e.target.value }))
              }
              placeholder="Document condition or scope changes & updated controls..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          )}
        </div>
      </section>

      {/* 8. Person In Charge Only & Supervisor Only Quality Review */}
      <section className="fcp-card p-4">
        <h2 className="mb-3 border-b border-slate-200 pb-2 text-base font-extrabold uppercase tracking-wide text-[#0f1f38]">
          Quality Review
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <QualityReviewCard
            title="Person In Charge Only"
            block={brief.picReview}
            onChange={(patch) =>
              updateBrief((p) => ({ ...p, picReview: { ...p.picReview, ...patch } }))
            }
          />
          <QualityReviewCard
            title="Supervisor Only"
            block={brief.supervisorReview}
            onChange={(patch) =>
              updateBrief((p) => ({
                ...p,
                supervisorReview: { ...p.supervisorReview, ...patch },
              }))
            }
          />
        </div>
      </section>

      {/* ---- PAGE 2 SECTIONS ---- */}

      {/* 9. PPE (EXACT 12 Checkboxes + Glove Class + Other) */}
      <section className="fcp-card p-4">
        <div className="mb-3 flex items-center gap-2 border-b border-slate-200 pb-2">
          <HardHat className="h-5 w-5 text-[#0f1f38]" />
          <h2 className="text-base font-extrabold uppercase tracking-wide text-[#0f1f38]">
            Personal Protective Equipment (PPE)
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {PPE_ITEMS.map(({ key, label }) => {
            const checked = brief.ppe[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleTogglePpe(key)}
                aria-pressed={checked}
                className={`flex min-h-[44px] items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm font-semibold transition-colors ${
                  checked
                    ? 'border-[#0f1f38] bg-[#0f1f38] text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                    checked
                      ? 'border-white bg-white text-[#0f1f38]'
                      : 'border-slate-400 bg-white text-transparent'
                  }`}
                >
                  <Check className="h-3.5 w-3.5 stroke-[3]" />
                </span>
                <span className="leading-snug">{label}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
              Rubber Glove Class
            </span>
            <select
              aria-label="Rubber Glove Class"
              value={brief.rubberGloveClass}
              onChange={(e) =>
                updateBrief((p) => ({ ...p, rubberGloveClass: e.target.value }))
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {GLOVE_CLASS_OPTIONS.map((opt) => (
                <option key={opt || 'none'} value={opt}>
                  {opt || '-- Select Class --'}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
              Other PPE
            </span>
            <input
              type="text"
              value={brief.ppeOther}
              onChange={(e) => updateBrief((p) => ({ ...p, ppeOther: e.target.value }))}
              placeholder="Other required PPE..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </label>
        </div>
      </section>

      {/* 10. Mitigation Tools (EXACT 15 Checkboxes + N/A + /LIGHTS toggle + Other) */}
      <section className="fcp-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
          <div className="flex items-center gap-2">
            <Wrench className="h-5 w-5 text-[#0f1f38]" />
            <h2 className="text-base font-extrabold uppercase tracking-wide text-[#0f1f38]">
              Mitigation Tools
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClearMitigationToolsNa}
            aria-pressed={!anyMitigationToolChecked}
            className={`min-h-[44px] rounded-lg border px-3 text-xs font-extrabold ${
              !anyMitigationToolChecked
                ? 'border-slate-700 bg-slate-700 text-white'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            {!anyMitigationToolChecked ? '✓ N/A (None)' : 'Set N/A'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {MITIGATION_TOOL_ITEMS.map(({ key, label }) => {
            const checked = brief.mitigationTools[key];
            const isCones = key === 'conesSignsBarricades';
            return (
              <div key={key} className="flex items-stretch gap-1.5">
                <button
                  type="button"
                  onClick={() => handleToggleMitigationTool(key)}
                  aria-pressed={checked}
                  className={`flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm font-semibold transition-colors ${
                    checked
                      ? 'border-[#0f1f38] bg-[#0f1f38] text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                      checked
                        ? 'border-white bg-white text-[#0f1f38]'
                        : 'border-slate-400 bg-white text-transparent'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5 stroke-[3]" />
                  </span>
                  <span className="leading-snug">
                    {isCones && brief.conesLightsSuffix ? `${label} / LIGHTS` : label}
                  </span>
                </button>

                {isCones && (
                  <button
                    type="button"
                    onClick={() =>
                      updateBrief((p) => ({
                        ...p,
                        conesLightsSuffix: !p.conesLightsSuffix,
                        mitigationTools: {
                          ...p.mitigationTools,
                          conesSignsBarricades: true,
                        },
                      }))
                    }
                    aria-pressed={brief.conesLightsSuffix}
                    title="Toggle /LIGHTS suffix"
                    className={`min-h-[44px] shrink-0 rounded-lg border px-2.5 text-xs font-extrabold transition-colors ${
                      brief.conesLightsSuffix
                        ? 'border-amber-600 bg-amber-400 text-slate-950'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    /LIGHTS
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <label className="mt-3 block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
            Other Mitigation Tools
          </span>
          <input
            type="text"
            value={brief.mitigationToolsOther}
            onChange={(e) =>
              updateBrief((p) => ({ ...p, mitigationToolsOther: e.target.value }))
            }
            placeholder="Other tools or equipment..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
        </label>
      </section>

      {/* 11. Environmental (Master N/A default true + optional OCC tel: + EXACT 8 Checkboxes + Other) */}
      <section className="fcp-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
          <div className="flex items-center gap-2">
            <Leaf className="h-5 w-5 text-emerald-700" />
            <h2 className="text-base font-extrabold uppercase tracking-wide text-[#0f1f38]">
              Environmental Considerations
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {dispatchPhone && (
              <a
                href={sanitizeTelHref(dispatchPhone)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-50 px-3 text-xs font-bold text-emerald-950 hover:bg-emerald-100"
              >
                <Phone className="h-3.5 w-3.5" />
                <span>OCC: {dispatchPhone}</span>
              </a>
            )}
            <button
              type="button"
              onClick={() =>
                updateBrief((p) => ({
                  ...p,
                  environmentalMasterNa: !p.environmentalMasterNa,
                }))
              }
              aria-pressed={brief.environmentalMasterNa}
              className={`min-h-[44px] rounded-lg border px-3 text-xs font-extrabold ${
                brief.environmentalMasterNa
                  ? 'border-slate-700 bg-slate-700 text-white'
                  : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              {brief.environmentalMasterNa ? '✓ Environmental: N/A' : 'Mark N/A'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {ENVIRONMENTAL_ITEMS.map(({ key, label }) => {
            const checked = brief.environmental[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleToggleEnvironmental(key)}
                aria-pressed={checked}
                className={`flex min-h-[44px] items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm font-semibold transition-colors ${
                  checked
                    ? 'border-emerald-800 bg-emerald-800 text-white'
                    : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                    checked
                      ? 'border-white bg-white text-emerald-800'
                      : 'border-slate-400 bg-white text-transparent'
                  }`}
                >
                  <Check className="h-3.5 w-3.5 stroke-[3]" />
                </span>
                <span className="leading-snug">{label}</span>
              </button>
            );
          })}
        </div>

        <label className="mt-3 block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600">
            Other Environmental
          </span>
          <input
            type="text"
            value={brief.environmentalOther}
            onChange={(e) =>
              updateBrief((p) => ({
                ...p,
                environmentalMasterNa: e.target.value.trim()
                  ? false
                  : p.environmentalMasterNa,
                environmentalOther: e.target.value,
              }))
            }
            placeholder="Other environmental hazards or controls..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
        </label>
      </section>

      {/* 12. Discuss ALL Safety for Life Rules Checkbox */}
      <section className="rounded-xl border-2 border-[#0f1f38] bg-blue-50/70 p-3.5">
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            checked={brief.safetyForLifeDiscussed}
            onChange={(e) =>
              updateBrief((p) => ({ ...p, safetyForLifeDiscussed: e.target.checked }))
            }
            className="h-6 w-6 shrink-0 rounded border-slate-500 accent-[#0f1f38]"
          />
          <span className="text-sm font-extrabold text-[#0f1f38]">
            Discuss ALL Safety for Life Rules as you Document the Risk Mitigation Strategy
          </span>
        </label>
      </section>

      {/* 13. Exact 5 Risk Matrix Rows + Effective Insulation Peer Check STRICTLY between Row 3 & Row 4 */}
      <section className="space-y-3" aria-label="Risk Mitigation Matrix">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h2 className="text-base font-extrabold uppercase tracking-wide text-[#0f1f38]">
            Risk Mitigation Strategy Matrix
          </h2>
          <span className="text-xs font-bold text-slate-600">
            Rate Before &rarr; Apply Controls &rarr; Rate After
          </span>
        </div>

        {brief.riskRows.map((row, idx) => (
          <React.Fragment key={row.id}>
            {renderRiskRow(row, idx + 1)}

            {/* Effective Insulation Peer Check rendered STRICTLY between Row 3 (energySources) and Row 4 (lineOfFire) */}
            {row.id === 'energySources' && (
              <div
                data-testid="effective-insulation-peer-check"
                className="rounded-xl border-2 border-amber-500 bg-amber-50/80 p-3.5 shadow-sm"
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 pb-2">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-5 w-5 text-amber-800" />
                    <h3 className="text-sm font-extrabold uppercase tracking-wide text-amber-950">
                      Effective Insulation Peer Check
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      updateBrief((p) => ({
                        ...p,
                        peerCheck: {
                          ...p.peerCheck,
                          na: !p.peerCheck.na,
                        },
                      }))
                    }
                    aria-pressed={brief.peerCheck.na}
                    className={`min-h-[44px] rounded-lg border px-3 text-xs font-extrabold ${
                      brief.peerCheck.na
                        ? 'border-slate-700 bg-slate-700 text-white'
                        : 'border-amber-700 bg-white text-amber-950'
                    }`}
                  >
                    {brief.peerCheck.na ? '✓ N/A' : 'Mark N/A'}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
                  <div className="flex flex-wrap gap-2 lg:col-span-5">
                    {(
                      [
                        { key: 'primary', label: 'Primary' },
                        { key: 'secondary', label: 'Secondary' },
                        { key: 'equipment', label: 'Equipment' },
                      ] as const
                    ).map(({ key, label }) => {
                      const active = brief.peerCheck[key];
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() =>
                            updateBrief((p) => {
                              const nextVal = !p.peerCheck[key];
                              return {
                                ...p,
                                peerCheck: {
                                  ...p.peerCheck,
                                  na: nextVal ? false : p.peerCheck.na,
                                  [key]: nextVal,
                                },
                              };
                            })
                          }
                          aria-pressed={active}
                          className={`min-h-[44px] rounded-lg border px-3 text-sm font-bold ${
                            active
                              ? 'border-[#0f1f38] bg-[#0f1f38] text-white'
                              : 'border-amber-400 bg-white text-slate-900'
                          }`}
                        >
                          {active ? `✓ ${label}` : label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="lg:col-span-3">
                    <input
                      type="text"
                      aria-label="Effective Insulation Equipment Type"
                      value={brief.peerCheck.equipmentType}
                      onChange={(e) =>
                        updateBrief((p) => ({
                          ...p,
                          peerCheck: {
                            ...p.peerCheck,
                            na: e.target.value.trim() ? false : p.peerCheck.na,
                            equipmentType: e.target.value,
                          },
                        }))
                      }
                      placeholder="Equipment Type"
                      className="w-full rounded-lg border border-amber-400 bg-white px-3 py-2 text-sm text-slate-900"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 lg:col-span-4">
                    <input
                      type="text"
                      maxLength={8}
                      aria-label="Peer Initials"
                      value={brief.peerCheck.peerInitials}
                      onChange={(e) =>
                        updateBrief((p) => ({
                          ...p,
                          peerCheck: {
                            ...p.peerCheck,
                            na: e.target.value.trim() ? false : p.peerCheck.na,
                            peerInitials: e.target.value.toUpperCase(),
                          },
                        }))
                      }
                      placeholder="Peer Init."
                      className="w-full rounded-lg border border-amber-400 bg-white px-3 py-2 text-sm font-bold uppercase text-slate-900"
                    />
                    <input
                      type="date"
                      aria-label="Peer Check Date"
                      value={brief.peerCheck.date}
                      onChange={(e) =>
                        updateBrief((p) => ({
                          ...p,
                          peerCheck: {
                            ...p.peerCheck,
                            date: e.target.value,
                          },
                        }))
                      }
                      className="w-full rounded-lg border border-amber-400 bg-white px-2.5 py-2 text-sm text-slate-900"
                    />
                  </div>
                </div>
              </div>
            )}
          </React.Fragment>
        ))}
      </section>

      {/* 14. Mandatory RED STOP Gate Banner */}
      {redStopActive ? (
        <section
          role="alert"
          data-testid="red-stop-gate-banner"
          className="rounded-xl border-2 border-red-900 bg-red-700 p-4 text-white shadow-md"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-7 w-7 shrink-0 text-amber-300" />
            <div className="min-w-0 flex-1 space-y-2.5">
              <h2 className="text-base font-black uppercase leading-snug tracking-wide">
                IF AFTER MITIGATION JOB IS STILL IN RED — STOP — MUST CALL SUPERVISOR
              </h2>
              <p className="text-sm font-semibold text-red-100">
                High residual risk remaining in:{' '}
                <strong className="text-white">
                  {redStopRows.map((r) => r.title).join(', ')}
                </strong>
                . Lower residual risk after adding controls, or call your supervisor and log the
                call below to unlock finalization.
              </p>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {brief.supervisorPhone.trim() ? (
                  <a
                    href={sanitizeTelHref(brief.supervisorPhone)}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-white px-4 text-sm font-extrabold text-red-800 shadow-sm hover:bg-red-50"
                  >
                    <Phone className="h-4 w-4 shrink-0" />
                    <span>
                      Call {brief.supervisorName || 'Supervisor'}: {brief.supervisorPhone}
                    </span>
                  </a>
                ) : (
                  <span className="inline-flex min-h-[44px] items-center rounded-lg border border-red-300 bg-red-800/70 px-3 text-xs font-bold text-amber-200">
                    Select a supervisor or enter Supervisor Phone above for 1-tap dialing
                  </span>
                )}

                <button
                  type="button"
                  onClick={handleToggleRedStopCallLogged}
                  aria-pressed={brief.redStopSupervisorCallLogged}
                  className={`inline-flex min-h-[48px] items-center gap-2 rounded-lg border-2 px-4 text-sm font-extrabold transition-colors ${
                    brief.redStopSupervisorCallLogged
                      ? 'border-emerald-300 bg-emerald-700 text-white'
                      : 'border-amber-300 bg-amber-400 text-slate-950 hover:bg-amber-300'
                  }`}
                >
                  {brief.redStopSupervisorCallLogged ? (
                    <Unlock className="h-4 w-4 shrink-0" />
                  ) : (
                    <Lock className="h-4 w-4 shrink-0" />
                  )}
                  <span>
                    {brief.redStopSupervisorCallLogged
                      ? `Supervisor Call Logged (${brief.redStopCallTimestamp || 'Logged'})`
                      : 'Log Supervisor Call (Required to Finalize)'}
                  </span>
                </button>
              </div>

              <input
                type="text"
                aria-label="Supervisor Call Notes"
                value={brief.redStopCallNotes}
                onChange={(e) =>
                  updateBrief((p) => ({ ...p, redStopCallNotes: e.target.value }))
                }
                placeholder="Supervisor name, direction, and approval notes..."
                className="w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500"
              />
            </div>
          </div>
        </section>
      ) : (
        <div className="rounded-xl border border-red-700 bg-red-50 px-4 py-2.5 text-center text-xs font-extrabold uppercase tracking-wide text-red-900">
          IF AFTER MITIGATION JOB IS STILL IN RED — STOP — MUST CALL SUPERVISOR
        </div>
      )}

      {/* 15. Bottom Action Bar */}
      <section className="fcp-card space-y-2.5 p-3.5">
        <div
          data-testid="brief-filename-preview"
          className="flex min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700"
        >
          <span className="shrink-0 font-bold uppercase tracking-wide text-slate-500">
            Save as:
          </span>
          <span
            className="min-w-0 truncate font-mono font-bold text-[#0f1f38]"
            title={pdfFilenamePreview}
          >
            {pdfFilenamePreview}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={handleFinalizeBrief}
            disabled={!finalizeAllowed}
            className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-extrabold text-white shadow-sm transition-colors ${
              finalizeAllowed
                ? 'bg-emerald-700 hover:bg-emerald-800'
                : 'cursor-not-allowed bg-slate-400 text-slate-100'
            }`}
          >
            {finalizeAllowed ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <Lock className="h-4 w-4 shrink-0" />
            )}
            <span>
              {finalizeAllowed ? 'Finalize Briefing' : 'Finalize Locked (RED STOP)'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleSaveBrief}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0f1f38] px-4 text-sm font-extrabold text-white shadow-sm hover:bg-[#162c4e]"
          >
            <Save className="h-4 w-4 shrink-0" />
            <span>Save Job Brief</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={isExportingPdf}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-[#0f1f38] bg-white px-4 text-sm font-extrabold text-[#0f1f38] hover:bg-slate-100 disabled:opacity-60"
          >
            <FileDown className="h-4 w-4 shrink-0" />
            <span>{isExportingPdf ? 'Building PDF...' : 'Export 2-Page Job Brief PDF'}</span>
          </button>

          <button
            type="button"
            onClick={() => resetBrief(false)}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-100 px-4 text-sm font-extrabold text-slate-800 hover:bg-slate-200"
          >
            <RotateCcw className="h-4 w-4 shrink-0" />
            <span>New / Reset Brief</span>
          </button>
        </div>
      </section>
    </div>
  );
}

export default JobBriefingTab;
