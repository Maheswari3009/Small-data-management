import React, { useState, useEffect, useCallback } from 'react';
import {
  ShoppingCart, Search, Users, IndianRupee, TrendingUp,
  Calendar, Clock, Plus
} from 'lucide-react';
import { getTodayISTInput } from '../../utils/datetime';
import { useLanguage } from '../../context/LanguageContext';

const SalesTab = ({
  activeBranchId,
  activeBranchName,
  workers = [],
  products = [],
  onSaleRecorded,
  onSpeakSale,
  showToast
}) => {
  const { t, tUnit, tError, formatDateTime, formatCurrency, formatNumber } = useLanguage();
  const [scope, setScope] = useState('today'); // 'today' | 'date' | 'range' | 'month' | 'all'
  const [selectedDate, setSelectedDate] = useState(getTodayISTInput());
  const [startDate, setStartDate] = useState(getTodayISTInput());
  const [endDate, setEndDate] = useState(getTodayISTInput());
  const [workerFilter, setWorkerFilter] = useState('all');
  const [allBranches, setAllBranches] = useState(false);
  const [search, setSearch] = useState('');

  const [loading, setLoading] = useState(false);
  const [data, setData] = useState({
    sales: [],
    worker_totals: [],
    overall: { total_transactions: 0, total_units: 0, total_sales: 0, total_profit: 0 }
  });

  // Owner quick sale recorder
  const [saleProductId, setSaleProductId] = useState('');
  const [saleQty, setSaleQty] = useState(1);
  const [recording, setRecording] = useState(false);

  const fetchSalesRecords = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (allBranches) {
        params.set('all_branches', 'true');
      } else if (activeBranchId) {
        params.set('branch_id', String(activeBranchId));
      }
      if (workerFilter !== 'all') params.set('worker_id', workerFilter);
      if (search.trim()) params.set('search', search.trim());

      if (scope === 'today') {
        params.set('scope', 'today');
      } else if (scope === 'month') {
        params.set('scope', 'month');
      } else if (scope === 'all') {
        params.set('scope', 'all');
      } else if (scope === 'date' && selectedDate) {
        params.set('date', selectedDate);
      } else if (scope === 'range' && startDate && endDate) {
        params.set('start_date', startDate);
        params.set('end_date', endDate);
      }

      const res = await fetch(`/api/sales/records?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch (err) {
      console.error('Error loading sales records:', err);
    } finally {
      setLoading(false);
    }
  }, [activeBranchId, allBranches, workerFilter, scope, selectedDate, startDate, endDate, search]);

  useEffect(() => {
    const timer = setTimeout(fetchSalesRecords, 150);
    return () => clearTimeout(timer);
  }, [fetchSalesRecords]);

  const handleRecordOwnerSale = async (e) => {
    e.preventDefault();
    if (!saleProductId) return;
    setRecording(true);
    try {
      const res = await fetch('/api/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: parseInt(saleProductId, 10),
          quantity_sold: Math.max(1, parseInt(saleQty, 10) || 1)
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || t('sales.toastFailed'));

      showToast(t('sales.toastRecorded', {
        qty: json.data.quantity_sold,
        name: json.data.product_name,
        amount: formatCurrency(json.data.total_amount)
      }));
      if (onSpeakSale) {
        onSpeakSale({
          productName: json.data.product_name,
          quantity: json.data.quantity_sold,
          unit: json.data.unit,
          totalAmount: json.data.total_amount
        });
      }
      setSaleProductId('');
      setSaleQty(1);
      fetchSalesRecords();
      if (onSaleRecorded) onSaleRecorded(json.data);
    } catch (err) {
      showToast(tError(err.message, 'sales.toastFailed'), 'error');
    } finally {
      setRecording(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Quick Record Sale (Owner) */}
      <div className="glass-panel p-5 rounded-2xl">
        <h3 className="text-sm font-bold text-white flex items-center gap-2 mb-3">
          <Plus className="w-4 h-4 text-emerald-400" />
          {t('sales.quickRecordTitle', { branch: activeBranchName || t('app.activeBranch') })}
        </h3>
        <form onSubmit={handleRecordOwnerSale} className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
          <select
            value={saleProductId}
            onChange={(e) => setSaleProductId(e.target.value)}
            className="sm:col-span-6 bg-slate-900 border border-slate-700 rounded-xl py-2.5 px-3 text-white"
          >
            <option value="">{t('sales.selectProductPlaceholder')}</option>
            {products.map(p => (
              <option key={p.id} value={p.id} disabled={p.quantity_in_stock <= 0}>
                {p.name} — {formatCurrency(p.selling_price)} ({t('worker.qtyLeftOption', { qty: p.quantity_in_stock, unit: tUnit(p.unit) })})
              </option>
            ))}
          </select>
          <input
            type="number"
            min="1"
            value={saleQty}
            onChange={(e) => setSaleQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
            className="sm:col-span-3 bg-slate-900 border border-slate-700 rounded-xl py-2.5 px-3 text-white font-bold"
            placeholder={t('sales.quantityPlaceholder')}
          />
          <button
            type="submit"
            disabled={recording || !saleProductId}
            className="sm:col-span-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 px-4 rounded-xl cursor-pointer disabled:opacity-50"
          >
            {recording ? t('common.recording') : t('sales.recordSaleBtn')}
          </button>
        </form>
      </div>

      {/* Overall Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-card p-5 rounded-2xl">
          <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold flex items-center gap-1.5">
            <IndianRupee className="w-3.5 h-3.5 text-emerald-400" /> {t('sales.totalSales')}
          </span>
          <p className="text-2xl font-bold text-white mt-1 font-mono">{formatCurrency(data.overall.total_sales)}</p>
        </div>
        <div className="glass-card p-5 rounded-2xl">
          <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-indigo-400" /> {t('sales.totalProfit')}
          </span>
          <p className="text-2xl font-bold text-emerald-400 mt-1 font-mono">{formatCurrency(data.overall.total_profit)}</p>
        </div>
        <div className="glass-card p-5 rounded-2xl">
          <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold flex items-center gap-1.5">
            <ShoppingCart className="w-3.5 h-3.5 text-purple-400" /> {t('sales.unitsSold')}
          </span>
          <p className="text-2xl font-bold text-white mt-1">{formatNumber(data.overall.total_units)}</p>
        </div>
        <div className="glass-card p-5 rounded-2xl">
          <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-amber-400" /> {t('sales.transactions')}
          </span>
          <p className="text-2xl font-bold text-white mt-1">{formatNumber(data.overall.total_transactions)}</p>
        </div>
      </div>

      {/* Worker-Wise Daily Summary Cards */}
      {data.worker_totals.length > 0 && (
        <div className="glass-panel p-5 rounded-2xl">
          <h3 className="text-sm font-bold text-white flex items-center gap-2 mb-3">
            <Users className="w-4 h-4 text-indigo-400" />
            {t('sales.workerTotalsTitle', { period: scope === 'today' ? t('sales.todayIST') : t('sales.selectedPeriod') })}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {data.worker_totals.map(w => (
              <button
                key={String(w.worker_id ?? 'deleted')}
                type="button"
                onClick={() => setWorkerFilter(
                  w.worker_id ? (workerFilter === String(w.worker_id) ? 'all' : String(w.worker_id)) : 'deleted'
                )}
                className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                  workerFilter === String(w.worker_id)
                    ? 'bg-indigo-600/20 border-indigo-500'
                    : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-bold text-sm text-white truncate">{w.worker_name}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 uppercase">
                    {w.role === 'owner' ? t('common.roleOwner') : t('common.roleWorker')}
                  </span>
                </div>
                <p className="text-lg font-bold text-emerald-400 font-mono">{formatCurrency(w.total_sales)}</p>
                <p className="text-[11px] text-indigo-300 font-mono">{t('sales.profitLabel', { amount: formatCurrency(w.total_profit) })}</p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {t('sales.workerUnitsSales', { units: formatNumber(w.total_units), sales: formatNumber(w.total_transactions) })}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Detailed Sales Records Table */}
      <div className="glass-panel p-6 rounded-2xl space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <ShoppingCart className="w-5 h-5 text-indigo-400" />
              {t('sales.detailedHistoryTitle')}
            </h2>
            <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
              <Clock className="w-3 h-3" /> {t('sales.detailedHistorySubtitle')}
            </p>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={allBranches}
              onChange={(e) => setAllBranches(e.target.checked)}
              className="rounded border-slate-700 bg-slate-900 text-indigo-600"
            />
            {t('sales.showAllBranches')}
          </label>
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder={t('sales.searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 pl-9 pr-3 text-white"
            />
          </div>

          <select
            value={workerFilter}
            onChange={(e) => setWorkerFilter(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded-xl py-2 px-3 text-white"
          >
            <option value="all">{t('sales.allStaff')}</option>
            <option value="owner">{t('sales.ownerSalesOnly')}</option>
            {workers.map(w => (
              <option key={w.id} value={String(w.id)}>
                {w.name} (@{w.username})
              </option>
            ))}
          </select>

          <select
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded-xl py-2 px-3 text-white"
          >
            <option value="today">{t('sales.scopeToday')}</option>
            <option value="date">{t('sales.scopeDate')}</option>
            <option value="range">{t('sales.scopeRange')}</option>
            <option value="month">{t('sales.scopeMonth')}</option>
            <option value="all">{t('sales.scopeAll')}</option>
          </select>

          {scope === 'date' && (
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-slate-900 border border-slate-700 rounded-xl py-2 px-3 text-white"
            />
          )}

          {scope === 'range' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 px-2 text-white"
              />
              <span className="text-slate-500">–</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 px-2 text-white"
              />
            </div>
          )}
        </div>

        {/* Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/20">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/50 text-[11px] uppercase text-slate-400">
                <th className="py-3 px-4">{t('sales.colSoldBy')}</th>
                <th className="py-3 px-4">{t('sales.colProduct')}</th>
                {allBranches && <th className="py-3 px-4">{t('sales.colBranch')}</th>}
                <th className="py-3 px-4 text-center">{t('sales.colQty')}</th>
                <th className="py-3 px-4 text-right">{t('sales.colSellingPrice')}</th>
                <th className="py-3 px-4 text-right">{t('sales.colTotalAmount')}</th>
                <th className="py-3 px-4 text-right">{t('sales.colProfit')}</th>
                <th className="py-3 px-4 text-right">{t('sales.colDateTime')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading ? (
                <tr>
                  <td colSpan={allBranches ? 8 : 7} className="py-8 text-center text-slate-400">
                    {t('sales.loadingRecords')}
                  </td>
                </tr>
              ) : data.sales.length === 0 ? (
                <tr>
                  <td colSpan={allBranches ? 8 : 7} className="py-10 text-center text-slate-500">
                    <Calendar className="w-7 h-7 mx-auto mb-2 text-slate-700" />
                    {t('sales.emptyRecords')}
                  </td>
                </tr>
              ) : (
                data.sales.map(s => (
                  <tr key={s.id} className="hover:bg-slate-900/20">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white">{s.worker_name}</div>
                      {s.worker_handle && <div className="text-[10px] text-slate-500 font-mono">{s.worker_handle}</div>}
                    </td>
                    <td className="py-3 px-4 text-slate-200 font-medium">{s.product_name}</td>
                    {allBranches && <td className="py-3 px-4 text-indigo-300">{s.branch_name}</td>}
                    <td className="py-3 px-4 text-center font-bold text-indigo-300">{formatNumber(s.quantity_sold)} {tUnit(s.unit)}</td>
                    <td className="py-3 px-4 text-right font-mono text-slate-300">{formatCurrency(s.selling_price)}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-emerald-400">{formatCurrency(s.total_amount)}</td>
                    <td className="py-3 px-4 text-right font-mono text-indigo-300">
                      <div>{formatCurrency(s.profit)}</div>
                      {Boolean(s.is_profit_estimated) && (
                        <div className="text-[9px] text-amber-300 font-semibold">
                          {t('sales.estProfit', { amount: formatCurrency(s.estimated_profit) })}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-400 whitespace-nowrap">{formatDateTime(s.sale_date)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default SalesTab;
