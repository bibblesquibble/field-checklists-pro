import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ClipboardPaste,
  Download,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  OSHA_COMBINED_MAD_BASELINE,
  OSHA_COMBINED_MAD_METADATA,
  OSHA_TABLE_A_UNQUALIFIED_BASELINE,
  parseMadRowsFromDelimitedText,
} from '../data/jobBriefDefaults';
import { FLIGHT_MODE_OPTIONS } from '../data/uasDefaults';
import { getLocalDateYmd } from '../services/locationWeather';
import { processCompanyLogo } from '../services/logoProcessor';
import { useChecklistStore } from '../store/useChecklistStore';
import {
  buildBriefFilename,
  buildUasFilename,
  type CrewMember,
  type DroneFleetEntry,
  type FilenameDateFormat,
  type FilenameSeparator,
  type FlightModeOption,
  type MadTableRow,
  type SupervisorEntry,
} from '../types/fieldChecklists';

export interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

const CREW_ROLES: CrewMember['role'][] = [
  'Party Chief / PIC',
  'Survey Tech',
  'UAS Pilot',
  'VO',
  'Supervisor',
  'Other',
];

function downloadJsonFile(content: string, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return;
  }
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const {
    profile,
    brief,
    uas,
    updateProfile,
    updateTemplate,
    addSupervisor,
    addCrewMember,
    exportPrivateTemplateJson,
    importPrivateTemplateJson,
    setStatusBanner,
  } = useChecklistStore();

  const [logoStatus, setLogoStatus] = useState<string | null>(null);
  const [templateStatus, setTemplateStatus] = useState<string | null>(null);

  // Quick-add forms
  const [newCrew, setNewCrew] = useState<{
    name: string;
    initials: string;
    role: CrewMember['role'];
    phone: string;
    faaPart107Cert: string;
  }>({
    name: '',
    initials: '',
    role: 'Party Chief / PIC',
    phone: '',
    faaPart107Cert: '',
  });

  const [newSup, setNewSup] = useState({ name: '', phone: '', initials: '' });

  const [newDrone, setNewDrone] = useState<{
    name: string;
    airframeType: 'ROTARY' | 'FIXED_WING';
    defaultFlightMode: FlightModeOption;
    remoteIdMode: 'BUILT_IN' | 'EXTERNAL_BEACON';
    removablePayloadLanyard: boolean;
    defaultFaaRegNo: string;
    defaultRthFt: string;
  }>({
    name: '',
    airframeType: 'ROTARY',
    defaultFlightMode: 'DJI Pilot',
    remoteIdMode: 'BUILT_IN',
    removablePayloadLanyard: false,
    defaultFaaRegNo: '',
    defaultRthFt: '200',
  });

  const [newMad, setNewMad] = useState<MadTableRow>({
    voltageLabel: '',
    madText: '',
    phaseToGroundText: '',
    phaseToPhaseText: '',
    notes: '',
  });
  const [confirmOshaLoad, setConfirmOshaLoad] = useState<'none' | 'combined10' | 'tableA6'>('none');
  const [showMadPasteBox, setShowMadPasteBox] = useState(false);
  const [madPasteText, setMadPasteText] = useState('');
  const [madStatus, setMadStatus] = useState<string | null>(null);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const templateInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const { template } = profile;

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoStatus('Processing logo…');
    try {
      const processed = await processCompanyLogo(file);
      updateTemplate({ companyLogoDataUrl: processed.dataUrl });
      setLogoStatus(
        `Logo saved (${processed.width}×${processed.height}px${processed.trimmed ? ', auto-trimmed' : ''}).`,
      );
      setStatusBanner('Company logo updated.');
    } catch (err) {
      setLogoStatus(err instanceof Error ? err.message : 'Unable to process logo.');
    }
  };

  const handleRemoveLogo = () => {
    updateTemplate({ companyLogoDataUrl: null });
    setLogoStatus('Logo removed.');
  };

  const handleExportTemplate = () => {
    const json = exportPrivateTemplateJson();
    downloadJsonFile(json, `FieldChecklistsPro_TeamTemplate_${getLocalDateYmd()}.json`);
    setTemplateStatus('Private Team Template JSON exported.');
  };

  const handleImportTemplateFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = importPrivateTemplateJson(text);
      setTemplateStatus(
        res.ok
          ? 'Private Team Template imported successfully.'
          : res.error || 'Import failed.',
      );
    } catch {
      setTemplateStatus('Failed to read template file.');
    }
  };

  const handleAddCrew = () => {
    if (!newCrew.name.trim()) return;
    addCrewMember(newCrew);
    setNewCrew({
      name: '',
      initials: '',
      role: 'Party Chief / PIC',
      phone: '',
      faaPart107Cert: '',
    });
  };

  const handleRemoveCrew = (id: string) => {
    updateProfile((prev) => ({
      ...prev,
      crewRoster: prev.crewRoster.filter((c) => c.id !== id),
    }));
  };

  const handleAddSupervisor = () => {
    if (!newSup.name.trim()) return;
    addSupervisor(newSup);
    setNewSup({ name: '', phone: '', initials: '' });
  };

  const handleRemoveSupervisor = (id: string) => {
    updateProfile((prev) => ({
      ...prev,
      supervisors: prev.supervisors.filter((s) => s.id !== id),
    }));
  };

  const handleUpdateSupervisor = (id: string, patch: Partial<SupervisorEntry>) => {
    updateProfile((prev) => ({
      ...prev,
      supervisors: prev.supervisors.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const handleAddDrone = () => {
    if (!newDrone.name.trim()) return;
    const entry: DroneFleetEntry = {
      id: `drone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...newDrone,
      name: newDrone.name.trim(),
      defaultFaaRegNo: newDrone.defaultFaaRegNo.trim(),
      defaultRthFt: newDrone.defaultRthFt.trim() || '200',
    };
    updateProfile((prev) => ({
      ...prev,
      droneFleet: [...prev.droneFleet, entry],
    }));
    setNewDrone({
      name: '',
      airframeType: 'ROTARY',
      defaultFlightMode: 'DJI Pilot',
      remoteIdMode: 'BUILT_IN',
      removablePayloadLanyard: false,
      defaultFaaRegNo: '',
      defaultRthFt: '200',
    });
  };

  const handleRemoveDrone = (id: string) => {
    updateProfile((prev) => ({
      ...prev,
      droneFleet: prev.droneFleet.filter((d) => d.id !== id),
    }));
  };

  const handleUpdateDrone = (id: string, patch: Partial<DroneFleetEntry>) => {
    updateProfile((prev) => ({
      ...prev,
      droneFleet: prev.droneFleet.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    }));
  };

  const handleUpdateMadRow = (index: number, patch: Partial<MadTableRow>) => {
    const next = template.madLookupTable.map((row, i) => {
      if (i !== index) return row;
      const merged: MadTableRow = { ...row, ...patch };
      if (patch.madText !== undefined && patch.unqualifiedText === undefined) {
        merged.unqualifiedText = patch.madText;
      }
      return merged;
    });
    updateTemplate({ madLookupTable: next });
  };

  const handleMoveMadRow = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= template.madLookupTable.length) return;
    const next = [...template.madLookupTable];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    updateTemplate({ madLookupTable: next });
  };

  const handleAddMadRow = () => {
    if (!newMad.voltageLabel.trim() || !newMad.madText.trim()) return;
    const primary = newMad.madText.trim();
    const row: MadTableRow = {
      voltageLabel: newMad.voltageLabel.trim(),
      madText: primary,
      ...(newMad.phaseToGroundText?.trim()
        ? { phaseToGroundText: newMad.phaseToGroundText.trim(), unqualifiedText: primary }
        : {}),
      ...(newMad.phaseToPhaseText?.trim()
        ? { phaseToPhaseText: newMad.phaseToPhaseText.trim(), unqualifiedText: primary }
        : {}),
      ...(newMad.notes?.trim() ? { notes: newMad.notes.trim() } : {}),
    };
    updateTemplate({
      madLookupTable: [...template.madLookupTable, row],
    });
    setNewMad({
      voltageLabel: '',
      madText: '',
      phaseToGroundText: '',
      phaseToPhaseText: '',
      notes: '',
    });
    setMadStatus(`Added MAD row: ${row.voltageLabel}`);
  };

  const handleRemoveMadRow = (index: number) => {
    const nextRows = template.madLookupTable.filter((_, i) => i !== index);
    updateTemplate({
      madLookupTable: nextRows,
      madTableUserCleared: nextRows.length === 0,
    });
  };

  const handleResetMadTable = () => {
    updateTemplate({
      madLookupTable: OSHA_COMBINED_MAD_BASELINE.map((row) => ({ ...row })),
      madTableTitle: OSHA_COMBINED_MAD_METADATA.madTableTitle,
      madTableEffectiveDate: OSHA_COMBINED_MAD_METADATA.madTableEffectiveDate,
      madTableSourceNote: OSHA_COMBINED_MAD_METADATA.madTableSourceNote,
      madTableUserCleared: false,
    });
    setConfirmOshaLoad('none');
    setMadStatus('MAD table reset to verified 10-row OSHA baseline (Unqual + R-6/R-7).');
  };

  const handleLoadOshaCombined10 = () => {
    updateTemplate({
      madLookupTable: OSHA_COMBINED_MAD_BASELINE.map((row) => ({ ...row })),
      madTableTitle: OSHA_COMBINED_MAD_METADATA.madTableTitle,
      madTableEffectiveDate: OSHA_COMBINED_MAD_METADATA.madTableEffectiveDate,
      madTableSourceNote: OSHA_COMBINED_MAD_METADATA.madTableSourceNote,
      madTableUserCleared: false,
    });
    setConfirmOshaLoad('none');
    setMadStatus(
      'Loaded verified 10-row OSHA baseline (1926.1408 Table A + 1910.269 R-6/R-7). Verify against your utility MAD card.',
    );
  };

  const handleLoadOshaBaseline = () => {
    updateTemplate({
      madLookupTable: OSHA_TABLE_A_UNQUALIFIED_BASELINE.map((row) => ({ ...row })),
      madTableTitle: 'OSHA 1926.1408 Table A (Unqualified)',
      madTableEffectiveDate: 'Eff. 01/01/2027',
      madTableSourceNote: '29 CFR 1926.1408 Table A — Verify utility MAD card',
      madTableUserCleared: false,
    });
    setConfirmOshaLoad('none');
    setMadStatus(
      'Loaded 6-row OSHA 29 CFR 1926.1408 Table A baseline (Unqualified). Verify against your official utility MAD card.',
    );
  };

  const handleTriggerOsha10 = () => {
    if (template.madLookupTable.length === 0) {
      handleLoadOshaCombined10();
      return;
    }
    setConfirmOshaLoad((prev) => (prev === 'combined10' ? 'none' : 'combined10'));
  };

  const handleTriggerOsha6 = () => {
    if (template.madLookupTable.length === 0) {
      handleLoadOshaBaseline();
      return;
    }
    setConfirmOshaLoad((prev) => (prev === 'tableA6' ? 'none' : 'tableA6'));
  };

  const handleClearMadTable = () => {
    updateTemplate({
      madLookupTable: [],
      madTableUserCleared: true,
    });
    setConfirmOshaLoad('none');
    setMadStatus('MAD table cleared. Load an OSHA baseline or paste/add your utility MAD rows.');
  };

  const handleImportPastedMadRows = (mode: 'replace' | 'append') => {
    const parsed = parseMadRowsFromDelimitedText(madPasteText);
    if (parsed.length === 0) {
      setMadStatus('No valid rows detected. Format: Voltage, Unqual/Primary MAD [, Qual P-G, Qual P-P, Notes]');
      return;
    }
    const nextRows =
      mode === 'replace' ? parsed : [...template.madLookupTable, ...parsed];
    updateTemplate({ madLookupTable: nextRows });
    setMadPasteText('');
    setShowMadPasteBox(false);
    setMadStatus(
      `${mode === 'replace' ? 'Replaced table with' : 'Appended'} ${parsed.length} row(s).`,
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Setup and Team Settings"
      className="fixed inset-0 z-50 bg-slate-950/70 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-x-hidden"
    >
      <div className="bg-white w-full max-w-4xl max-h-[94vh] sm:rounded-2xl rounded-t-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div
          className="bg-[#0f1f38] text-white px-4 pb-3 flex items-center justify-between gap-3 shrink-0"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        >
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold truncate">
              Setup, Branding &amp; Team Rosters
            </h2>
            <p className="text-xs text-slate-300 truncate">
              Stored privately on this device · Export/Import Private Team Template JSON
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Setup"
            className="min-h-[44px] min-w-[44px] rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-6 text-slate-900">
          {/* 1. Remembered Pilot / Briefer Profile */}
          <section className="rounded-xl border border-slate-300 bg-slate-50/70 p-3.5 space-y-3">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#0f1f38]">
              1. Remembered Pilot / Briefer Profile
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  Default Pilot / Person Giving Brief
                </span>
                <input
                  type="text"
                  value={profile.pilotBrieferName}
                  onChange={(e) => updateProfile({ pilotBrieferName: e.target.value })}
                  placeholder="Full Name"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  Default Initials
                </span>
                <input
                  type="text"
                  value={profile.defaultInitials}
                  onChange={(e) =>
                    updateProfile({ defaultInitials: e.target.value.toUpperCase().slice(0, 6) })
                  }
                  placeholder="e.g. JD"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  FAA Part 107 / Reg. No
                </span>
                <input
                  type="text"
                  value={profile.faaRegNo}
                  onChange={(e) => updateProfile({ faaRegNo: e.target.value })}
                  placeholder="e.g. FA3XXXXXXX"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  Default Visual Observer (VO)
                </span>
                <input
                  type="text"
                  value={profile.defaultVoName}
                  onChange={(e) => updateProfile({ defaultVoName: e.target.value })}
                  placeholder="Observer Name (optional)"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </label>
            </div>
          </section>

          {/* PDF Filename Format */}
          <section className="rounded-xl border border-slate-300 bg-slate-50/70 p-3.5 space-y-3">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#0f1f38]">
              PDF Filename Format
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">Date Format</span>
                <select
                  value={profile.filenameDateFormat ?? 'MMDDYYYY'}
                  onChange={(e) =>
                    updateProfile({
                      filenameDateFormat: e.target.value as FilenameDateFormat,
                    })
                  }
                  aria-label="PDF Filename Date Format"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold"
                >
                  <option value="MMDDYYYY">MMDDYYYY (12302026)</option>
                  <option value="YYYY-MM-DD">YYYY-MM-DD (2026-12-30)</option>
                  <option value="MM-DD-YYYY">MM-DD-YYYY (12-30-2026)</option>
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">Separator</span>
                <select
                  value={profile.filenameSeparator ?? '-'}
                  onChange={(e) =>
                    updateProfile({
                      filenameSeparator: e.target.value as FilenameSeparator,
                    })
                  }
                  aria-label="PDF Filename Separator"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold"
                >
                  <option value="-">- (Dash, No Spaces)</option>
                  <option value="_">_ (Underscore, No Spaces)</option>
                </select>
              </label>
            </div>

            <label className="flex items-center gap-2.5 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white cursor-pointer">
              <input
                type="checkbox"
                checked={profile.filenameUppercase !== false}
                onChange={(e) => updateProfile({ filenameUppercase: e.target.checked })}
                className="w-5 h-5 accent-[#0f1f38] shrink-0"
              />
              <span className="text-sm font-bold text-slate-900">
                Uppercase Filename (ALL-CAPS stem, zero spaces)
              </span>
            </label>

            <div className="rounded-lg border border-slate-300 bg-white px-3 py-2 space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Live Filename Preview
              </div>
              <div className="text-xs font-mono font-bold text-[#0f1f38] truncate">
                {buildBriefFilename(
                  {
                    ...brief,
                    jobNumber: brief.jobNumber?.trim() || '2600357.430',
                    personGivingBrief:
                      brief.personGivingBrief.trim() ||
                      profile.pilotBrieferName.trim() ||
                      profile.defaultInitials.trim() ||
                      'JD',
                  },
                  profile,
                )}
              </div>
              <div className="text-xs font-mono font-bold text-slate-700 truncate">
                {buildUasFilename(
                  {
                    ...uas,
                    jobNumber: uas.jobNumber?.trim() || '2600357.430',
                    pilotInCommand:
                      uas.pilotInCommand.trim() ||
                      profile.pilotBrieferName.trim() ||
                      profile.defaultInitials.trim() ||
                      'JD',
                  },
                  profile,
                )}
              </div>
            </div>
          </section>

          {/* 2. Company Logo Uploader */}
          <section className="rounded-xl border border-slate-300 bg-slate-50/70 p-3.5 space-y-3">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#0f1f38]">
              2. Company Logo (Auto-Trimmed &amp; White-Backed)
            </h3>

            {/* Dark Navy Header Preview Bar */}
            <div className="rounded-xl bg-[#0f1f38] p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {template.companyLogoDataUrl ? (
                  <div className="bg-white rounded-lg px-2.5 py-1.5 h-12 max-w-[160px] flex items-center justify-center shadow">
                    <img
                      src={template.companyLogoDataUrl}
                      alt="Processed Company Logo Preview"
                      className="max-h-9 max-w-[140px] w-auto h-auto object-contain block"
                    />
                  </div>
                ) : (
                  <div className="bg-white/10 border border-white/25 rounded-lg px-3 h-12 flex items-center gap-2 text-xs text-slate-200">
                    <ImageIcon className="w-4 h-4 shrink-0" />
                    <span>No logo uploaded</span>
                  </div>
                )}
                <div className="text-white text-xs min-w-0">
                  <div className="font-bold">Header Badge Preview</div>
                  <div className="text-slate-300">PNG, JPG, WEBP, SVG (&le; 5 MB)</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="min-h-[44px] px-3.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-[#0f1f38] text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span>Upload Logo</span>
                </button>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg"
                  onChange={handleLogoFileChange}
                  aria-label="Upload Company Logo"
                  className="hidden"
                />

                {template.companyLogoDataUrl && (
                  <button
                    type="button"
                    onClick={handleRemoveLogo}
                    className="min-h-[44px] px-3 rounded-lg bg-red-600/90 hover:bg-red-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            </div>

            {logoStatus && (
              <p className="text-xs font-semibold text-slate-700">{logoStatus}</p>
            )}
          </section>

          {/* 3. Form Branding & Private Team Template */}
          <section className="rounded-xl border border-slate-300 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#0f1f38]">
                3. Form Headers, Codes &amp; Private Team Template
              </h3>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleExportTemplate}
                  className="min-h-[44px] px-3 rounded-lg bg-[#0f1f38] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Export Team Template JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => templateInputRef.current?.click()}
                  className="min-h-[44px] px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-900 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span>Import Team Template JSON</span>
                </button>
                <input
                  ref={templateInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportTemplateFile}
                  aria-label="Import Private Team Template JSON"
                  className="hidden"
                />
              </div>
            </div>

            {templateStatus && (
              <div className="rounded-lg bg-sky-50 border border-sky-300 px-3 py-2 text-xs font-semibold text-sky-950">
                {templateStatus}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">Company Name</span>
                <input
                  type="text"
                  value={template.companyName}
                  onChange={(e) => updateTemplate({ companyName: e.target.value })}
                  placeholder="Your Company"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  Job Brief Form Title
                </span>
                <input
                  type="text"
                  value={template.briefFormTitle}
                  onChange={(e) => updateTemplate({ briefFormTitle: e.target.value })}
                  placeholder="Field Job Briefing Tool"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  Job Brief Form Code (blank = hidden)
                </span>
                <input
                  type="text"
                  value={template.briefFormCode}
                  onChange={(e) => updateTemplate({ briefFormCode: e.target.value })}
                  placeholder="Optional internal form code"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  Emergency Phone
                </span>
                <input
                  type="tel"
                  value={template.briefEmergencyPhone}
                  onChange={(e) => updateTemplate({ briefEmergencyPhone: e.target.value })}
                  placeholder="9-1-1"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  Dispatch / Control Center Phone (optional)
                </span>
                <input
                  type="tel"
                  value={template.briefDispatchPhone}
                  onChange={(e) => updateTemplate({ briefDispatchPhone: e.target.value })}
                  placeholder="Optional tap-to-call dispatch number"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  Drone Pre-Flight Form Code (blank = hidden)
                </span>
                <input
                  type="text"
                  value={template.uasFormCode}
                  onChange={(e) => updateTemplate({ uasFormCode: e.target.value })}
                  placeholder="Optional UAS form code"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  Job Brief Legal Footer (blank = hidden)
                </span>
                <input
                  type="text"
                  value={template.briefLegalFooter}
                  onChange={(e) => updateTemplate({ briefLegalFooter: e.target.value })}
                  placeholder="Optional footer text"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  Drone Pre-Flight Footer Note (blank = hidden)
                </span>
                <input
                  type="text"
                  value={template.uasFooterNote}
                  onChange={(e) => updateTemplate({ uasFooterNote: e.target.value })}
                  placeholder="Optional UAS footer note"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </label>
            </div>
          </section>

          {/* 4. Supervisors Roster */}
          <section className="rounded-xl border border-slate-300 bg-slate-50/70 p-3.5 space-y-3">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#0f1f38]">
              4. Supervisors Roster ({profile.supervisors.length})
            </h3>

            {profile.supervisors.length > 0 && (
              <div className="space-y-2">
                {profile.supervisors.map((sup) => (
                  <div
                    key={sup.id}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2 rounded-lg border border-slate-200"
                  >
                    <input
                      type="text"
                      value={sup.name}
                      onChange={(e) => handleUpdateSupervisor(sup.id, { name: e.target.value })}
                      aria-label="Supervisor Name"
                      className="sm:col-span-5 min-h-[44px] px-2.5 rounded border border-slate-300 text-sm"
                    />
                    <input
                      type="tel"
                      value={sup.phone}
                      onChange={(e) => handleUpdateSupervisor(sup.id, { phone: e.target.value })}
                      aria-label="Supervisor Phone"
                      className="sm:col-span-4 min-h-[44px] px-2.5 rounded border border-slate-300 text-sm"
                    />
                    <input
                      type="text"
                      value={sup.initials}
                      onChange={(e) =>
                        handleUpdateSupervisor(sup.id, {
                          initials: e.target.value.toUpperCase().slice(0, 6),
                        })
                      }
                      aria-label="Supervisor Initials"
                      className="sm:col-span-2 min-h-[44px] px-2.5 rounded border border-slate-300 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveSupervisor(sup.id)}
                      aria-label={`Remove supervisor ${sup.name}`}
                      className="sm:col-span-1 min-h-[44px] rounded-lg border border-red-300 text-red-700 hover:bg-red-50 flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={newSup.name}
                onChange={(e) => setNewSup((p) => ({ ...p, name: e.target.value }))}
                placeholder="Supervisor Name"
                className="sm:col-span-5 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
              <input
                type="tel"
                value={newSup.phone}
                onChange={(e) => setNewSup((p) => ({ ...p, phone: e.target.value }))}
                placeholder="Phone"
                className="sm:col-span-4 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
              <input
                type="text"
                value={newSup.initials}
                onChange={(e) =>
                  setNewSup((p) => ({ ...p, initials: e.target.value.toUpperCase().slice(0, 6) }))
                }
                placeholder="Init"
                className="sm:col-span-1 min-h-[44px] px-2 rounded-lg border border-slate-300 bg-white text-sm"
              />
              <button
                type="button"
                onClick={handleAddSupervisor}
                disabled={!newSup.name.trim()}
                className="sm:col-span-2 min-h-[44px] px-3 rounded-lg bg-[#0f1f38] text-white text-xs font-bold inline-flex items-center justify-center gap-1 disabled:opacity-40"
              >
                <Plus className="w-4 h-4" />
                <span>Add</span>
              </button>
            </div>
          </section>

          {/* 5. Crew Roster */}
          <section className="rounded-xl border border-slate-300 bg-slate-50/70 p-3.5 space-y-3">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#0f1f38]">
              5. Crew Roster ({profile.crewRoster.length})
            </h3>

            {profile.crewRoster.length > 0 && (
              <div className="space-y-2">
                {profile.crewRoster.map((member) => (
                  <div
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-2 bg-white p-2.5 rounded-lg border border-slate-200"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-slate-900 break-words">
                        {member.name}{' '}
                        {member.initials && (
                          <span className="text-xs font-semibold text-slate-600">
                            ({member.initials})
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-600">
                        {[member.role, member.phone, member.faaPart107Cert]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveCrew(member.id)}
                      aria-label={`Remove crew member ${member.name}`}
                      className="min-h-[44px] min-w-[44px] rounded-lg border border-red-300 text-red-700 hover:bg-red-50 flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
              <input
                type="text"
                value={newCrew.name}
                onChange={(e) => setNewCrew((p) => ({ ...p, name: e.target.value }))}
                placeholder="Crew Name"
                className="sm:col-span-2 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
              <input
                type="text"
                value={newCrew.initials}
                onChange={(e) =>
                  setNewCrew((p) => ({
                    ...p,
                    initials: e.target.value.toUpperCase().slice(0, 6),
                  }))
                }
                placeholder="Initials"
                className="sm:col-span-1 min-h-[44px] px-2.5 rounded-lg border border-slate-300 bg-white text-sm"
              />
              <select
                value={newCrew.role}
                onChange={(e) =>
                  setNewCrew((p) => ({ ...p, role: e.target.value as CrewMember['role'] }))
                }
                className="sm:col-span-2 min-h-[44px] px-2.5 rounded-lg border border-slate-300 bg-white text-sm"
              >
                {CREW_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
              <input
                type="tel"
                value={newCrew.phone}
                onChange={(e) => setNewCrew((p) => ({ ...p, phone: e.target.value }))}
                placeholder="Phone"
                className="sm:col-span-2 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
              <input
                type="text"
                value={newCrew.faaPart107Cert}
                onChange={(e) => setNewCrew((p) => ({ ...p, faaPart107Cert: e.target.value }))}
                placeholder="FAA 107 Cert (optional)"
                className="sm:col-span-3 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
              <button
                type="button"
                onClick={handleAddCrew}
                disabled={!newCrew.name.trim()}
                className="sm:col-span-1 min-h-[44px] px-3 rounded-lg bg-[#0f1f38] text-white text-xs font-bold inline-flex items-center justify-center gap-1 disabled:opacity-40"
              >
                <Plus className="w-4 h-4" />
                <span>Add</span>
              </button>
            </div>
          </section>

          {/* 6. Drone Fleet Editor */}
          <section className="rounded-xl border border-slate-300 bg-slate-50/70 p-3.5 space-y-3">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#0f1f38]">
              6. Drone Fleet Defaults ({profile.droneFleet.length})
            </h3>

            <div className="space-y-2">
              {profile.droneFleet.map((drone) => (
                <div
                  key={drone.id}
                  className="bg-white p-2.5 rounded-lg border border-slate-200 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-extrabold text-slate-900">{drone.name}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveDrone(drone.id)}
                      aria-label={`Remove drone ${drone.name}`}
                      className="min-h-[44px] min-w-[44px] rounded-lg border border-red-300 text-red-700 hover:bg-red-50 flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <select
                      value={drone.defaultFlightMode}
                      onChange={(e) =>
                        handleUpdateDrone(drone.id, {
                          defaultFlightMode: e.target.value as FlightModeOption,
                        })
                      }
                      aria-label={`${drone.name} Flight Mode`}
                      className="min-h-[44px] px-2.5 rounded border border-slate-300 text-xs font-semibold"
                    >
                      {FLIGHT_MODE_OPTIONS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>

                    <select
                      value={drone.remoteIdMode}
                      onChange={(e) =>
                        handleUpdateDrone(drone.id, {
                          remoteIdMode: e.target.value as 'BUILT_IN' | 'EXTERNAL_BEACON',
                        })
                      }
                      aria-label={`${drone.name} Remote ID`}
                      className="min-h-[44px] px-2.5 rounded border border-slate-300 text-xs font-semibold"
                    >
                      <option value="BUILT_IN">Built-In Remote ID</option>
                      <option value="EXTERNAL_BEACON">External Beacon (Dronetag)</option>
                    </select>

                    <input
                      type="text"
                      value={drone.defaultFaaRegNo}
                      onChange={(e) =>
                        handleUpdateDrone(drone.id, { defaultFaaRegNo: e.target.value })
                      }
                      placeholder="FAA Reg #"
                      className="min-h-[44px] px-2.5 rounded border border-slate-300 text-xs"
                    />

                    <input
                      type="text"
                      value={drone.defaultRthFt}
                      onChange={(e) =>
                        handleUpdateDrone(drone.id, { defaultRthFt: e.target.value })
                      }
                      placeholder="RTH ft"
                      className="min-h-[44px] px-2.5 rounded border border-slate-300 text-xs"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-6 gap-2 pt-1">
              <input
                type="text"
                value={newDrone.name}
                onChange={(e) => setNewDrone((p) => ({ ...p, name: e.target.value }))}
                placeholder="New Aircraft Name"
                className="sm:col-span-2 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
              <select
                value={newDrone.defaultFlightMode}
                onChange={(e) =>
                  setNewDrone((p) => ({
                    ...p,
                    defaultFlightMode: e.target.value as FlightModeOption,
                  }))
                }
                className="sm:col-span-1 min-h-[44px] px-2 rounded-lg border border-slate-300 bg-white text-xs"
              >
                {FLIGHT_MODE_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <select
                value={newDrone.remoteIdMode}
                onChange={(e) =>
                  setNewDrone((p) => ({
                    ...p,
                    remoteIdMode: e.target.value as 'BUILT_IN' | 'EXTERNAL_BEACON',
                  }))
                }
                className="sm:col-span-1 min-h-[44px] px-2 rounded-lg border border-slate-300 bg-white text-xs"
              >
                <option value="BUILT_IN">Built-In RID</option>
                <option value="EXTERNAL_BEACON">Ext Beacon</option>
              </select>
              <input
                type="text"
                value={newDrone.defaultRthFt}
                onChange={(e) => setNewDrone((p) => ({ ...p, defaultRthFt: e.target.value }))}
                placeholder="RTH ft"
                className="sm:col-span-1 min-h-[44px] px-2.5 rounded-lg border border-slate-300 bg-white text-sm"
              />
              <button
                type="button"
                onClick={handleAddDrone}
                disabled={!newDrone.name.trim()}
                className="sm:col-span-1 min-h-[44px] px-3 rounded-lg bg-[#0f1f38] text-white text-xs font-bold inline-flex items-center justify-center gap-1 disabled:opacity-40"
              >
                <Plus className="w-4 h-4" />
                <span>Add</span>
              </button>
            </div>
          </section>

          {/* 7. Editable Voltage -> MAD Lookup Table */}
          <section
            id="settings-mad-table"
            className="rounded-xl border border-slate-300 bg-slate-50/70 p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#0f1f38]">
                7. Voltage → MAD Lookup Table ({template.madLookupTable.length} rows)
              </h3>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleTriggerOsha10}
                  className="min-h-[44px] px-3 rounded-lg bg-[#0f1f38] hover:bg-slate-800 text-xs font-extrabold text-white inline-flex items-center gap-1.5"
                >
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                  <span>Load OSHA 10-Row Baseline (Unqual + R-6/R-7)</span>
                </button>
                <button
                  type="button"
                  onClick={handleTriggerOsha6}
                  className="min-h-[44px] px-3 rounded-lg bg-amber-100 border border-amber-500 hover:bg-amber-200 text-xs font-extrabold text-amber-950 inline-flex items-center gap-1.5"
                >
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>Load OSHA 1926.1408 Table A Baseline (6-Row Unqual)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowMadPasteBox((v) => !v)}
                  className="min-h-[44px] px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
                  <span>Paste Rows (CSV / Tab)</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetMadTable}
                  className="min-h-[44px] px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>Reset Defaults</span>
                </button>
                {template.madLookupTable.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearMadTable}
                    className="min-h-[44px] px-3 rounded-lg bg-white border border-red-300 hover:bg-red-50 text-xs font-bold text-red-700 inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Clear All</span>
                  </button>
                )}
              </div>
            </div>

            <p className="text-[11px] font-semibold text-slate-600 leading-snug">
              Federal OSHA baseline (&le; 3,000 ft, rounded UP). Survey crews are Unqualified
              unless trained under 1910.269/1926.960. Always verify against your host
              utility&apos;s official MAD card.
            </p>

            {confirmOshaLoad === 'combined10' && (
              <div className="rounded-lg border-2 border-[#0f1f38] bg-slate-100 p-3 space-y-2">
                <p className="text-xs font-bold text-[#0f1f38] leading-snug">
                  Load verified federal 10-row OSHA Combined MAD Baseline (29 CFR 1926.1408 Table A
                  Unqualified + 29 CFR 1910.269 R-6 &amp; R-7 Qualified P-G/P-P, &le; 3,000 ft,
                  rounded UP)? Loading replaces current rows and metadata.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleLoadOshaCombined10}
                    className="min-h-[44px] px-3.5 rounded-lg bg-[#0f1f38] hover:bg-slate-800 text-white text-xs font-extrabold"
                  >
                    Confirm Load 10-Row OSHA Baseline
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmOshaLoad('none')}
                    className="min-h-[44px] px-3 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {confirmOshaLoad === 'tableA6' && (
              <div className="rounded-lg border-2 border-amber-500 bg-amber-50 p-3 space-y-2">
                <p className="text-xs font-bold text-amber-950 leading-snug">
                  Public conservative unqualified equipment baseline (29 CFR 1926.1408 Table A, 6
                  rows) — verify &amp; replace with your utility&apos;s official Jan 1 MAD table if
                  different! Loading replaces current rows.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleLoadOshaBaseline}
                    className="min-h-[44px] px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold"
                  >
                    Confirm Load OSHA Baseline (6 Rows)
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmOshaLoad('none')}
                    className="min-h-[44px] px-3 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {showMadPasteBox && (
              <div className="rounded-lg border border-sky-300 bg-sky-50/70 p-3 space-y-2">
                <div className="text-xs font-bold text-sky-950">
                  Paste rows from Excel, Google Sheets, or CSV (one row per line):
                  <span className="block font-mono text-[11px] font-normal text-slate-700 mt-0.5">
                    Voltage, Unqual / Primary MAD [, Qual P-G [, Qual P-P [, Notes]]]
                  </span>
                </div>
                <textarea
                  rows={4}
                  aria-label="Paste MAD rows CSV or Tab delimited"
                  value={madPasteText}
                  onChange={(e) => setMadPasteText(e.target.value)}
                  placeholder={'138 kV, 15 ft 0 in, 3 ft 6 in, 4 ft 11 in\n345 kV, 20 ft 0 in, 8 ft 6 in, 12 ft 0 in'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleImportPastedMadRows('replace')}
                    disabled={!madPasteText.trim()}
                    className="min-h-[44px] px-3.5 rounded-lg bg-[#0f1f38] text-white text-xs font-extrabold disabled:opacity-40"
                  >
                    Replace Table with Pasted Rows
                  </button>
                  <button
                    type="button"
                    onClick={() => handleImportPastedMadRows('append')}
                    disabled={!madPasteText.trim()}
                    className="min-h-[44px] px-3.5 rounded-lg bg-white border border-[#0f1f38] text-[#0f1f38] text-xs font-extrabold disabled:opacity-40"
                  >
                    Append Pasted Rows
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMadPasteBox(false)}
                    className="min-h-[44px] px-3 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}

            {madStatus && (
              <div className="rounded-lg bg-sky-50 border border-sky-300 px-3 py-2 text-xs font-semibold text-sky-950">
                {madStatus}
              </div>
            )}

            {/* Optional Table Metadata Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  MAD Table Title
                </span>
                <input
                  type="text"
                  value={template.madTableTitle ?? ''}
                  onChange={(e) => updateTemplate({ madTableTitle: e.target.value })}
                  placeholder="ALL MAD DISTANCES"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  Effective Date Label
                </span>
                <input
                  type="text"
                  value={template.madTableEffectiveDate ?? ''}
                  onChange={(e) => updateTemplate({ madTableEffectiveDate: e.target.value })}
                  placeholder="Eff. 01/01/2027"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-bold text-slate-700 mb-1">
                  Source / Policy Note
                </span>
                <input
                  type="text"
                  value={template.madTableSourceNote ?? ''}
                  onChange={(e) => updateTemplate({ madTableSourceNote: e.target.value })}
                  placeholder="Verify current utility MAD card"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm"
                />
              </label>
            </div>

            {/* Editable Multi-Column Rows */}
            <div className="space-y-2">
              {template.madLookupTable.map((row, index) => (
                <div
                  key={`mad-row-${index}`}
                  className="bg-white p-2.5 rounded-lg border border-slate-200 space-y-2"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={row.voltageLabel}
                      onChange={(e) =>
                        handleUpdateMadRow(index, { voltageLabel: e.target.value })
                      }
                      aria-label="Voltage Range"
                      placeholder="Voltage (e.g. 138 kV)"
                      className="sm:col-span-3 min-h-[44px] px-2.5 rounded border border-slate-300 text-xs font-semibold"
                    />
                    <input
                      type="text"
                      value={row.unqualifiedText ?? row.madText}
                      onChange={(e) =>
                        handleUpdateMadRow(index, {
                          madText: e.target.value,
                          unqualifiedText: e.target.value,
                        })
                      }
                      aria-label="Unqualified or Primary MAD"
                      placeholder="Unqual / Primary MAD"
                      className="sm:col-span-3 min-h-[44px] px-2.5 rounded border border-slate-300 text-xs"
                    />
                    <input
                      type="text"
                      value={row.phaseToGroundText ?? ''}
                      onChange={(e) =>
                        handleUpdateMadRow(index, { phaseToGroundText: e.target.value })
                      }
                      aria-label="Qualified Phase-to-Ground MAD"
                      placeholder="Qual. P-G (opt)"
                      className="sm:col-span-2 min-h-[44px] px-2.5 rounded border border-slate-300 text-xs"
                    />
                    <input
                      type="text"
                      value={row.phaseToPhaseText ?? ''}
                      onChange={(e) =>
                        handleUpdateMadRow(index, { phaseToPhaseText: e.target.value })
                      }
                      aria-label="Qualified Phase-to-Phase MAD"
                      placeholder="Qual. P-P (opt)"
                      className="sm:col-span-2 min-h-[44px] px-2.5 rounded border border-slate-300 text-xs"
                    />
                    <div className="sm:col-span-2 flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => handleMoveMadRow(index, -1)}
                        disabled={index === 0}
                        aria-label={`Move MAD row ${row.voltageLabel} up`}
                        className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 flex items-center justify-center disabled:opacity-30"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveMadRow(index, 1)}
                        disabled={index === template.madLookupTable.length - 1}
                        aria-label={`Move MAD row ${row.voltageLabel} down`}
                        className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 flex items-center justify-center disabled:opacity-30"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveMadRow(index)}
                        aria-label={`Remove MAD row ${row.voltageLabel}`}
                        className="min-h-[44px] min-w-[44px] rounded-lg border border-red-300 text-red-700 hover:bg-red-50 flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={row.notes ?? ''}
                    onChange={(e) => handleUpdateMadRow(index, { notes: e.target.value })}
                    aria-label="MAD Row Notes"
                    placeholder="Optional note (e.g. Avoid contact / OSHA 1926.1408 Table A)"
                    className="w-full min-h-[44px] px-2.5 rounded border border-slate-200 bg-slate-50/60 text-xs text-slate-700"
                  />
                </div>
              ))}
            </div>

            {/* + Add Row Form */}
            <div className="rounded-lg border border-dashed border-slate-300 bg-white/80 p-2.5 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  value={newMad.voltageLabel}
                  onChange={(e) => setNewMad((p) => ({ ...p, voltageLabel: e.target.value }))}
                  placeholder="Voltage (e.g. 138 kV)"
                  className="sm:col-span-3 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm"
                />
                <input
                  type="text"
                  value={newMad.madText}
                  onChange={(e) => setNewMad((p) => ({ ...p, madText: e.target.value }))}
                  placeholder="Unqual / Primary MAD (e.g. 15 ft 0 in)"
                  className="sm:col-span-3 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm"
                />
                <input
                  type="text"
                  value={newMad.phaseToGroundText ?? ''}
                  onChange={(e) =>
                    setNewMad((p) => ({ ...p, phaseToGroundText: e.target.value }))
                  }
                  placeholder="Qual. P-G (optional)"
                  className="sm:col-span-2 min-h-[44px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm"
                />
                <input
                  type="text"
                  value={newMad.phaseToPhaseText ?? ''}
                  onChange={(e) =>
                    setNewMad((p) => ({ ...p, phaseToPhaseText: e.target.value }))
                  }
                  placeholder="Qual. P-P (optional)"
                  className="sm:col-span-2 min-h-[44px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm"
                />
                <button
                  type="button"
                  onClick={handleAddMadRow}
                  disabled={!newMad.voltageLabel.trim() || !newMad.madText.trim()}
                  className="sm:col-span-2 min-h-[44px] px-3 rounded-lg bg-[#0f1f38] text-white text-xs font-bold inline-flex items-center justify-center gap-1 disabled:opacity-40"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Row</span>
                </button>
              </div>
              <input
                type="text"
                value={newMad.notes ?? ''}
                onChange={(e) => setNewMad((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Optional note for new row..."
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 bg-white text-xs"
              />
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-6 rounded-lg bg-[#0f1f38] hover:bg-slate-800 text-white text-sm font-extrabold"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

export default SettingsModal;
