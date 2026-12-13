import { useEffect, useState, useMemo } from 'react';
import {
  MapPin,
  Users,
  AlertTriangle,
  CheckCircle2,
  HeartHandshake,
  SlidersHorizontal,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { dataService } from '../../services/dataService';
import { calculateDistanceKm, isValidCoordinates } from '../../utils/formatters';
import { FoodBridgeMap } from '../map/FoodBridgeMap';

export function CommunityCareMatcher({
  providerLat,
  providerLng,
  servingsEstimate,
  selectedAllocations,
  onChangeAllocations,
}) {
  const { t } = useLanguage();
  const [reports, setReports] = useState([]);
  const [photoUrls, setPhotoUrls] = useState({});
  const [radiusKm, setRadiusKm] = useState('10');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const rows = await dataService.listCommunityReports({ status: 'all' });
        if (!active) return;
        const eligible = rows.filter((r) => r.status === 'active');
        setReports(eligible);

        const entries = await Promise.all(
          eligible.map(async (r) => {
            if (!r.photo_path) return [r.id, null];
            const url = await dataService.getCommunityReportPhotoUrl(r.photo_path);
            return [r.id, url];
          })
        );
        if (active) setPhotoUrls(Object.fromEntries(entries));
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const matchedReports = useMemo(() => {
    const hasOrigin = isValidCoordinates(providerLat, providerLng);
    return reports
      .map((r) => ({
        ...r,
        _distanceKm: hasOrigin
          ? calculateDistanceKm(providerLat, providerLng, r.latitude, r.longitude)
          : null,
      }))
      .filter((r) => {
        if (radiusKm === 'all' || !hasOrigin) return true;
        return r._distanceKm !== null && r._distanceKm <= Number(radiusKm);
      })
      .sort((a, b) => (a._distanceKm ?? 9999) - (b._distanceKm ?? 9999));
  }, [reports, providerLat, providerLng, radiusKm]);

  const selectedMap = useMemo(() => {
    const map = new Map();
    for (const item of selectedAllocations || []) {
      map.set(item.community_report_id, item.allocated_quantity);
    }
    return map;
  }, [selectedAllocations]);

  const toggleReport = (report) => {
    if (selectedMap.has(report.id)) {
      onChangeAllocations(
        (selectedAllocations || []).filter((a) => a.community_report_id !== report.id)
      );
    } else {
      const defaultQty = Math.max(1, Number(report.people_count || 1));
      onChangeAllocations([
        ...(selectedAllocations || []),
        {
          community_report_id: report.id,
          allocated_quantity: defaultQty,
        },
      ]);
    }
  };

  const updateReportQuantity = (reportId, qty) => {
    const num = Math.max(1, Number(qty) || 1);
    onChangeAllocations(
      (selectedAllocations || []).map((a) =>
        a.community_report_id === reportId ? { ...a, allocated_quantity: num } : a
      )
    );
  };

  const totalBeneficiaries = useMemo(() => {
    return matchedReports
      .filter((r) => selectedMap.has(r.id))
      .reduce((sum, r) => sum + Number(r.people_count || 1), 0);
  }, [matchedReports, selectedMap]);

  const totalAllocated = useMemo(() => {
    return (selectedAllocations || []).reduce(
      (sum, a) => sum + Number(a.allocated_quantity || 0),
      0
    );
  }, [selectedAllocations]);

  const servingsTotal = Number(servingsEstimate || 0);
  const insufficientForBeneficiaries =
    totalBeneficiaries > 0 && servingsTotal < totalBeneficiaries;
  const exceedsBatchServings = totalAllocated > servingsTotal;

  const mapListings = useMemo(() => {
    return matchedReports.map((r) => ({
      id: r.id,
      title: `${r.report_code || 'Report'} (${r.people_count || '?'} ${t('community.peopleUnit')})`,
      pickup_address: r.address,
      latitude: r.latitude,
      longitude: r.longitude,
      expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
      servings_estimate: r.people_count || 1,
      _distanceKm: r._distanceKm,
    }));
  }, [matchedReports, t]);

  return (
    <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 dark:border-emerald-800/60 dark:bg-emerald-950/20">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-charcoal dark:text-white">
            <HeartHandshake className="h-4 w-4 text-forest-600" />
            {t('community.matcherTitle')}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {t('community.matcherSubtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t('community.radiusLabel')}
          </label>
          <select
            value={radiusKm}
            onChange={(e) => setRadiusKm(e.target.value)}
            className="input-field w-28 py-1.5 text-xs"
          >
            <option value="2">2 km</option>
            <option value="5">5 km</option>
            <option value="10">10 km</option>
            <option value="25">25 km</option>
            <option value="all">{t('community.allRadius')}</option>
          </select>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-3 gap-2 rounded-xl bg-white p-3 text-center shadow-sm dark:bg-slate-900/70">
        <div>
          <p className="text-[11px] font-semibold text-slate-500">{t('community.selectedReports')}</p>
          <p className="text-base font-extrabold text-charcoal dark:text-white">
            {(selectedAllocations || []).length}
          </p>
        </div>
        <div>
          <p className="text-[11px] font-semibold text-slate-500">{t('community.totalBeneficiaries')}</p>
          <p className="text-base font-extrabold text-forest-700 dark:text-forest-400">
            {totalBeneficiaries}
          </p>
        </div>
        <div>
          <p className="text-[11px] font-semibold text-slate-500">{t('community.allocatedVsTotal')}</p>
          <p
            className={`text-base font-extrabold ${
              exceedsBatchServings ? 'text-rose-600' : 'text-charcoal dark:text-white'
            }`}
          >
            {totalAllocated} / {servingsTotal}
          </p>
        </div>
      </div>

      {(insufficientForBeneficiaries || exceedsBatchServings) && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            {exceedsBatchServings
              ? t('community.exceedsServingsWarning', {
                  allocated: totalAllocated,
                  available: servingsTotal,
                })
              : t('community.insufficientServingsWarning', {
                  beneficiaries: totalBeneficiaries,
                  available: servingsTotal,
                })}
          </div>
        </div>
      )}

      {/* Map of Eligible Reports */}
      {matchedReports.length > 0 && (
        <FoodBridgeMap
          mode="browse"
          listings={mapListings}
          referenceLocation={
            isValidCoordinates(providerLat, providerLng)
              ? {
                  latitude: Number(providerLat),
                  longitude: Number(providerLng),
                  label: t('community.providerPickupPin'),
                }
              : null
          }
          radiusKm={radiusKm === 'all' ? null : Number(radiusKm)}
          height="h-56"
        />
      )}

      {/* Selectable Report Cards */}
      {loading ? (
        <p className="py-4 text-center text-xs text-slate-500">{t('community.loadingReports')}</p>
      ) : matchedReports.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-white/70 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/40">
          {t('community.noReportsInRadius')}
        </p>
      ) : (
        <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
          {matchedReports.map((report) => {
            const isSelected = selectedMap.has(report.id);
            const allocQty = selectedMap.get(report.id) || 1;
            const photoUrl = photoUrls[report.id];

            return (
              <div
                key={report.id}
                className={`flex flex-col gap-3 rounded-xl border p-3 transition sm:flex-row sm:items-center ${
                  isSelected
                    ? 'border-forest-600 bg-white ring-1 ring-forest-600 dark:bg-slate-900'
                    : 'border-slate-200 bg-white/80 hover:border-forest-300 dark:border-slate-700 dark:bg-slate-900/50'
                }`}
              >
                <div className="flex items-start gap-3 flex-1">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleReport(report)}
                    className="mt-1 h-4 w-4 accent-forest-600"
                  />
                  {photoUrl && (
                    <img
                      src={photoUrl}
                      alt={report.report_code || 'Report'}
                      className="h-14 w-14 shrink-0 rounded-lg object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-charcoal px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {report.report_code || report.id.slice(0, 8)}
                      </span>
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 capitalize">
                        {t(`community.statuses.${report.status}`)}
                      </span>
                      {report._distanceKm !== null && (
                        <span className="text-[11px] font-bold text-forest-700 dark:text-forest-400">
                          {report._distanceKm} km
                        </span>
                      )}
                    </div>
                    <p className="flex items-center gap-1 text-xs font-medium text-charcoal dark:text-slate-200">
                      <MapPin className="h-3 w-3 shrink-0 text-forest-600" />
                      <span className="truncate">{report.address}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        <Users className="h-3 w-3" />
                        {report.people_count || '—'} {t('community.peopleUnit')}
                      </span>
                      <span>{(report.assistance_types || []).join(', ')}</span>
                    </div>
                  </div>
                </div>

                {isSelected && (
                  <div className="flex items-center gap-2 border-t border-slate-100 pt-2 sm:border-t-0 sm:pt-0 dark:border-slate-800">
                    <CheckCircle2 className="h-4 w-4 text-forest-600 shrink-0" />
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      {t('community.allocateServings')}:
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={allocQty}
                      onChange={(e) => updateReportQuantity(report.id, e.target.value)}
                      className="input-field w-20 py-1 text-xs"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
