import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  LogOut, ShoppingCart, User, Store, ClipboardList,
  AlertCircle, CheckCircle2, Clock, Globe
} from 'lucide-react';
import { getTodayISTInput } from '../utils/datetime';

const WorkerDashboard = () => {
  const { user, logout } = useAuth();
  const { language, setLanguage, languages, t, tUnit, tError, formatDate, formatTime, formatNumber } = useLanguage();
  const [shop, setShop] = useState(null);
  const [products, setProducts] = useState([]);
  const [sales, setSales] = useState([]);

  const [selectedProductId, setSelectedProductId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState({ type: '', text: '' });

  const fetchData = async () => {
    try {
      const [shopRes, productsRes, salesRes] = await Promise.all([
        fetch('/api/shop'),
        fetch('/api/products'),
        fetch('/api/sales/mine')
      ]);

      if (shopRes.ok) setShop(await shopRes.json());
      if (productsRes.ok) setProducts(await productsRes.json());
      if (salesRes.ok) setSales(await salesRes.json());
    } catch (err) {
      console.error('Error fetching worker dashboard data:', err);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleRecordSale = async (e) => {
    e.preventDefault();
    if (!selectedProductId) {
      setMsg({ type: 'error', text: t('worker.valSelectProduct') });
      return;
    }
    if (quantity <= 0) {
      setMsg({ type: 'error', text: t('worker.valQtyMin') });
      return;
    }

    setSubmitting(true);
    setMsg({ type: '', text: '' });

    try {
      const response = await fetch('/api/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: parseInt(selectedProductId, 10),
          quantity_sold: parseInt(quantity, 10)
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || t('worker.saleFailed'));
      }

      setMsg({
        type: 'success',
        text: t('worker.saleRecorded', {
          qty: formatNumber(quantity),
          unit: tUnit(data.data.unit),
          name: data.data.product_name
        })
      });

      setSelectedProductId('');
      setQuantity(1);
      fetchData();
    } catch (err) {
      setMsg({ type: 'error', text: tError(err.message, 'worker.saleFailed') });
    } finally {
      setSubmitting(false);
    }
  };

  const totalUnitsToday = sales.reduce((sum, s) => sum + (s.quantity_sold || 0), 0);

  return (
    <div className="min-h-screen bg-[#030712] text-slate-100 flex flex-col font-outfit">
      {/* Top Navbar */}
      <header className="glass-panel sticky top-0 z-30 px-4 sm:px-6 py-4 shadow-lg border-b border-slate-800/80">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-indigo-500/10 border border-indigo-500/20 rounded-xl shrink-0">
              <Store className="w-5 h-5 text-indigo-400" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-xl font-bold tracking-tight text-white truncate">
                {shop ? shop.shop_name : t('app.retailOperations')}
              </h1>
              <p className="text-[11px] text-slate-400 truncate">
                {shop?.branch_name ? `${shop.branch_name}` : ''}
                {shop?.address ? ` • ${shop.address}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Compact language selector for worker dashboard */}
            <div className="hidden md:flex items-center gap-0.5 bg-slate-900 border border-slate-800 rounded-xl p-0.5">
              <Globe className="w-3.5 h-3.5 text-indigo-400 ml-1.5 mr-0.5" />
              {languages.map(l => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setLanguage(l.id)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                    language === l.id ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {l.native}
                </button>
              ))}
            </div>

            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-300">
              <User className="w-4 h-4 text-indigo-400" />
              <span className="font-medium text-white">{user?.name}</span>
              <span className="text-slate-500 font-mono">(@{user?.username})</span>
              <span className="text-[10px] px-1.5 py-0.5 bg-indigo-500/20 text-indigo-300 rounded font-semibold">{t('common.roleWorker')}</span>
            </div>

            <button
              onClick={logout}
              className="p-2 sm:px-3 sm:py-1.5 bg-red-950/20 hover:bg-red-950/40 border border-red-900/30 text-red-400 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer"
              title={t('worker.signOutTitle')}
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">{t('nav.logout')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-8 flex-grow grid grid-cols-1 md:grid-cols-12 gap-6">
        {/* Record Sale */}
        <section className="md:col-span-5 flex flex-col gap-6">
          <div className="glass-panel p-6 rounded-2xl shadow-xl">
            <div className="flex items-center gap-3 mb-5">
              <div className="p-2 bg-indigo-500/10 border border-indigo-500/20 rounded-xl">
                <ShoppingCart className="w-5 h-5 text-indigo-400" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">{t('worker.recordNewSale')}</h2>
                <p className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Clock className="w-3 h-3" /> {formatDate(getTodayISTInput())} • {t('app.timezoneShort')}
                </p>
              </div>
            </div>

            {msg.text && (
              <div className={`flex items-start gap-2.5 p-3.5 rounded-xl text-xs border mb-5 ${
                msg.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                  : 'bg-red-500/10 border-red-500/25 text-red-300'
              }`}>
                {msg.type === 'success'
                  ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                  : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />}
                <span>{msg.text}</span>
              </div>
            )}

            <form onSubmit={handleRecordSale} className="space-y-4">
              <div>
                <label className="block text-slate-300 text-xs font-medium mb-1.5">
                  {t('worker.selectProduct')}
                </label>
                <select
                  value={selectedProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700/70 rounded-xl py-2.5 px-3 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40 text-sm cursor-pointer"
                  disabled={submitting}
                >
                  <option value="">{t('worker.chooseProductPlaceholder')}</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id} disabled={p.quantity_in_stock <= 0}>
                      {p.name} ({p.quantity_in_stock > 0
                        ? t('worker.qtyLeftOption', { qty: formatNumber(p.quantity_in_stock), unit: tUnit(p.unit) })
                        : t('worker.outOfStockUpper')})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-300 text-xs font-medium mb-1.5">
                  {t('worker.quantitySold')}
                </label>
                <input
                  type="number"
                  min="1"
                  className="w-full bg-slate-900 border border-slate-700/70 rounded-xl py-2.5 px-3 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40 text-sm font-bold"
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  disabled={submitting}
                />
              </div>

              <button
                type="submit"
                disabled={submitting || !selectedProductId}
                className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 px-4 rounded-xl shadow-lg shadow-indigo-600/20 flex items-center justify-center gap-2 transition-all disabled:opacity-40 cursor-pointer text-sm"
              >
                {submitting ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                ) : (
                  <>
                    <ShoppingCart className="w-4 h-4" />
                    <span>{t('worker.submitSale')}</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </section>

        {/* Worker Today's Sales Log */}
        <section className="md:col-span-7 flex flex-col gap-6">
          <div className="glass-panel p-6 rounded-2xl shadow-xl flex-grow flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-purple-500/10 border border-purple-500/20 rounded-xl">
                  <ClipboardList className="w-5 h-5 text-purple-400" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">{t('worker.mySalesToday')}</h2>
                  <p className="text-[11px] text-slate-400">
                    {t('worker.transactionsSummary', {
                      count: formatNumber(sales.length),
                      units: formatNumber(totalUnitsToday)
                    })}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex-grow overflow-y-auto max-h-[420px] rounded-xl border border-slate-800 bg-slate-950/20">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-900/50 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    <th className="py-3 px-4">{t('worker.colProductName')}</th>
                    <th className="py-3 px-4 text-center">{t('worker.colQuantity')}</th>
                    <th className="py-3 px-4 text-right">{t('worker.colSaleTime')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-xs">
                  {sales.length === 0 ? (
                    <tr>
                      <td colSpan="3" className="py-10 text-center text-slate-500">
                        {t('worker.emptySales')}
                      </td>
                    </tr>
                  ) : (
                    sales.map((sale) => (
                      <tr key={sale.id} className="hover:bg-slate-900/20 transition-colors">
                        <td className="py-3 px-4 font-medium text-white">{sale.product_name}</td>
                        <td className="py-3 px-4 text-center text-indigo-300 font-bold">
                          {formatNumber(sale.quantity_sold)} {tUnit(sale.unit)}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-400 whitespace-nowrap">
                          {formatTime(sale.sale_date, true)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </main>

      <footer className="mt-auto py-5 border-t border-slate-800/80 bg-slate-950/40 text-center text-xs text-slate-500">
        <p>{t('app.footerWorker')}</p>
      </footer>
    </div>
  );
};

export default WorkerDashboard;
