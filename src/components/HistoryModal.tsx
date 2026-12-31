import React, { useRef, useState } from 'react';
import {
  CopyPlus,
  Download,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatLocalTimestamp, formatUsDate, getLocalDateYmd } from '../services/locationWeather';
import { generateJobBriefPdf, generateUasPreflightPdf } from '../services/pdfGenerator';
import { useChecklistStore } from '../store/useChecklistStore';
import type { SavedChecklistRecord } from '../types/fieldChecklists';

export interface HistoryModalProps {
  open: boolean;
  onClose: () => void;
}

type HistoryFilter = 'all' | 'brief' | 'uas';

function triggerTextDownload(content: string, filename: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const HistoryModal: React.FC<HistoryModalProps> = ({ open, onClose }) => {
  const {
    profile,
    history,
    reopenSavedRecord,
    duplicateSavedBrief,
    duplicateSavedUas,
    deleteSavedRecord,
    exportHistoryJson,
    importHistoryJson,
    exportHistoryCsv,
    setStatusBanner,
  } = useChecklistStore();

  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const filtered = history.filter((item) =>
    filter === 'all' ? true : item.kind === filter,
  );

  const briefCount = history.filter((h) => h.kind === 'brief').length;
  const uasCount = history.filter((h) => h.kind === 'uas').length;

  const handleReopen = (record: SavedChecklistRecord) => {
    reopenSavedRecord(record.id);
    onClose();
  };

  const handleDuplicate = (record: SavedChecklistRecord) => {
    if (record.kind === 'brief') {
      duplicateSavedBrief(record.id);
    } else {
      duplicateSavedUas(record.id);
    }
    onClose();
  };

  const handleExportPdf = async (record: SavedChecklistRecord) => {
    setExportingId(record.id);
    setFeedback(null);
    try {
      if (record.kind === 'brief') {
        const res = await generateJobBriefPdf(record.data, record.templateSnapshot, profile);
        setStatusBanner(`Exported ${res.filename} (${res.pageCount} pages).`);
      } else {
        const res = await generateUasPreflightPdf(record.data, record.templateSnapshot, profile);
        setStatusBanner(`Exported ${res.filename} (${res.pageCount} page).`);
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setExportingId(null);
    }
  };

  const handleBackupJson = () => {
    const json = exportHistoryJson();
    triggerTextDownload(
      json,
      `FieldChecklistsPro_Backup_${getLocalDateYmd()}.json`,
      'application/json;charset=utf-8',
    );
    setFeedback('JSON backup downloaded.');
  };

  const handleRestoreJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = importHistoryJson(text);
      if (res.ok) {
        setFeedback(`Restored ${res.importedCount} checklist record(s).`);
      } else {
        setFeedback(res.error || 'Could not restore JSON backup.');
      }
    } catch {
      setFeedback('Failed to read backup file.');
    }
  };

  const handleExportCsv = () => {
    const csv = exportHistoryCsv();
    triggerTextDownload(
      csv,
      `FieldChecklistsPro_History_${getLocalDateYmd()}.csv`,
      'text/csv;charset=utf-8',
    );
    setFeedback('CSV archive exported.');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Saved Checklists Archive"
      className="fixed inset-0 z-50 bg-slate-950/70 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-x-hidden"
    >
      <div className="bg-white w-full max-w-3xl max-h-[92vh] sm:rounded-2xl rounded-t-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div
          className="bg-[#0f1f38] text-white px-4 pb-3 flex items-center justify-between gap-3 shrink-0"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        >
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold truncate">
              Saved Checklists ({history.length})
            </h2>
            <p className="text-xs text-slate-300 truncate">
              Reopen, safe-duplicate, export PDF, or backup/restore archive
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Saved Checklists"
            className="min-h-[44px] min-w-[44px] rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter Bar + Backup Controls */}
        <div className="border-b border-slate-200 bg-slate-50 px-3 sm:px-4 py-2.5 space-y-2.5 shrink-0">
          <div className="grid grid-cols-3 gap-1.5" role="tablist" aria-label="Filter saved checklists">
            {(
              [
                { key: 'all', label: `All (${history.length})` },
                { key: 'brief', label: `Job Brief (${briefCount})` },
                { key: 'uas', label: `Drone Pre-Flight (${uasCount})` },
              ] as const
            ).map((tab) => {
              const active = filter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.key)}
                  className={`min-h-[44px] px-2 rounded-lg text-xs sm:text-sm font-bold border transition-colors ${
                    active
                      ? 'bg-[#0f1f38] text-white border-[#0f1f38]'
                      : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleBackupJson}
              className="min-h-[44px] px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-900 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Backup JSON</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-900 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span>Restore JSON</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleRestoreJsonFile}
              className="hidden"
            />

            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[44px] px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-900 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-4 h-4 shrink-0" />
              <span>Export CSV</span>
            </button>
          </div>

          {feedback && (
            <div className="rounded-lg bg-sky-50 border border-sky-300 px-3 py-2 text-xs font-semibold text-sky-950">
              {feedback}
            </div>
          )}
        </div>

        {/* Saved Records List */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
          {filtered.length === 0 ? (
            <div className="text-center py-10 px-4 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50">
              <p className="text-sm font-bold text-slate-700">No saved checklists yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Save a Job Brief or Drone Pre-Flight to keep a local archive on this device.
              </p>
            </div>
          ) : (
            filtered.map((record) => {
              const isBrief = record.kind === 'brief';
              const savedDateStr = (() => {
                const d = new Date(record.savedAtIso);
                return Number.isNaN(d.getTime()) ? record.savedAtIso : formatLocalTimestamp(d);
              })();

              const subtitle = isBrief
                ? [
                    record.data.personGivingBrief || 'No briefer',
                    record.data.jobLocation || 'No location',
                  ].join(' · ')
                : [
                    record.data.pilotInCommand || 'No PIC',
                    record.data.uasModel === 'Other'
                      ? record.data.uasModelOther || 'Other UAS'
                      : record.data.uasModel,
                  ].join(' · ');

              return (
                <article
                  key={record.id}
                  className="rounded-xl border border-slate-300 bg-white p-3 shadow-sm space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-extrabold uppercase ${
                            isBrief
                              ? 'bg-blue-100 text-blue-900'
                              : 'bg-emerald-100 text-emerald-900'
                          }`}
                        >
                          {isBrief ? 'Job Brief' : 'Drone Pre-Flight'}
                        </span>
                        <span className="text-xs font-semibold text-slate-600">
                          {formatUsDate(record.data.date)}
                        </span>
                        <span className="text-[11px] text-slate-500">Saved {savedDateStr}</span>
                      </div>
                      <h3 className="text-sm font-extrabold text-slate-900 mt-1 break-words">
                        {record.label}
                      </h3>
                      <p className="text-xs text-slate-600 break-words mt-0.5">{subtitle}</p>
                    </div>
                  </div>

                  {/* Actions Row (>= 44px tap targets) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleReopen(record)}
                      className="min-h-[44px] px-2.5 rounded-lg bg-[#0f1f38] hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <FolderOpen className="w-4 h-4 shrink-0" />
                      <span>Reopen</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDuplicate(record)}
                      className="min-h-[44px] px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-900 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <CopyPlus className="w-4 h-4 shrink-0" />
                      <span>Safe Duplicate</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleExportPdf(record)}
                      disabled={exportingId === record.id}
                      className="min-h-[44px] px-2.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      <FileText className="w-4 h-4 shrink-0" />
                      <span>{exportingId === record.id ? 'Exporting…' : 'Export PDF'}</span>
                    </button>

                    {confirmDeleteId === record.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          deleteSavedRecord(record.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[44px] px-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        <Trash2 className="w-4 h-4 shrink-0" />
                        <span>Confirm Delete</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(record.id)}
                        className="min-h-[44px] px-2.5 rounded-lg bg-white hover:bg-red-50 border border-red-300 text-red-700 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        <Trash2 className="w-4 h-4 shrink-0" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export default HistoryModal;
