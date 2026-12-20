import React, { useState } from 'react';
import {
  Package, Boxes, Plus, Search, Edit2, Trash2, Volume2,
  MessageSquare, Truck, AlertTriangle
} from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import { useLanguage } from '../../context/LanguageContext';

const ProductsInventoryTab = ({
  mode = 'products', // 'products' | 'inventory'
  products = [],
  activeBranchName,
  targetProfitMarkup = 40,
  onApplyMarkupAtCost,
  onAddProduct,
  onEditProduct,
  onDeleteProduct,
  onSpeakProduct,
  onSpeakAllLow,
  onOpenOrderModal
}) => {
  const { t, tUnit, formatCurrency, formatNumber } = useLanguage();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [stockFilter, setStockFilter] = useState('all');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [showMarkupConfirm, setShowMarkupConfirm] = useState(false);
  const [applyingMarkup, setApplyingMarkup] = useState(false);

  const atCostProducts = products.filter(p => p.cost_price > 0 && p.selling_price <= p.cost_price);

  const categories = Array.from(new Set(products.map(p => p.category).filter(Boolean))).sort();

  const filtered = products.filter(p => {
    const q = search.trim().toLowerCase();
    if (q) {
      const match = p.name.toLowerCase().includes(q)
        || (p.category || '').toLowerCase().includes(q)
        || (p.merchant_name || '').toLowerCase().includes(q)
        || (p.sku || '').toLowerCase().includes(q);
      if (!match) return false;
    }
    if (categoryFilter && p.category !== categoryFilter) return false;
    if (stockFilter === 'low' && p.quantity_in_stock > p.low_stock_threshold) return false;
    if (stockFilter === 'out' && p.quantity_in_stock > 0) return false;
    if (stockFilter === 'ok' && p.quantity_in_stock <= p.low_stock_threshold) return false;
    return true;
  });

  const lowCount = products.filter(p => p.quantity_in_stock <= p.low_stock_threshold).length;
  const outCount = products.filter(p => p.quantity_in_stock === 0).length;

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await onDeleteProduct(deleteTarget);
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      {mode === 'inventory' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="glass-card p-5 rounded-2xl">
            <span className="text-[11px] uppercase text-slate-400 font-semibold">{t('products.totalSkus')}</span>
            <p className="text-2xl font-bold text-white mt-1">{formatNumber(products.length)}</p>
          </div>
          <div className="glass-card p-5 rounded-2xl border-amber-500/20">
            <span className="text-[11px] uppercase text-amber-400 font-semibold">{t('products.lowStockAlerts')}</span>
            <p className="text-2xl font-bold text-amber-400 mt-1">{formatNumber(lowCount)}</p>
          </div>
          <div className="glass-card p-5 rounded-2xl border-red-500/20">
            <span className="text-[11px] uppercase text-red-400 font-semibold">{t('products.outOfStock')}</span>
            <p className="text-2xl font-bold text-red-400 mt-1">{formatNumber(outCount)}</p>
          </div>
        </div>
      )}

      <div className="glass-panel p-6 rounded-2xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2 flex-wrap">
              {mode === 'inventory' ? <Boxes className="w-5 h-5 text-indigo-400" /> : <Package className="w-5 h-5 text-indigo-400" />}
              {mode === 'inventory' ? t('products.inventoryTitle') : t('products.catalogTitle')}
              <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                {activeBranchName || t('app.activeBranch')}
              </span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {mode === 'inventory' ? t('products.inventorySubtitle') : t('products.catalogSubtitle')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {lowCount > 0 && (
              <button
                onClick={onSpeakAllLow}
                className="bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/30 text-purple-300 text-xs font-semibold py-2 px-3.5 rounded-xl flex items-center gap-1.5 cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
                <span>{t('products.speakLow', { count: lowCount })}</span>
              </button>
            )}
            <button
              onClick={onAddProduct}
              className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold py-2.5 px-4 rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t('products.addProduct')}</span>
            </button>
          </div>
        </div>

        {/* Optional Owner-Confirmed Markup Helper for At-Cost Products */}
        {atCostProducts.length > 0 && onApplyMarkupAtCost && (
          <div className="mb-5 p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="text-amber-200">
              {t('products.atCostNotice', { count: atCostProducts.length })}
            </div>
            <button
              type="button"
              onClick={() => setShowMarkupConfirm(true)}
              className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold shrink-0 cursor-pointer"
            >
              {t('products.applyMarkupBtn', { percent: targetProfitMarkup, count: atCostProducts.length })}
            </button>
          </div>
        )}

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5 text-xs">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder={t('products.searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700/70 rounded-xl py-2 pl-9 pr-3 text-white"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="bg-slate-900 border border-slate-700/70 rounded-xl py-2 px-3 text-white"
          >
            <option value="">{t('products.allCategories')}</option>
            {categories.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <select
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value)}
            className="bg-slate-900 border border-slate-700/70 rounded-xl py-2 px-3 text-white"
          >
            <option value="all">{t('products.allStockLevels')}</option>
            <option value="low">{t('products.filterLow')}</option>
            <option value="out">{t('products.filterOut')}</option>
            <option value="ok">{t('products.filterHealthy')}</option>
          </select>
        </div>

        {/* Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/20">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/50 text-[11px] uppercase text-slate-400">
                <th className="py-3.5 px-4">{t('products.colProduct')}</th>
                <th className="py-3.5 px-4">{t('products.colCategory')}</th>
                <th className="py-3.5 px-4">{t('products.colMerchant')}</th>
                <th className="py-3.5 px-3 text-right">{t('products.colCostPrice')}</th>
                <th className="py-3.5 px-3 text-center">{t('products.colProfitUnit')}</th>
                <th className="py-3.5 px-3 text-right">{t('products.colSuggestedSell')}</th>
                <th className="py-3.5 px-3 text-center">{t('products.colStockMin')}</th>
                <th className="py-3.5 px-3 text-center">{t('products.colAlertsOrder')}</th>
                <th className="py-3.5 px-3 text-center">{t('products.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan="9" className="py-10 text-center text-slate-500">
                    {t('products.empty')}
                  </td>
                </tr>
              ) : (
                filtered.map(p => {
                  const isLow = p.quantity_in_stock <= p.low_stock_threshold;
                  const isOut = p.quantity_in_stock === 0;
                  const profitPerUnit = p.expected_profit_per_unit ?? (p.selling_price - p.cost_price);
                  const markupPct = p.margin_percent ?? (p.cost_price > 0 ? ((p.selling_price - p.cost_price) / p.cost_price) * 100 : 0);
                  const targetPct = p.target_profit_margin ?? 40;
                  return (
                    <tr key={p.id} className="hover:bg-slate-900/20">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-white flex items-center gap-2 flex-wrap">
                          <span>{p.name}</span>
                          {isOut ? (
                            <span className="text-[9px] px-2 py-0.5 rounded-full bg-red-600/20 border border-red-500/40 text-red-300 font-bold">
                              {t('products.badgeOut')}
                            </span>
                          ) : isLow ? (
                            <span className="text-[9px] px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 font-bold flex items-center gap-0.5">
                              <AlertTriangle className="w-2.5 h-2.5" /> {t('products.badgeLow')}
                            </span>
                          ) : null}
                        </div>
                        {p.sku && <div className="text-[10px] text-slate-500 font-mono">SKU: {p.sku}</div>}
                      </td>
                      <td className="py-3 px-4 text-slate-300">{p.category}</td>
                      <td className="py-3 px-4">
                        {p.merchant_name ? (
                          <div className="flex items-center gap-1.5 text-emerald-400">
                            <Truck className="w-3 h-3 shrink-0" />
                            <span>{p.merchant_name}</span>
                          </div>
                        ) : (
                          <span className="text-slate-500 italic">{t('common.notLinked')}</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-200 whitespace-nowrap">
                        {formatCurrency(p.cost_price)}
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <div className={`font-bold ${profitPerUnit >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                          {Number(markupPct).toFixed(1)}%
                        </div>
                        <div className="text-[10px] font-mono text-slate-300">
                          {formatCurrency(profitPerUnit)}/{t('common.perUnit')}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono whitespace-nowrap">
                        <div className="text-[10px] text-indigo-300" title={t('products.suggestedTooltip', { percent: targetPct })}>
                          {t('products.sugPrefix')} {formatCurrency(p.suggested_selling_price ?? (p.cost_price * (1 + targetPct / 100)))}
                        </div>
                        <div className="text-emerald-400 font-bold">{formatCurrency(p.selling_price)}</div>
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <span className={`font-bold text-sm ${isOut ? 'text-red-400' : isLow ? 'text-amber-300' : 'text-indigo-300'}`}>
                          {formatNumber(p.quantity_in_stock)}
                        </span>
                        <span className="text-slate-500"> / {formatNumber(p.low_stock_threshold)} {tUnit(p.unit)}</span>
                      </td>
                      <td className="py-3 px-4 text-center">
                        {isLow ? (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => onSpeakProduct(p)}
                              className="p-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/30 text-purple-300 cursor-pointer"
                              title={t('products.speakLowTitle')}
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onOpenOrderModal({
                                product_id: p.id,
                                product_name: p.name,
                                quantity_in_stock: p.quantity_in_stock,
                                low_stock_threshold: p.low_stock_threshold,
                                unit: p.unit || 'units',
                                merchant_id: p.merchant_id,
                                suggested_qty: p.reorder_quantity > 0
                                  ? p.reorder_quantity
                                  : Math.max(p.low_stock_threshold * 2 - p.quantity_in_stock, p.low_stock_threshold, 5)
                              })}
                              className="px-2 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <MessageSquare className="w-3 h-3" /> {t('common.order')}
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-emerald-500/80 font-medium">{t('common.healthy')}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => onEditProduct(p)}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                            title={t('products.editRestockTitle')}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setDeleteTarget(p)}
                            className="p-1.5 rounded-lg bg-red-950/30 hover:bg-red-950/60 text-red-400 cursor-pointer"
                            title={t('products.deleteProductTitle')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('products.confirmDeleteTitle')}
        message={t('products.confirmDeleteMsg', { name: deleteTarget?.name || '' })}
        confirmText={t('products.confirmDeleteBtn')}
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={showMarkupConfirm}
        variant="primary"
        title={t('products.confirmMarkupTitle', { percent: targetProfitMarkup })}
        message={t('products.confirmMarkupMsg', { count: atCostProducts.length, percent: targetProfitMarkup })}
        confirmText={t('products.confirmMarkupBtn')}
        loading={applyingMarkup}
        onConfirm={async () => {
          setApplyingMarkup(true);
          try {
            await onApplyMarkupAtCost();
          } finally {
            setApplyingMarkup(false);
            setShowMarkupConfirm(false);
          }
        }}
        onCancel={() => setShowMarkupConfirm(false)}
      />
    </div>
  );
};

export default ProductsInventoryTab;
