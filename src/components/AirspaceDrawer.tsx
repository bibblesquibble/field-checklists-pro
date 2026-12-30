import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Plane,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  LAANC_LINKS,
  buildLaancHandoffText,
} from '../services/airspaceService';
import { useChecklistStore } from '../store/useChecklistStore';

export interface AirspaceDrawerProps {
  defaultExpanded?: boolean;
}

export const AirspaceDrawer: React.FC<AirspaceDrawerProps> = ({
  defaultExpanded = false,
}) => {
  const {
    device,
    uas,
    isLoadingAirspace,
    updateUas,
    refreshAirspace,
    refreshDeviceLocation,
    setStatusBanner,
  } = useChecklistStore();

  const [expanded, setExpanded] = useState(defaultExpanded);
  const [copied, setCopied] = useState(false);
  const [authDraft, setAuthDraft] = useState(uas.laancApprovalRef || '');

  const airspace = device.airspace;
  const hasCoords = device.latitude !== null && device.longitude !== null;

  const verdictStyle = !airspace
    ? {
        border: 'border-slate-300',
        bg: 'bg-slate-50',
        badge: 'bg-slate-200 text-slate-800',
        titleText: 'text-slate-900',
        icon: <Plane className="w-5 h-5 text-slate-600 shrink-0" />,
      }
    : airspace.verdict === 'RED'
      ? {
          border: 'border-red-500',
          bg: 'bg-red-50',
          badge: 'bg-red-600 text-white',
          titleText: 'text-red-900',
          icon: <ShieldAlert className="w-5 h-5 text-red-700 shrink-0" />,
        }
      : airspace.verdict === 'AMBER'
        ? {
            border: 'border-amber-500',
            bg: 'bg-amber-50',
            badge: 'bg-amber-600 text-white',
            titleText: 'text-amber-950',
            icon: <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />,
          }
        : {
            border: 'border-emerald-500',
            bg: 'bg-emerald-50',
            badge: 'bg-emerald-700 text-white',
            titleText: 'text-emerald-950',
            icon: <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />,
          };

  const handleRefresh = async () => {
    const parsedAgl = uas.plannedAglFt.trim() ? Number(uas.plannedAglFt) : null;
    if (hasCoords) {
      await refreshAirspace(
        device.latitude ?? undefined,
        device.longitude ?? undefined,
        parsedAgl !== null && Number.isFinite(parsedAgl) ? parsedAgl : null,
      );
    } else {
      await refreshDeviceLocation({ fetchWeather: true, fetchAirspace: true });
    }
  };

  const handlePlannedAglChange = (val: string) => {
    const cleaned = val.replace(/[^\d]/g, '').slice(0, 4);
    updateUas((prev) => ({ ...prev, plannedAglFt: cleaned }));
    if (hasCoords) {
      const parsed = cleaned ? Number(cleaned) : null;
      void refreshAirspace(device.latitude!, device.longitude!, parsed);
    }
  };

  const handleCopyLaanc = async () => {
    const text = buildLaancHandoffText(airspace, {
      pilotInCommand: uas.pilotInCommand,
      faaRegNo: uas.faaRegNo,
      uasModel: uas.uasModel === 'Other' ? uas.uasModelOther || 'Other' : uas.uasModel,
      projectNoDesc: uas.projectNoDesc,
      plannedAglFt: uas.plannedAglFt,
      date: uas.date,
      locationLabel: device.locationLabel || uas.locationTime,
    });
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      setStatusBanner('LAANC flight data copied to clipboard.');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatusBanner('Unable to copy automatically — select text manually.');
    }
  };

  const handleApplyAuthRef = () => {
    const cleaned = authDraft.trim();
    if (!cleaned) return;
    updateUas((prev) => ({
      ...prev,
      laancApprovalRef: cleaned,
      restrictedAirspaceAuth: cleaned,
    }));
    setStatusBanner(`Applied LAANC Auth # ${cleaned} to Restricted Airspace field.`);
  };

  return (
    <section
      aria-label="FAA Airspace and LAANC Panel"
      className={`rounded-xl border-2 ${verdictStyle.border} ${verdictStyle.bg} overflow-hidden`}
    >
      {/* Always-visible Verdict Banner Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-3">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="flex-1 min-w-0 min-h-[44px] flex items-center gap-2.5 text-left"
        >
          {verdictStyle.icon}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-bold tracking-wide uppercase ${verdictStyle.badge}`}
              >
                {airspace ? `${airspace.verdict} · ${airspace.surfaceClass}` : 'FAA AIRSPACE'}
              </span>
              {airspace?.laancCeilingFt !== null && airspace?.laancCeilingFt !== undefined && (
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-white/90 border border-slate-300 text-xs font-bold text-slate-900">
                  LAANC {airspace.laancCeilingFt}&apos; AGL
                </span>
              )}
            </div>
            <p className={`text-sm font-bold leading-snug mt-0.5 break-words ${verdictStyle.titleText}`}>
              {airspace
                ? airspace.verdictTitle
                : 'Tap Refresh to query live FAA Class, LAANC, SUA & NSUFR layers'}
            </p>
          </div>
          <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-white/80 border border-slate-300 text-slate-700 shrink-0">
            {expanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
          </span>
        </button>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={isLoadingAirspace}
          className="min-h-[44px] px-3 rounded-lg bg-[#0f1f38] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-800 disabled:opacity-60 shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${isLoadingAirspace ? 'animate-spin' : ''}`} />
          <span>{isLoadingAirspace ? 'Checking…' : 'Check FAA'}</span>
        </button>
      </div>

      {/* Expandable Details + LAANC Launcher */}
      {expanded && (
        <div className="border-t border-slate-300/80 bg-white p-3 space-y-3 text-sm text-slate-800">
          {/* Planned Altitude + Core Airspace Readouts */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="block">
              <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                Planned Altitude (ft AGL)
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={uas.plannedAglFt}
                onChange={(e) => handlePlannedAglChange(e.target.value)}
                placeholder="200"
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900 font-semibold text-base"
              />
            </label>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-xs font-bold text-slate-600 uppercase">Surface (0–400&apos;)</div>
              <div className="text-base font-bold text-slate-900 mt-0.5">
                {airspace ? airspace.surfaceClass : 'Not checked'}
              </div>
              <div className="text-xs text-slate-600">
                {airspace
                  ? airspace.laancRequired
                    ? `LAANC Ceiling: ${airspace.laancCeilingFt !== null ? `${airspace.laancCeilingFt}' AGL` : 'Check COA'}`
                    : 'No LAANC needed'
                  : 'Requires GPS or shared pin'}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-xs font-bold text-slate-600 uppercase">Nearest Airport (5 NM)</div>
              <div className="text-sm font-bold text-slate-900 mt-0.5 break-words">
                {airspace && (airspace.nearestAirportIcao || airspace.nearestAirportName)
                  ? [airspace.nearestAirportIcao, airspace.nearestAirportName]
                      .filter(Boolean)
                      .join(' · ')
                  : 'None within 5 NM'}
              </div>
              {airspace?.nearestAirportDistNm !== null &&
                airspace?.nearestAirportDistNm !== undefined && (
                  <div className="text-xs text-slate-600">
                    {airspace.nearestAirportDistNm} NM @ {airspace.nearestAirportBearingDeg ?? 0}°
                  </div>
                )}
            </div>
          </div>

          {/* Controlling Airport Info */}
          {airspace && (airspace.controllingAirportIcao || airspace.controllingAirportName) && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <span className="font-bold text-slate-900">Controlling Facility: </span>
              {[airspace.controllingAirportIcao, airspace.controllingAirportName]
                .filter(Boolean)
                .join(' — ')}
              {airspace.laancEnabled ? ' (LAANC Enabled)' : ' (Manual / DroneZone)'}
            </div>
          )}

          {/* NSUFR Alerts */}
          {airspace && airspace.nsufrAlerts.length > 0 && (
            <div className="rounded-lg border-2 border-red-500 bg-red-50 p-2.5">
              <div className="text-xs font-extrabold text-red-800 uppercase">
                NSUFR / National Security UAS Restriction
              </div>
              <ul className="mt-1 list-disc list-inside text-xs text-red-900 space-y-0.5">
                {airspace.nsufrAlerts.map((alert) => (
                  <li key={alert}>{alert}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Special Use Airspace Alerts */}
          {airspace && airspace.specialUseAlerts.length > 0 && (
            <div className="rounded-lg border border-amber-400 bg-amber-50 p-2.5">
              <div className="text-xs font-extrabold text-amber-900 uppercase">
                Special Use Airspace (SUA)
              </div>
              <ul className="mt-1 list-disc list-inside text-xs text-amber-950 space-y-0.5">
                {airspace.specialUseAlerts.map((alert) => (
                  <li key={alert}>{alert}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Overlying Shelves (Informational — does not override surface Class G) */}
          {airspace && airspace.overlyingShelves.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <div className="text-xs font-bold text-slate-700 uppercase">
                Overlying Shelves (Above Surface 0–400&apos; AGL)
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {airspace.overlyingShelves.map((shelf, idx) => (
                  <span
                    key={`${shelf.cls}-${shelf.name}-${idx}`}
                    className="inline-flex items-center px-2 py-1 rounded bg-white border border-slate-300 text-xs text-slate-800"
                  >
                    Class {shelf.cls} · Floor {shelf.lowerVal ?? '?'} {shelf.lowerCode || 'MSL'}
                    {shelf.upperVal !== null ? `–${shelf.upperVal}` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Apply LAANC Auth # */}
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={authDraft}
              onChange={(e) => setAuthDraft(e.target.value)}
              placeholder="Enter LAANC / COA Auth # (optional)"
              aria-label="LAANC Authorization Number"
              className="flex-1 min-w-0 min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm text-slate-900"
            />
            <button
              type="button"
              onClick={handleApplyAuthRef}
              disabled={!authDraft.trim()}
              className="min-h-[44px] px-3.5 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-40 shrink-0"
            >
              Apply LAANC Auth #
            </button>
          </div>

          {/* 1-Tap Copy + External LAANC / FAA Links */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={handleCopyLaanc}
              className="w-full min-h-[44px] px-3 rounded-lg border-2 border-[#0f1f38] bg-white text-[#0f1f38] font-bold text-sm inline-flex items-center justify-center gap-2 hover:bg-slate-50"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? 'Copied LAANC Flight Data' : 'Copy LAANC Flight Data'}</span>
            </button>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <a
                href={LAANC_LINKS.aloft}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-2.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-900 text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <span>Aloft LAANC</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
              <a
                href={LAANC_LINKS.autopylot}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-2.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-900 text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <span>AutoPylot</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
              <a
                href={LAANC_LINKS.dronezone}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-2.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-900 text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <span>FAA DroneZone</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
              <a
                href={LAANC_LINKS.tfrs}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-2.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-900 text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <span>FAA TFRs</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            </div>
          </div>

          {airspace && (
            <p className="text-[11px] text-slate-500">
              Coords: {airspace.lat.toFixed(5)}, {airspace.lon.toFixed(5)} · Advisory data from
              FAA ADDS/UDDS ArcGIS FeatureServers — always verify active TFRs &amp; NOTAMs before
              launch.
            </p>
          )}
        </div>
      )}
    </section>
  );
};

export default AirspaceDrawer;
