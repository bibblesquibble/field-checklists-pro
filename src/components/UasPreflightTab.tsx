import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  CheckCheck,
  CheckCircle2,
  CloudSun,
  Compass,
  FileDown,
  MapPin,
  MoonStar,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  AIRCRAFT_OPTIONS,
  FLIGHT_MODE_OPTIONS,
  PURPOSE_OPTIONS,
  applyDroneModelDefaults,
  evaluateWeatherGoNoGo,
} from '../data/uasDefaults';
import { formatUasWeatherFields } from '../services/locationWeather';
import { generateUasPreflightPdf } from '../services/pdfGenerator';
import { useChecklistStore } from '../store/useChecklistStore';
import {
  buildUasFilename,
  type AircraftOption,
  type DroneCheckStatus,
  type FlightModeOption,
  type MissionPurposeOption,
  type UasChecklistRow,
} from '../types/fieldChecklists';
import { AirspaceDrawer } from './AirspaceDrawer';

const NOTES_SOFT_LIMIT = 260;

export const UasPreflightTab: React.FC = () => {
  const {
    uas,
    profile,
    device,
    isLocating,
    isLoadingWeather,
    isLoadingAirspace,
    updateUas,
    updateProfile,
    rememberRecentValue,
    saveCurrentUas,
    resetUas,
    refreshDeviceLocation,
    refreshWeather,
    setStatusBanner,
  } = useChecklistStore();

  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [forceCustomObserver, setForceCustomObserver] = useState(false);

  const previewFilename = useMemo(
    () => buildUasFilename(uas, profile),
    [uas, profile],
  );

  const preStartRows = useMemo(
    () => uas.rows.filter((row) => row.section === 'preStart'),
    [uas.rows],
  );
  const motorStartRows = useMemo(
    () => uas.rows.filter((row) => row.section === 'motorStart'),
    [uas.rows],
  );

  const summary = useMemo(() => {
    const total = uas.rows.length;
    const checked = uas.rows.filter(
      (r) => r.status === 'PASS' || r.status === 'NA',
    ).length;
    const stopRows = uas.rows.filter((r) => r.status === 'STOP');
    const pending = uas.rows.filter((r) => r.status === 'PENDING').length;
    const preChecked = preStartRows.filter(
      (r) => r.status === 'PASS' || r.status === 'NA',
    ).length;
    const motorChecked = motorStartRows.filter(
      (r) => r.status === 'PASS' || r.status === 'NA',
    ).length;
    return {
      total,
      checked,
      stopRows,
      pending,
      preChecked,
      motorChecked,
      allReady: total > 0 && checked === total && stopRows.length === 0,
    };
  }, [uas.rows, preStartRows, motorStartRows]);

  const weatherEval = useMemo(
    () => evaluateWeatherGoNoGo(device.weather),
    [device.weather],
  );

  const selectedFleetEntry = useMemo(
    () => profile.droneFleet.find((d) => d.name === uas.uasModel) ?? null,
    [profile.droneFleet, uas.uasModel],
  );

  const showLanyardHighlight =
    uas.uasModel === 'DJI M300 RTK' ||
    Boolean(selectedFleetEntry?.removablePayloadLanyard);

  const rosterNames = useMemo(
    () =>
      profile.crewRoster
        .map((m) => m.name.trim())
        .filter((name) => name.length > 0),
    [profile.crewRoster],
  );

  const observerInRoster =
    uas.observer.trim().length > 0 && rosterNames.includes(uas.observer.trim());
  const observerSelectValue = forceCustomObserver
    ? '__custom__'
    : observerInRoster
      ? uas.observer.trim()
      : uas.observer.trim().length > 0
        ? '__custom__'
        : '';

  const isRefreshingAll = isLocating || isLoadingWeather || isLoadingAirspace;

  const setRowStatus = (rowId: string, target: DroneCheckStatus) => {
    updateUas((prev) => ({
      ...prev,
      rows: prev.rows.map((row) => {
        if (row.id !== rowId) return row;
        const nextStatus: DroneCheckStatus =
          row.status === target ? 'PENDING' : target;
        return { ...row, status: nextStatus };
      }),
    }));
  };

  // Sets all PENDING rows to PASS; NEVER overrides STOP or NA!
  const handleCheckAllReady = () => {
    updateUas((prev) => ({
      ...prev,
      rows: prev.rows.map((row) =>
        row.status === 'PENDING' ? { ...row, status: 'PASS' } : row,
      ),
    }));
    setStatusBanner(
      summary.stopRows.length > 0
        ? 'Pending items checked ready. STOP items preserved — resolve before flight.'
        : 'All pending pre-flight items marked ready.',
    );
  };

  const handleAircraftChange = (nextModel: AircraftOption) => {
    updateUas((prev) =>
      applyDroneModelDefaults(prev, nextModel, profile.droneFleet),
    );
  };

  const handleRefreshAll = async () => {
    await refreshDeviceLocation({ fetchWeather: true, fetchAirspace: true });
  };

  const handleFillWeather = async () => {
    if (device.weather) {
      const formatted = formatUasWeatherFields(device.weather);
      updateUas((prev) => ({
        ...prev,
        weatherWind: formatted.weatherWind || prev.weatherWind,
        weatherTemp: formatted.weatherTemp || prev.weatherTemp,
        weatherPrecip: formatted.weatherPrecip || prev.weatherPrecip,
        weatherForecastLt15:
          formatted.weatherForecastLt15 || prev.weatherForecastLt15,
      }));
      setStatusBanner('Weather fields filled from live Open-Meteo snapshot.');
      return;
    }

    if (device.latitude !== null && device.longitude !== null) {
      const fetched = await refreshWeather(
        device.latitude,
        device.longitude,
        uas.date,
      );
      if (fetched) {
        const formatted = formatUasWeatherFields(fetched);
        updateUas((prev) => ({
          ...prev,
          weatherWind: formatted.weatherWind,
          weatherTemp: formatted.weatherTemp,
          weatherPrecip: formatted.weatherPrecip,
          weatherForecastLt15: formatted.weatherForecastLt15,
        }));
        setStatusBanner('Live weather fetched and filled into Item 2.');
      }
    } else {
      const ok = await refreshDeviceLocation({
        fetchWeather: true,
        fetchAirspace: false,
      });
      if (!ok) {
        setStatusBanner('Acquire GPS or share a location pin to fetch live weather.');
      }
    }
  };

  const handleSavePreFlight = () => {
    if (uas.jobNumber?.trim()) {
      rememberRecentValue('recentJobNumbers', uas.jobNumber);
    }
    saveCurrentUas();
  };

  const handleExportPdf = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      if (uas.jobNumber?.trim()) {
        rememberRecentValue('recentJobNumbers', uas.jobNumber);
      }
      const result = await generateUasPreflightPdf(
        uas,
        profile.template,
        profile,
      );
      setStatusBanner(
        `Exported ${result.filename} (${result.pageCount} page).`,
      );
    } catch (err) {
      setStatusBanner(
        err instanceof Error
          ? `PDF export failed: ${err.message}`
          : 'Unable to export Drone Pre-Flight PDF.',
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleResetChecklist = () => {
    setForceCustomObserver(false);
    resetUas();
  };

  const renderInlineSubFields = (row: UasChecklistRow) => {
    if (row.section !== 'preStart') return null;

    // Row 1a: Flight Plan reviewed/approved by
    if (row.no === '1a') {
      return (
        <div className="mt-2.5 pt-2.5 border-t border-slate-200">
          <label className="block">
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
              Plan reviewed / approved by
            </span>
            <input
              type="text"
              value={uas.planApprovedBy}
              onChange={(e) =>
                updateUas((prev) => ({ ...prev, planApprovedBy: e.target.value }))
              }
              placeholder="Flight Ops Manager / PIC name or initials"
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
            />
          </label>
        </div>
      );
    }

    // Row 1b: Live FAA Surface Class & LAANC badge
    if (row.no === '1b') {
      const airspace = device.airspace;
      const badgeTone = !airspace
        ? 'bg-slate-100 border-slate-300 text-slate-800'
        : airspace.verdict === 'RED'
          ? 'bg-red-100 border-red-400 text-red-900'
          : airspace.verdict === 'AMBER'
            ? 'bg-amber-100 border-amber-400 text-amber-950'
            : 'bg-emerald-100 border-emerald-400 text-emerald-950';

      return (
        <div className="mt-2.5 pt-2.5 border-t border-slate-200 flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold ${badgeTone}`}
          >
            <Compass className="w-4 h-4 shrink-0" />
            {airspace ? (
              <span>
                {airspace.surfaceClass} ·{' '}
                {airspace.laancRequired
                  ? airspace.laancCeilingFt !== null
                    ? `LAANC Ceiling ${airspace.laancCeilingFt}' AGL`
                    : 'LAANC / COA Required'
                  : 'No LAANC Required'}
              </span>
            ) : (
              <span>FAA Surface Airspace: Not checked yet</span>
            )}
          </span>

          {uas.airspaceAttachedNoted && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-900 text-xs font-bold">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>Airspace map noted attached</span>
            </span>
          )}
        </div>
      );
    }

    // Row 2: Weather Go/Caution/No-Go + §107.29 twilight strobe alert + 4 inputs + Fill Weather
    if (row.no === '2') {
      const pillClass =
        weatherEval.status === 'NOGO'
          ? 'bg-red-600 text-white'
          : weatherEval.status === 'CAUTION'
            ? 'bg-amber-600 text-white'
            : weatherEval.status === 'GO'
              ? 'bg-emerald-700 text-white'
              : 'bg-slate-600 text-white';

      const pillLabel =
        weatherEval.status === 'NOGO'
          ? 'WEATHER: NO-GO'
          : weatherEval.status === 'CAUTION'
            ? 'WEATHER: CAUTION'
            : weatherEval.status === 'GO'
              ? 'WEATHER: GO'
              : 'WEATHER: UNCHECKED';

      return (
        <div className="mt-2.5 pt-2.5 border-t border-slate-200 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-extrabold tracking-wide uppercase ${pillClass}`}
              >
                <CloudSun className="w-4 h-4 shrink-0" />
                <span>{pillLabel}</span>
              </span>
              {device.weather?.visibilityMi != null && (
                <span className="inline-flex items-center px-2 py-1 rounded bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-800">
                  Vis: {device.weather.visibilityMi} SM
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleFillWeather}
              disabled={isLoadingWeather || isLocating}
              className="min-h-[44px] px-3 rounded-lg bg-[#0f1f38] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#162c4e] disabled:opacity-60"
            >
              <CloudSun className="w-4 h-4 shrink-0" />
              <span>
                {isLoadingWeather ? 'Loading Weather…' : 'Fill Weather'}
              </span>
            </button>
          </div>

          {weatherEval.twilightAlert && (
            <div
              role="alert"
              className="rounded-lg border-2 border-amber-500 bg-amber-50 px-3 py-2 flex items-start gap-2 text-xs text-amber-950"
            >
              <MoonStar className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <span className="font-extrabold uppercase">
                  14 CFR §107.29 Civil Twilight / Night Strobe Alert:{' '}
                </span>
                <span>
                  3-statute-mile anti-collision strobe required after sunset /
                  before sunrise.
                  {device.weather?.sunsetLocal
                    ? ` Sunset: ${device.weather.sunsetLocal}.`
                    : ''}
                  {device.weather?.civilTwilightEndLocal
                    ? ` Civil twilight ends: ${device.weather.civilTwilightEndLocal}.`
                    : ''}
                </span>
              </div>
            </div>
          )}

          {weatherEval.status !== 'GO' &&
            weatherEval.status !== 'UNKNOWN' &&
            weatherEval.reasons.length > 0 && (
              <ul className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 list-disc list-inside space-y-0.5">
                {weatherEval.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block">
              <span className="block text-xs font-bold text-slate-700 mb-1">
                Wind
              </span>
              <input
                type="text"
                value={uas.weatherWind}
                onChange={(e) =>
                  updateUas((prev) => ({ ...prev, weatherWind: e.target.value }))
                }
                placeholder="e.g. 8 mph (G12)"
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-bold text-slate-700 mb-1">
                Temp
              </span>
              <input
                type="text"
                value={uas.weatherTemp}
                onChange={(e) =>
                  updateUas((prev) => ({ ...prev, weatherTemp: e.target.value }))
                }
                placeholder="e.g. 72°F"
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-bold text-slate-700 mb-1">
                Precip
              </span>
              <input
                type="text"
                value={uas.weatherPrecip}
                onChange={(e) =>
                  updateUas((prev) => ({
                    ...prev,
                    weatherPrecip: e.target.value,
                  }))
                }
                placeholder="e.g. 10% (Dry)"
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-bold text-slate-700 mb-1">
                &lt;15 mph 3-hr Forecast
              </span>
              <input
                type="text"
                value={uas.weatherForecastLt15}
                onChange={(e) =>
                  updateUas((prev) => ({
                    ...prev,
                    weatherForecastLt15: e.target.value,
                  }))
                }
                placeholder="e.g. 10 mph (<15 YES)"
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
              />
            </label>
          </div>
        </div>
      );
    }

    // Row 8: Prominent Remote ID badge
    if (row.no === '8') {
      const isExternal = uas.remoteIdMode === 'EXTERNAL_BEACON';
      return (
        <div className="mt-2.5 pt-2.5 border-t border-slate-200">
          {isExternal ? (
            <div className="rounded-lg border-2 border-amber-500 bg-amber-50 px-3 py-2 flex items-start gap-2 text-xs text-amber-950">
              <Radio className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <span className="font-extrabold uppercase">
                  External Dronetag Beacon Check:{' '}
                </span>
                <span>
                  {uas.uasModel} requires an external Remote ID broadcast module.
                  Verify charged, mounted securely, GPS locked &amp; transmitting.
                </span>
              </div>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-950">
              <Radio className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                Built-In Standard Remote ID ({uas.uasModel === 'Other' ? uas.uasModelOther || 'Custom Aircraft' : uas.uasModel})
              </span>
            </div>
          )}
        </div>
      );
    }

    // Row 9: Camera / Gimbal / Sensor — Approved by + backup lanyard reminder
    if (row.no === '9') {
      return (
        <div className="mt-2.5 pt-2.5 border-t border-slate-200 space-y-2">
          <div
            className={`rounded-lg px-3 py-2 text-xs flex items-start gap-2 border ${
              showLanyardHighlight
                ? 'border-amber-500 bg-amber-50 text-amber-950 font-semibold'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <AlertTriangle
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                showLanyardHighlight ? 'text-amber-700' : 'text-slate-500'
              }`}
            />
            <span>
              {showLanyardHighlight
                ? 'DJI M300 RTK Removable Payload Check: Verify backup safety lanyard is attached and complete lock-ring pressure & rotation test before flight.'
                : 'Confirm backup lanyard (if equipped) & gimbal lock/pressure/rotation test completed.'}
            </span>
          </div>

          <label className="block">
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
              Approved by
            </span>
            <input
              type="text"
              value={uas.sensorApprovedBy}
              onChange={(e) =>
                updateUas((prev) => ({
                  ...prev,
                  sensorApprovedBy: e.target.value,
                }))
              }
              placeholder="PIC / Sensor tech name or initials"
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
            />
          </label>
        </div>
      );
    }

    // Row 10: SUAS Status Lights — surface §107.29 twilight strobe reminder when active
    if (row.no === '10' && weatherEval.twilightAlert) {
      return (
        <div className="mt-2.5 pt-2.5 border-t border-slate-200">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-500 bg-amber-50 text-amber-950 text-xs font-bold">
            <MoonStar className="w-4 h-4 text-amber-700 shrink-0" />
            <span>Strobe ON required (14 CFR §107.29 civil twilight / night)</span>
          </span>
        </div>
      );
    }

    // Row 14: RTH Altitude (ft)
    if (row.no === '14') {
      return (
        <div className="mt-2.5 pt-2.5 border-t border-slate-200">
          <label className="block max-w-xs">
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
              RTH Altitude (ft AGL)
            </span>
            <input
              type="text"
              inputMode="numeric"
              value={uas.rthAltitudeFt}
              onChange={(e) =>
                updateUas((prev) => ({
                  ...prev,
                  rthAltitudeFt: e.target.value.replace(/[^\d]/g, '').slice(0, 4),
                }))
              }
              placeholder="250"
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900 font-semibold"
            />
          </label>
        </div>
      );
    }

    // Row 15: Flight Mode dropdown + custom input
    if (row.no === '15') {
      return (
        <div className="mt-2.5 pt-2.5 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className="block">
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
              Flight Mode / Control App
            </span>
            <select
              value={uas.flightMode}
              onChange={(e) => {
                const mode = e.target.value as FlightModeOption;
                updateUas((prev) => ({
                  ...prev,
                  flightMode: mode,
                  flightModeOther: mode === 'Other' ? prev.flightModeOther : '',
                }));
              }}
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900 font-medium"
            >
              {FLIGHT_MODE_OPTIONS.map((mode) => (
                <option key={mode} value={mode}>
                  {mode}
                </option>
              ))}
            </select>
          </label>

          {uas.flightMode === 'Other' && (
            <label className="block">
              <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                Custom Flight Mode
              </span>
              <input
                type="text"
                value={uas.flightModeOther}
                onChange={(e) =>
                  updateUas((prev) => ({
                    ...prev,
                    flightModeOther: e.target.value,
                  }))
                }
                placeholder="Specify control app / mode"
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
              />
            </label>
          )}
        </div>
      );
    }

    // Row 16: Dynamic launch pad radius badge
    if (row.no === '16') {
      const isFixedWing = uas.airframeType === 'FIXED_WING';
      return (
        <div className="mt-2.5 pt-2.5 border-t border-slate-200">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold ${
              isFixedWing
                ? 'border-blue-400 bg-blue-50 text-blue-950'
                : 'border-slate-300 bg-slate-100 text-slate-900'
            }`}
          >
            <MapPin className="w-4 h-4 shrink-0" />
            <span>
              {isFixedWing
                ? 'Clear for > 100 ft radius — Fixed Wing'
                : 'Clear for > 25 ft radius — Rotary Wing'}
            </span>
          </span>
        </div>
      );
    }

    return null;
  };

  const renderChecklistRow = (row: UasChecklistRow) => {
    const isPass = row.status === 'PASS';
    const isStop = row.status === 'STOP';
    const isNa = row.status === 'NA';

    const rowStyle = isStop
      ? 'border-red-500 bg-red-50/70'
      : isPass
        ? 'border-emerald-400 bg-emerald-50/40'
        : isNa
          ? 'border-slate-300 bg-slate-50'
          : 'border-slate-200 bg-white';

    return (
      <div
        key={row.id}
        data-row-id={row.id}
        className={`rounded-xl border-2 p-3 transition-colors ${rowStyle}`}
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1 flex items-start gap-2.5">
            <span
              className={`inline-flex items-center justify-center min-w-[34px] h-7 px-1.5 rounded-md text-xs font-extrabold shrink-0 ${
                isStop
                  ? 'bg-red-600 text-white'
                  : isPass
                    ? 'bg-emerald-700 text-white'
                    : isNa
                      ? 'bg-slate-600 text-white'
                      : 'bg-[#0f1f38] text-white'
              }`}
            >
              {row.no}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-slate-900 leading-snug break-words">
                {row.item}
              </div>
              <p className="text-xs text-slate-700 leading-relaxed mt-0.5 break-words">
                {row.acceptableCondition}
              </p>
            </div>
          </div>

          {/* >= 44px tap buttons: PASS, STOP, and optional N/A */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setRowStatus(row.id, 'PASS')}
              aria-pressed={isPass}
              aria-label={`Mark item ${row.no} ${row.item} passed`}
              className={`min-h-[44px] min-w-[52px] px-3 rounded-lg border-2 font-extrabold text-sm inline-flex items-center justify-center gap-1 ${
                isPass
                  ? 'border-emerald-700 bg-emerald-700 text-white shadow-sm'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-emerald-50 hover:border-emerald-500'
              }`}
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>✓</span>
            </button>

            <button
              type="button"
              onClick={() => setRowStatus(row.id, 'STOP')}
              aria-pressed={isStop}
              aria-label={`Mark item ${row.no} ${row.item} STOP`}
              className={`min-h-[44px] min-w-[60px] px-2.5 rounded-lg border-2 font-extrabold text-xs uppercase tracking-wide inline-flex items-center justify-center ${
                isStop
                  ? 'border-red-700 bg-red-600 text-white shadow-sm'
                  : 'border-slate-300 bg-white text-red-700 hover:bg-red-50 hover:border-red-500'
              }`}
            >
              STOP
            </button>

            {row.allowNa && (
              <button
                type="button"
                onClick={() => setRowStatus(row.id, 'NA')}
                aria-pressed={isNa}
                aria-label={`Mark item ${row.no} ${row.item} N/A`}
                className={`min-h-[44px] min-w-[52px] px-2.5 rounded-lg border-2 font-bold text-xs uppercase inline-flex items-center justify-center ${
                  isNa
                    ? 'border-slate-700 bg-slate-700 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                N/A
              </button>
            )}
          </div>
        </div>

        {renderInlineSubFields(row)}
      </div>
    );
  };

  const notesLength = uas.notes.length;
  const notesOverSoftLimit = notesLength > NOTES_SOFT_LIMIT;

  return (
    <div className="w-full space-y-4">
      {/* Header Block Card */}
      <section aria-label="UAS Pre-Flight Header" className="fcp-card p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
          <div>
            <h2 className="text-lg font-extrabold text-[#0f1f38] leading-tight">
              Pre-Flight Checklist
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Standalone 1-Page UAS Pre-Start &amp; Motor Start Checklist (24 items)
            </p>
          </div>
          {profile.template.uasFormCode.trim() && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-100 border border-slate-300 text-xs font-bold text-slate-700">
              {profile.template.uasFormCode.trim()}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Pilot in Command */}
          <label className="block min-w-0">
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
              Pilot in Command
            </span>
            <input
              type="text"
              value={uas.pilotInCommand}
              onChange={(e) =>
                updateUas((prev) => ({ ...prev, pilotInCommand: e.target.value }))
              }
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== profile.pilotBrieferName) {
                  updateProfile({ pilotBrieferName: v });
                }
              }}
              placeholder="PIC full name (remembered on device)"
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
            />
          </label>

          {/* FAA Reg. No */}
          <label className="block min-w-0">
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
              FAA Reg. No
            </span>
            <input
              type="text"
              value={uas.faaRegNo}
              onChange={(e) =>
                updateUas((prev) => ({ ...prev, faaRegNo: e.target.value }))
              }
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== profile.faaRegNo) {
                  updateProfile({ faaRegNo: v });
                }
              }}
              placeholder="FA3XXXXXX / Part 107 Cert #"
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
            />
          </label>

          {/* Date */}
          <label className="block min-w-0">
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
              Date
            </span>
            <input
              type="date"
              value={uas.date}
              onChange={(e) =>
                updateUas((prev) => ({ ...prev, date: e.target.value }))
              }
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
            />
          </label>

          {/* Observer (Crew Roster select + custom) */}
          <div className="min-w-0 space-y-1.5">
            <label className="block">
              <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                Observer (if applicable)
              </span>
              <select
                value={observerSelectValue}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__custom__') {
                    setForceCustomObserver(true);
                  } else {
                    setForceCustomObserver(false);
                    updateUas((prev) => ({ ...prev, observer: val }));
                    if (val) {
                      updateProfile({ defaultVoName: val });
                    }
                  }
                }}
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
              >
                <option value="">None / Solo PIC</option>
                {profile.crewRoster.map((member) => (
                  <option key={member.id} value={member.name}>
                    {member.name} ({member.role})
                  </option>
                ))}
                <option value="__custom__">Custom / Enter Manually…</option>
              </select>
            </label>

            {observerSelectValue === '__custom__' && (
              <input
                type="text"
                value={uas.observer}
                onChange={(e) =>
                  updateUas((prev) => ({ ...prev, observer: e.target.value }))
                }
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v) updateProfile({ defaultVoName: v });
                }}
                placeholder="Enter Visual Observer name"
                aria-label="Custom Observer Name"
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
              />
            )}
          </div>

          {/* UAS Model */}
          <div className="min-w-0 space-y-1.5">
            <label className="block">
              <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                UAS Model
              </span>
              <select
                value={uas.uasModel}
                onChange={(e) =>
                  handleAircraftChange(e.target.value as AircraftOption)
                }
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900 font-semibold"
              >
                {AIRCRAFT_OPTIONS.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </label>

            {uas.uasModel === 'Other' && (
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <input
                  type="text"
                  value={uas.uasModelOther}
                  onChange={(e) =>
                    updateUas((prev) => ({
                      ...prev,
                      uasModelOther: e.target.value,
                    }))
                  }
                  placeholder="Enter custom UAS aircraft model"
                  aria-label="Custom UAS Model"
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={uas.airframeType}
                    onChange={(e) =>
                      updateUas((prev) => ({
                        ...prev,
                        airframeType: e.target.value as 'ROTARY' | 'FIXED_WING',
                      }))
                    }
                    aria-label="Airframe Type"
                    className="w-full min-h-[44px] px-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm"
                  >
                    <option value="ROTARY">Rotary Wing</option>
                    <option value="FIXED_WING">Fixed Wing</option>
                  </select>
                  <select
                    value={uas.remoteIdMode}
                    onChange={(e) =>
                      updateUas((prev) => ({
                        ...prev,
                        remoteIdMode: e.target.value as
                          | 'BUILT_IN'
                          | 'EXTERNAL_BEACON',
                      }))
                    }
                    aria-label="Remote ID Type"
                    className="w-full min-h-[44px] px-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm"
                  >
                    <option value="BUILT_IN">Built-In RID</option>
                    <option value="EXTERNAL_BEACON">External Beacon</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Purpose of Flight */}
          <div className="min-w-0 space-y-1.5">
            <label className="block">
              <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                Purpose of Flight
              </span>
              <select
                value={uas.purposeOfFlight}
                onChange={(e) => {
                  const nextPurpose = e.target.value as MissionPurposeOption;
                  updateUas((prev) => ({
                    ...prev,
                    purposeOfFlight: nextPurpose,
                    purposeOther:
                      nextPurpose === 'Other' ? prev.purposeOther : '',
                  }));
                }}
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
              >
                {PURPOSE_OPTIONS.map((purpose) => (
                  <option key={purpose} value={purpose}>
                    {purpose}
                  </option>
                ))}
              </select>
            </label>

            {uas.purposeOfFlight === 'Other' && (
              <input
                type="text"
                value={uas.purposeOther}
                onChange={(e) =>
                  updateUas((prev) => ({
                    ...prev,
                    purposeOther: e.target.value,
                  }))
                }
                placeholder="Specify mission purpose"
                aria-label="Custom Purpose of Flight"
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
              />
            )}
          </div>

          {/* Job # (File Name) */}
          <label className="block min-w-0">
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
              Job #
            </span>
            <input
              type="text"
              list="uas-recent-job-numbers"
              value={uas.jobNumber ?? ''}
              onChange={(e) =>
                updateUas((prev) => ({ ...prev, jobNumber: e.target.value }))
              }
              onBlur={(e) =>
                rememberRecentValue('recentJobNumbers', e.target.value)
              }
              placeholder="e.g. 2600357.430"
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900 font-medium"
            />
            <datalist id="uas-recent-job-numbers">
              {(profile.recentJobNumbers ?? []).map((jobNum) => (
                <option key={jobNum} value={jobNum} />
              ))}
            </datalist>
          </label>

          {/* Project No/Desc */}
          <label className="block min-w-0">
            <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
              Project No/Desc
            </span>
            <input
              type="text"
              list="uas-recent-projects"
              value={uas.projectNoDesc}
              onChange={(e) =>
                updateUas((prev) => ({ ...prev, projectNoDesc: e.target.value }))
              }
              onBlur={(e) =>
                rememberRecentValue('recentProjects', e.target.value)
              }
              placeholder="Project number and description"
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
            />
            <datalist id="uas-recent-projects">
              {profile.recentProjects.map((proj) => (
                <option key={proj} value={proj} />
              ))}
            </datalist>
          </label>

          {/* Location/Time + 1-tap Refresh GPS + Weather + Airspace + Airspace map attached */}
          <div className="min-w-0 sm:col-span-2 space-y-2">
            <label className="block">
              <span className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                Location/Time
              </span>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={uas.locationTime}
                  onChange={(e) =>
                    updateUas((prev) => ({
                      ...prev,
                      locationTime: e.target.value,
                    }))
                  }
                  placeholder="Site address or coordinates — local time"
                  className="flex-1 min-w-0 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
                />
                <button
                  type="button"
                  onClick={handleRefreshAll}
                  disabled={isRefreshingAll}
                  className="min-h-[44px] px-3.5 rounded-lg bg-[#0f1f38] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-[#162c4e] disabled:opacity-60 shrink-0"
                >
                  <RefreshCw
                    className={`w-4 h-4 shrink-0 ${isRefreshingAll ? 'animate-spin' : ''}`}
                  />
                  <span>
                    {isRefreshingAll
                      ? 'Refreshing…'
                      : 'Refresh GPS + Weather + Airspace'}
                  </span>
                </button>
              </div>
            </label>

            <label className="min-h-[44px] inline-flex items-center gap-2.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={uas.airspaceAttachedNoted}
                onChange={(e) =>
                  updateUas((prev) => ({
                    ...prev,
                    airspaceAttachedNoted: e.target.checked,
                  }))
                }
                className="w-5 h-5 accent-[#0f1f38] shrink-0"
              />
              <span className="text-sm font-semibold text-slate-800">
                &lt;&lt;Airspace map noted attached&gt;&gt;
              </span>
            </label>
          </div>
        </div>
      </section>

      {/* Live FAA Airspace Verdict Banner + Expandable Drawer directly above Restricted Airspace Box */}
      <AirspaceDrawer />

      {/* Restricted Airspace Box */}
      <section
        aria-label="Restricted Airspace Authorization"
        className="fcp-card p-3.5 sm:p-4 space-y-3"
      >
        <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#0f1f38]">
          Restricted Airspace Authorization
        </h3>

        <label className="block">
          <span className="block text-xs font-bold text-slate-700 mb-1">
            Authorization for flight in restricted airspace (otherwise NA)
          </span>
          <input
            type="text"
            value={uas.restrictedAirspaceAuth}
            onChange={(e) =>
              updateUas((prev) => ({
                ...prev,
                restrictedAirspaceAuth: e.target.value,
              }))
            }
            placeholder="NA or LAANC / COA Authorization #"
            className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900 font-medium"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-xs font-bold text-slate-700 mb-1">
              Authorized by:
            </span>
            <input
              type="text"
              value={uas.restrictedAuthorizedBy}
              onChange={(e) =>
                updateUas((prev) => ({
                  ...prev,
                  restrictedAuthorizedBy: e.target.value,
                }))
              }
              placeholder="Approving authority / FAA LAANC"
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-bold text-slate-700 mb-1">
              Title:
            </span>
            <input
              type="text"
              value={uas.restrictedAuthorizedTitle}
              onChange={(e) =>
                updateUas((prev) => ({
                  ...prev,
                  restrictedAuthorizedTitle: e.target.value,
                }))
              }
              placeholder="Title / Facility"
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-slate-900"
            />
          </label>
        </div>
      </section>

      {/* Progress Summary Pill + Check All Ready Helper */}
      <div className="fcp-card p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold ${
              summary.stopRows.length > 0
                ? 'bg-red-100 text-red-900 border border-red-400'
                : summary.allReady
                  ? 'bg-emerald-100 text-emerald-900 border border-emerald-400'
                  : 'bg-slate-100 text-slate-900 border border-slate-300'
            }`}
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              {summary.checked} / {summary.total} Checked
            </span>
          </span>

          <span className="text-xs font-semibold text-slate-600">
            Pre-Start {summary.preChecked}/{preStartRows.length} · Motor Start{' '}
            {summary.motorChecked}/{motorStartRows.length}
          </span>

          {summary.stopRows.length > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-600 text-white text-xs font-extrabold">
              <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
              <span>{summary.stopRows.length} STOP</span>
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleCheckAllReady}
          disabled={summary.pending === 0}
          className="min-h-[44px] px-3.5 rounded-lg border-2 border-[#0f1f38] bg-white text-[#0f1f38] text-xs font-extrabold inline-flex items-center gap-1.5 hover:bg-slate-50 disabled:opacity-40"
        >
          <CheckCheck className="w-4 h-4 shrink-0" />
          <span>Check All Ready</span>
        </button>
      </div>

      {/* PRE-START CHECKLIST (Exact 18 rows: 1a, 1b, 2..17) */}
      <section aria-label="Pre-Start Checklist" className="fcp-card overflow-hidden">
        <div className="bg-[#0f1f38] text-white px-4 py-3">
          <h3 className="text-sm font-extrabold uppercase tracking-wide">
            Pre-Start Checklist (1a, 1b, 2–17)
          </h3>
          <p className="text-xs text-slate-200 mt-0.5">
            Complete ALL checklist items in the order presented. If you cannot
            check off an item, STOP and correct the problem before continuing.
          </p>
        </div>
        <div className="p-3 space-y-2.5">
          {preStartRows.map((row) => renderChecklistRow(row))}
        </div>
      </section>

      {/* MOTOR START / FLIGHT CHECKLIST (Exact 6 rows: 1..6) */}
      <section
        aria-label="Motor Start and Flight Checklist"
        className="fcp-card overflow-hidden"
      >
        <div className="bg-[#0f1f38] text-white px-4 py-3">
          <h3 className="text-sm font-extrabold uppercase tracking-wide">
            Motor Start / Flight Checklist (1–6)
          </h3>
          <p className="text-xs text-slate-200 mt-0.5">
            Verify motor start, home point, hover/gimbal response, telemetry,
            air traffic, and ground obstructions.
          </p>
        </div>
        <div className="p-3 space-y-2.5">
          {motorStartRows.map((row) => renderChecklistRow(row))}
        </div>
      </section>

      {/* Bottom Readiness Banner */}
      <div
        role="status"
        className={`rounded-xl border-2 px-4 py-3.5 text-center space-y-1 ${
          summary.stopRows.length > 0
            ? 'border-red-700 bg-red-600 text-white'
            : summary.allReady
              ? 'border-emerald-800 bg-emerald-700 text-white'
              : 'border-slate-300 bg-slate-100 text-slate-800'
        }`}
      >
        <div className="flex items-center justify-center gap-2 text-sm sm:text-base font-extrabold tracking-wide uppercase">
          {summary.stopRows.length > 0 ? (
            <ShieldAlert className="w-5 h-5 shrink-0" />
          ) : summary.allReady ? (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0 text-slate-600" />
          )}
          <span>
            IF ALL ITEMS HAVE BEEN CHECKED OR ADDRESSED, PROCEED WITH FLIGHT
          </span>
        </div>
        {summary.stopRows.length > 0 ? (
          <p className="text-xs font-bold text-red-100">
            HOLD FLIGHT — Resolve STOP item(s):{' '}
            {summary.stopRows.map((r) => r.no).join(', ')}
          </p>
        ) : summary.allReady ? (
          <p className="text-xs font-semibold text-emerald-100">
            All 24 checklist items addressed with 0 STOP conditions.
          </p>
        ) : (
          <p className="text-xs font-medium text-slate-600">
            {summary.pending} checklist item(s) still pending review.
          </p>
        )}
      </div>

      {/* Compact Notes Card with Live 1-Page Fit Counter */}
      <section aria-label="Pre-Flight Notes" className="fcp-card p-3.5 sm:p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="uas-notes-textarea"
            className="text-xs font-extrabold uppercase tracking-wide text-[#0f1f38]"
          >
            Notes:
          </label>
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-bold ${
              notesOverSoftLimit
                ? 'bg-amber-100 text-amber-950 border border-amber-400'
                : 'bg-slate-100 text-slate-700 border border-slate-300'
            }`}
          >
            {notesLength} / {NOTES_SOFT_LIMIT} chars (1-Page PDF Fit)
          </span>
        </div>

        <textarea
          id="uas-notes-textarea"
          rows={3}
          value={uas.notes}
          onChange={(e) =>
            updateUas((prev) => ({ ...prev, notes: e.target.value }))
          }
          placeholder="Optional mission notes, site contacts, battery notes, or airspace remarks..."
          className="w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 leading-snug"
        />

        {notesOverSoftLimit && (
          <p className="text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-2.5 py-1.5">
            Over ~{NOTES_SOFT_LIMIT} characters: the 1-Page Drone PDF cleanly
            clamps Notes to 3–4 lines with &ldquo;...&rdquo; so the exported
            checklist stays strictly 1 page.
          </p>
        )}
      </section>

      {/* Bottom Action Bar */}
      <div className="fcp-card p-3 space-y-2.5">
        <div
          data-testid="uas-filename-preview"
          title={previewFilename}
          className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 min-w-0"
        >
          <span className="font-bold text-slate-600 shrink-0">Save as:</span>
          <span className="font-mono font-semibold text-[#0f1f38] truncate min-w-0">
            {previewFilename}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <button
            type="button"
            onClick={handleSavePreFlight}
            className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0f1f38] text-white font-bold text-sm inline-flex items-center justify-center gap-2 hover:bg-[#162c4e]"
          >
            <Save className="w-4 h-4 shrink-0" />
            <span>Save Pre-Flight</span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExportingPdf}
            className="flex-1 min-h-[48px] px-4 rounded-xl bg-emerald-700 text-white font-bold text-sm inline-flex items-center justify-center gap-2 hover:bg-emerald-800 disabled:opacity-60"
          >
            <FileDown className="w-4 h-4 shrink-0" />
            <span>
              {isExportingPdf ? 'Exporting PDF…' : 'Export 1-Page Drone PDF'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleResetChecklist}
            className="sm:w-auto min-h-[48px] px-4 rounded-xl border-2 border-slate-300 bg-white text-slate-800 font-bold text-sm inline-flex items-center justify-center gap-2 hover:bg-slate-50"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>New / Reset Checklist</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default UasPreflightTab;
