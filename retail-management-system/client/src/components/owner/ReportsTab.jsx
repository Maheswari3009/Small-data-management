import React, { useState, useEffect } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts';
import {
  FileBarChart2, Download, IndianRupee, Package, AlertTriangle, TrendingUp
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

const ReportsTab = ({ activeBranchId, activeBranchName }) => {
  const { t, tUnit, formatCurrency, formatDate, formatNumber } = useLanguage();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('daily'); // 'daily' | 'monthly' | 'products' | 'inventory'

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const q = activeBranchId ? `?branch_id=${activeBranchId}` : '';
        const res = await fetch(`/api/sales/reports${q}`);
        if (res.ok) {
          setReport(await res.json());
        }
      } catch (err) {
        console.error('Error loading reports:', err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [activeBranchId]);

  const downloadCSV = (filename, headers, rows) => {
    const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = ['\uFEFF' + headers.join(','), ...rows.map(r => r.map(escape).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading || !report) {
    return (
      <div className="glass-panel p-12 rounded-2xl text-center text-slate-400 text-sm">
        {t('reports.loading', { branch: activeBranchName || t('common.branch') })}
      </div>
    );
  }

  const inv = report.inventorySummary || {};
  const pt = report.profitTotals || {};

  return (
    <div className="space-y-6">
      {/* Overall Profit Overview */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-card p-4 rounded-2xl">
          <span className="text-[10px] uppercase text-slate-400 font-semibold">{t('reports.dailyProfitKpi')}</span>
          <p className="text-xl font-bold text-emerald-400 font-mono mt-1">{formatCurrency(pt.daily_profit)}</p>
        </div>
        <div className="glass-card p-4 rounded-2xl">
          <span className="text-[10px] uppercase text-slate-400 font-semibold">{t('reports.monthlyProfitKpi')}</span>
          <p className="text-xl font-bold text-emerald-400 font-mono mt-1">{formatCurrency(pt.monthly_profit)}</p>
        </div>
        <div className="glass-card p-4 rounded-2xl">
          <span className="text-[10px] uppercase text-slate-400 font-semibold">{t('reports.totalActualProfit')}</span>
          <p className="text-xl font-bold text-white font-mono mt-1">{formatCurrency(pt.total_actual_profit)}</p>
          <p className="text-[10px] text-slate-500">
            {t('reports.costSalesLine', {
              cost: formatCurrency(pt.total_purchase_cost),
              sales: formatCurrency(pt.total_selling_revenue)
            })}
          </p>
        </div>
        <div className="glass-card p-4 rounded-2xl border-indigo-500/25">
          <span className="text-[10px] uppercase text-indigo-300 font-semibold">{t('reports.expectedProfitStock')}</span>
          <p className="text-xl font-bold text-indigo-300 font-mono mt-1">{formatCurrency(inv.expected_profit)}</p>
          <p className="text-[10px] text-slate-400">
            {t('reports.expectedSub', {
              percent: inv.markup_percent ?? 40,
              cost: formatCurrency(inv.inventory_cost_value),
              sell: formatCurrency(inv.expected_selling_value)
            })}
          </p>
        </div>
      </div>

      {/* Header & Tabs */}
      <div className="glass-panel p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <FileBarChart2 className="w-5 h-5 text-indigo-400" />
            {t('reports.title')}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {t('reports.subtitle', {
              branch: activeBranchName || t('app.activeBranch'),
              today: formatDate(report.today_ist)
            })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'daily', label: t('reports.tabDaily') },
            { id: 'monthly', label: t('reports.tabMonthly') },
            { id: 'products', label: t('reports.tabProducts') },
            { id: 'inventory', label: t('reports.tabInventory') }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setView(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                view === tab.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* DAILY PROFIT REPORT */}
      {view === 'daily' && (
        <div className="space-y-6">
          <div className="glass-panel p-6 rounded-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-white">{t('reports.dailyChartTitle')}</h3>
              <button
                onClick={() => downloadCSV(
                  `daily-profit-${report.today_ist}.csv`,
                  [t('reports.csvDate'), t('reports.csvTransactions'), t('reports.csvUnitsSold'), t('reports.csvRevenue'), t('reports.csvCost'), t('reports.csvProfit')],
                  report.dailyReport.map(d => [d.date, d.transactions, d.units_sold, d.revenue, d.cost, d.profit])
                )}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> {t('common.exportCsv')}
              </button>
            </div>
            {report.dailyReport.length === 0 ? (
              <p className="text-xs text-slate-500 py-12 text-center">{t('reports.noDailyDataChart')}</p>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={report.dailyReport}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                  <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#fff' }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="revenue" name={t('reports.barRevenue')} fill="#6366f1" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="profit" name={t('reports.barProfit')} fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="glass-panel p-6 rounded-2xl overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                  <th className="py-3 px-4">{t('reports.colDate')}</th>
                  <th className="py-3 px-4 text-center">{t('reports.colTransactions')}</th>
                  <th className="py-3 px-4 text-center">{t('reports.colUnitsSold')}</th>
                  <th className="py-3 px-4 text-right">{t('reports.colRevenue')}</th>
                  <th className="py-3 px-4 text-right">{t('reports.colCost')}</th>
                  <th className="py-3 px-4 text-right">{t('reports.colProfit')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {report.dailyReport.length === 0 ? (
                  <tr><td colSpan="6" className="py-8 text-center text-slate-500">{t('reports.noDailyDataTable')}</td></tr>
                ) : (
                  [...report.dailyReport].reverse().map(d => (
                    <tr key={d.date} className="hover:bg-slate-900/20">
                      <td className="py-3 px-4 font-semibold text-white">{formatDate(d.date)}</td>
                      <td className="py-3 px-4 text-center text-slate-300">{formatNumber(d.transactions)}</td>
                      <td className="py-3 px-4 text-center text-indigo-300">{formatNumber(d.units_sold)}</td>
                      <td className="py-3 px-4 text-right font-mono text-white">{formatCurrency(d.revenue)}</td>
                      <td className="py-3 px-4 text-right font-mono text-slate-400">{formatCurrency(d.cost)}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-400">{formatCurrency(d.profit)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MONTHLY PROFIT REPORT */}
      {view === 'monthly' && (
        <div className="space-y-6">
          <div className="glass-panel p-6 rounded-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-white">{t('reports.monthlyChartTitle')}</h3>
              <button
                onClick={() => downloadCSV(
                  `monthly-profit-${report.current_month_ist}.csv`,
                  [t('reports.csvMonth'), t('reports.csvTransactions'), t('reports.csvUnitsSold'), t('reports.csvRevenue'), t('reports.csvCost'), t('reports.csvProfit')],
                  report.monthlyReport.map(m => [m.month, m.transactions, m.units_sold, m.revenue, m.cost, m.profit])
                )}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> {t('common.exportCsv')}
              </button>
            </div>
            {report.monthlyReport.length === 0 ? (
              <p className="text-xs text-slate-500 py-12 text-center">{t('reports.noMonthlyData')}</p>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={report.monthlyReport}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                  <XAxis dataKey="month" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#fff' }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="revenue" name={t('reports.barRevenue')} fill="#6366f1" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="profit" name={t('reports.barProfit')} fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Top Products */}
          <div className="glass-panel p-6 rounded-2xl overflow-x-auto">
            <h3 className="text-sm font-bold text-white flex items-center gap-2 mb-3">
              <TrendingUp className="w-4 h-4 text-emerald-400" /> {t('reports.topProductsTitle')}
            </h3>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                  <th className="py-3 px-4">{t('reports.colProduct')}</th>
                  <th className="py-3 px-4">{t('reports.colCategory')}</th>
                  <th className="py-3 px-4 text-center">{t('reports.colUnitsSold')}</th>
                  <th className="py-3 px-4 text-right">{t('reports.colRevenue')}</th>
                  <th className="py-3 px-4 text-right">{t('reports.colProfit')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {report.topProducts.length === 0 ? (
                  <tr><td colSpan="5" className="py-8 text-center text-slate-500">{t('reports.noSalesYet')}</td></tr>
                ) : (
                  report.topProducts.map(p => (
                    <tr key={p.id} className="hover:bg-slate-900/20">
                      <td className="py-3 px-4 font-semibold text-white">{p.name}</td>
                      <td className="py-3 px-4 text-slate-400">{p.category}</td>
                      <td className="py-3 px-4 text-center text-indigo-300 font-bold">{formatNumber(p.units_sold)}</td>
                      <td className="py-3 px-4 text-right font-mono text-white">{formatCurrency(p.revenue)}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-400">{formatCurrency(p.profit)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PRODUCT-WISE PROFIT REPORT */}
      {view === 'products' && (
        <div className="glass-panel p-6 rounded-2xl overflow-x-auto">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-400" /> {t('reports.productWiseTitle')}
            </h3>
            <button
              onClick={() => downloadCSV(
                `product-profit-${report.today_ist}.csv`,
                [t('reports.csvProduct'), t('reports.csvCategory'), t('reports.csvUnitsSold'), t('reports.csvHistoricalCost'), t('reports.csvRevenue'), t('reports.csvActualProfit')],
                report.topProducts.map(p => [p.name, p.category, p.units_sold, p.cost || 0, p.revenue, p.profit])
              )}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> {t('common.exportCsv')}
            </button>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <th className="py-3 px-4">{t('reports.colProduct')}</th>
                <th className="py-3 px-4">{t('reports.colCategory')}</th>
                <th className="py-3 px-4 text-center">{t('reports.colUnitsSold')}</th>
                <th className="py-3 px-4 text-right">{t('reports.colHistoricalCost')}</th>
                <th className="py-3 px-4 text-right">{t('reports.colSalesRevenue')}</th>
                <th className="py-3 px-4 text-right">{t('reports.colActualProfit')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {report.topProducts.length === 0 ? (
                <tr><td colSpan="6" className="py-8 text-center text-slate-500">{t('reports.noSalesYet')}</td></tr>
              ) : (
                report.topProducts.map(p => (
                  <tr key={p.id} className="hover:bg-slate-900/20">
                    <td className="py-3 px-4 font-semibold text-white">{p.name}</td>
                    <td className="py-3 px-4 text-slate-400">{p.category}</td>
                    <td className="py-3 px-4 text-center text-indigo-300 font-bold">{formatNumber(p.units_sold)}</td>
                    <td className="py-3 px-4 text-right font-mono text-slate-300">{formatCurrency(p.cost || 0)}</td>
                    <td className="py-3 px-4 text-right font-mono text-white">{formatCurrency(p.revenue)}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-emerald-400">{formatCurrency(p.profit)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* INVENTORY REPORT */}
      {view === 'inventory' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="glass-card p-5 rounded-2xl">
              <span className="text-[11px] uppercase text-slate-400 font-semibold flex items-center gap-1">
                <Package className="w-3.5 h-3.5 text-indigo-400" /> {t('reports.totalProducts')}
              </span>
              <p className="text-2xl font-bold text-white mt-1">{formatNumber(inv.total_products || 0)}</p>
              <p className="text-[11px] text-slate-500">{t('reports.totalUnitsSub', { count: formatNumber(inv.total_units || 0) })}</p>
            </div>
            <div className="glass-card p-5 rounded-2xl">
              <span className="text-[11px] uppercase text-slate-400 font-semibold flex items-center gap-1">
                <IndianRupee className="w-3.5 h-3.5 text-amber-400" /> {t('reports.stockCostValue')}
              </span>
              <p className="text-xl font-bold text-white mt-1 font-mono">{formatCurrency(inv.inventory_cost_value)}</p>
            </div>
            <div className="glass-card p-5 rounded-2xl">
              <span className="text-[11px] uppercase text-slate-400 font-semibold flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5 text-emerald-400" /> {t('reports.retailValue')}
              </span>
              <p className="text-xl font-bold text-emerald-400 mt-1 font-mono">{formatCurrency(inv.inventory_retail_value)}</p>
            </div>
            <div className="glass-card p-5 rounded-2xl">
              <span className="text-[11px] uppercase text-slate-400 font-semibold flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 text-red-400" /> {t('reports.lowOutOfStock')}
              </span>
              <p className="text-2xl font-bold text-red-400 mt-1">{formatNumber(inv.low_stock_count || 0)}</p>
              <p className="text-[11px] text-slate-500">{t('reports.outOfStockSub', { count: formatNumber(inv.out_of_stock_count || 0) })}</p>
            </div>
          </div>

          <div className="glass-panel p-6 rounded-2xl overflow-x-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-white">{t('reports.inventoryValuationTitle')}</h3>
              <button
                onClick={() => downloadCSV(
                  `inventory-report-${report.today_ist}.csv`,
                  [t('reports.csvProduct'), t('reports.csvCategory'), t('reports.csvStock'), t('reports.csvUnit'), t('reports.csvMinThreshold'), t('reports.csvCostSimple'), t('reports.csvSelling'), t('reports.csvStockValue'), t('reports.csvMerchant')],
                  report.inventoryItems.map(i => [i.name, i.category, i.quantity_in_stock, i.unit, i.low_stock_threshold, i.cost_price, i.selling_price, i.stock_value, i.merchant_name || ''])
                )}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> {t('common.exportCsv')}
              </button>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                  <th className="py-3 px-4">{t('reports.colProduct')}</th>
                  <th className="py-3 px-4">{t('reports.colCategory')}</th>
                  <th className="py-3 px-4 text-center">{t('reports.colStockMin')}</th>
                  <th className="py-3 px-4 text-right">{t('reports.colCostValue')}</th>
                  <th className="py-3 px-4">{t('reports.colMerchant')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {report.inventoryItems.map(i => {
                  const isLow = i.quantity_in_stock <= i.low_stock_threshold;
                  return (
                    <tr key={i.id} className="hover:bg-slate-900/20">
                      <td className="py-3 px-4 font-semibold text-white">{i.name}</td>
                      <td className="py-3 px-4 text-slate-400">{i.category}</td>
                      <td className={`py-3 px-4 text-center font-bold ${isLow ? 'text-red-400' : 'text-emerald-400'}`}>
                        {formatNumber(i.quantity_in_stock)} / {formatNumber(i.low_stock_threshold)} {tUnit(i.unit)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-white">{formatCurrency(i.stock_value)}</td>
                      <td className="py-3 px-4 text-slate-300">{i.merchant_name || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default ReportsTab;
