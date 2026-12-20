import React, { useState, useEffect, useRef } from 'react';
import {
  FileUp, Upload, CheckCircle2, AlertTriangle, Trash2, Plus,
  FileText, Image as ImageIcon, Loader2, History, X, TrendingUp
} from 'lucide-react';
import { calculateMarginPricing, normalizeMargin, round2 } from '../../utils/pricing';
import ConfirmDialog from './ConfirmDialog';
import { useLanguage } from '../../context/LanguageContext';

const enrichPreviewItem = (rawItem, defaultMargin, products) => {
  const margin = normalizeMargin(rawItem.profit_margin !== undefined && rawItem.profit_margin !== '' ? rawItem.profit_margin : defaultMargin);
  const qty = Math.max(0, parseFloat(rawItem.quantity) || 0);
  const unitPrice = Math.max(0, parseFloat(rawItem.unit_price) || 0);
  const pricing = calculateMarginPricing(unitPrice, margin, qty);

  const matched = rawItem.product_id ? products.find(p => String(p.id) === String(rawItem.product_id)) : null;
  const isExisting = Boolean(matched);

  const sellingPrice = (rawItem.selling_price !== undefined && rawItem.selling_price !== '' && rawItem.selling_price !== null)
    ? round2(parseFloat(rawItem.selling_price))
    : (isExisting ? round2(matched.selling_price) : pricing.suggested_selling_price);

  const expectedProfitPerUnit = round2(sellingPrice - unitPrice);
  const totalExpectedProfit = round2(expectedProfitPerUnit * qty);

  return {
    ...rawItem,
    profit_margin: margin,
    suggested_selling_price: pricing.suggested_selling_price,
    selling_price: sellingPrice,
    expected_profit_per_unit: expectedProfitPerUnit,
    total_expected_profit: totalExpectedProfit,
    total_price: round2(qty * unitPrice),
    overwrite_selling_price: isExisting ? Boolean(rawItem.overwrite_selling_price) : true,
    current_selling_price: isExisting ? round2(matched.selling_price) : null,
    current_stock: isExisting ? matched.quantity_in_stock : null
  };
};

const PurchaseBillTab = ({
  activeBranchId,
  activeBranchName,
  targetProfitMargin = 40,
  products = [],
  merchants = [],
  onInventoryUpdated,
  showToast
}) => {
  const { t, tError, formatDate, formatDateTime, formatCurrency, formatNumber } = useLanguage();
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [extractError, setExtractError] = useState('');
  const [warning, setWarning] = useState('');
  const [previewBill, setPreviewBill] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [bills, setBills] = useState([]);
  const [discardTarget, setDiscardTarget] = useState(null);
  const fileInputRef = useRef(null);

  const fetchBills = async () => {
    try {
      const res = await fetch('/api/bills');
      if (res.ok) setBills(await res.json());
    } catch (err) {
      console.error('Error fetching bill history:', err);
    }
  };

  useEffect(() => {
    fetchBills();
  }, [activeBranchId]);

  const handleFileSelect = (file) => {
    if (!file) return;
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
    const ext = file.name.toLowerCase().split('.').pop();
    if (!validTypes.includes(file.type) && !['jpg', 'jpeg', 'png', 'pdf'].includes(ext)) {
      setExtractError(t('bills.errInvalidFileType'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setExtractError(t('bills.errFileTooLarge'));
      return;
    }
    setExtractError('');
    setWarning('');
    setSelectedFile(file);
  };

  const handleUploadAndExtract = async () => {
    if (!selectedFile) return;
    setUploading(true);
    setExtractError('');
    setWarning('');

    try {
      const formData = new FormData();
      formData.append('bill', selectedFile);
      if (activeBranchId) formData.append('branch_id', String(activeBranchId));

      const res = await fetch('/api/bills/upload', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('bills.errExtractFailed'));

      const billMargin = data.target_profit_margin ?? targetProfitMargin;
      setPreviewBill({
        ...data.bill,
        items: (data.bill.items || []).map(it => enrichPreviewItem({
          ...it,
          unit: 'units',
          low_stock_threshold: 5
        }, billMargin, products))
      });
      if (data.warning) setWarning(data.warning);
      showToast(t('bills.toastExtracted'));
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      fetchBills();
    } catch (err) {
      const msg = tError(err.message, 'bills.errExtractFailed');
      setExtractError(msg);
      showToast(msg, 'error');
    } finally {
      setUploading(false);
    }
  };

  const updateItem = (idx, field, value) => {
    setPreviewBill(prev => {
      const nextItems = prev.items.map((item, i) => {
        if (i !== idx) return item;
        const draft = { ...item, [field]: value };

        if (field === 'unit_price' || field === 'profit_margin' || field === 'quantity') {
          const unitCost = Math.max(0, parseFloat(field === 'unit_price' ? value : draft.unit_price) || 0);
          const margin = normalizeMargin(field === 'profit_margin' ? value : draft.profit_margin);
          const qty = Math.max(0, parseFloat(field === 'quantity' ? value : draft.quantity) || 0);
          const pricing = calculateMarginPricing(unitCost, margin, qty);

          draft.suggested_selling_price = pricing.suggested_selling_price;
          draft.total_price = round2(unitCost * qty);
          if (!draft.product_id || draft.overwrite_selling_price) {
            draft.selling_price = pricing.suggested_selling_price;
          }
          const activeSell = Math.max(0, parseFloat(draft.selling_price) || 0);
          draft.expected_profit_per_unit = round2(activeSell - unitCost);
          draft.total_expected_profit = round2(draft.expected_profit_per_unit * qty);
          return draft;
        }

        if (field === 'selling_price') {
          const unitCost = Math.max(0, parseFloat(draft.unit_price) || 0);
          const qty = Math.max(0, parseFloat(draft.quantity) || 0);
          const sell = Math.max(0, parseFloat(value) || 0);
          draft.expected_profit_per_unit = round2(sell - unitCost);
          draft.total_expected_profit = round2(draft.expected_profit_per_unit * qty);
          if (draft.product_id) draft.overwrite_selling_price = true;
          return draft;
        }

        if (field === 'overwrite_selling_price') {
          const checked = Boolean(value);
          draft.overwrite_selling_price = checked;
          const unitCost = Math.max(0, parseFloat(draft.unit_price) || 0);
          const qty = Math.max(0, parseFloat(draft.quantity) || 0);
          if (checked) {
            draft.selling_price = draft.suggested_selling_price;
          } else if (draft.current_selling_price !== null && draft.current_selling_price !== undefined) {
            draft.selling_price = draft.current_selling_price;
          }
          const activeSell = Math.max(0, parseFloat(draft.selling_price) || 0);
          draft.expected_profit_per_unit = round2(activeSell - unitCost);
          draft.total_expected_profit = round2(draft.expected_profit_per_unit * qty);
          return draft;
        }

        if (field === 'product_id') {
          if (value) {
            const match = products.find(pr => String(pr.id) === String(value));
            draft.action = 'update';
            draft.overwrite_selling_price = false;
            if (match) {
              draft.matched_product_name = match.name;
              draft.current_stock = match.quantity_in_stock;
              draft.current_selling_price = round2(match.selling_price);
              draft.category = match.category;
              draft.selling_price = round2(match.selling_price);
            }
          } else {
            draft.action = 'add';
            draft.matched_product_name = null;
            draft.current_selling_price = null;
            draft.overwrite_selling_price = true;
            draft.selling_price = draft.suggested_selling_price;
          }
          const unitCost = Math.max(0, parseFloat(draft.unit_price) || 0);
          const qty = Math.max(0, parseFloat(draft.quantity) || 0);
          const activeSell = Math.max(0, parseFloat(draft.selling_price) || 0);
          draft.expected_profit_per_unit = round2(activeSell - unitCost);
          draft.total_expected_profit = round2(draft.expected_profit_per_unit * qty);
          return draft;
        }

        return draft;
      });
      const sum = nextItems.reduce((s, it) => s + (parseFloat(it.total_price) || 0), 0);
      return { ...prev, items: nextItems, total_amount: round2(sum) };
    });
  };

  const applySuggestedToAll = () => {
    setPreviewBill(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map(it => {
          const pricing = calculateMarginPricing(it.unit_price, it.profit_margin, it.quantity);
          return {
            ...it,
            suggested_selling_price: pricing.suggested_selling_price,
            selling_price: pricing.suggested_selling_price,
            expected_profit_per_unit: pricing.expected_profit_per_unit,
            total_expected_profit: pricing.total_expected_profit,
            overwrite_selling_price: true
          };
        })
      };
    });
  };

  const addManualRow = () => {
    setPreviewBill(prev => ({
      ...prev,
      items: [
        ...prev.items,
        enrichPreviewItem({
          product_id: null,
          product_name: '',
          category: 'General',
          quantity: 1,
          unit_price: 0,
          profit_margin: targetProfitMargin,
          action: 'add',
          unit: 'units',
          low_stock_threshold: 5
        }, targetProfitMargin, products)
      ]
    }));
  };

  const removeRow = (idx) => {
    setPreviewBill(prev => {
      const nextItems = prev.items.filter((_, i) => i !== idx);
      const sum = nextItems.reduce((s, it) => s + (parseFloat(it.total_price) || 0), 0);
      return { ...prev, items: nextItems, total_amount: round2(sum) };
    });
  };

  const handleConfirmBill = async () => {
    if (!previewBill || previewBill.items.length === 0) {
      showToast(t('bills.errNoItems'), 'error');
      return;
    }
    setConfirming(true);
    try {
      const res = await fetch(`/api/bills/${previewBill.id}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoice_number: previewBill.invoice_number,
          invoice_date: previewBill.invoice_date,
          merchant_id: previewBill.merchant_id || null,
          merchant_name: previewBill.merchant_name,
          merchant_contact: previewBill.merchant_contact,
          total_amount: previewBill.total_amount,
          items: previewBill.items
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('bills.errConfirmFailed'));

      showToast(t('bills.toastConfirmed'));
      setPreviewBill(null);
      setWarning('');
      fetchBills();
      onInventoryUpdated?.();
    } catch (err) {
      showToast(tError(err.message, 'bills.errConfirmFailed'), 'error');
    } finally {
      setConfirming(false);
    }
  };

  const handleDiscardDraft = async () => {
    if (!discardTarget) return;
    try {
      const res = await fetch(`/api/bills/${discardTarget.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || t('bills.errDiscardFailed'));
      }
      if (previewBill && previewBill.id === discardTarget.id) {
        setPreviewBill(null);
        setWarning('');
      }
      showToast(t('bills.toastDiscarded'));
      fetchBills();
    } catch (err) {
      showToast(tError(err.message, 'bills.errDiscardFailed'), 'error');
    } finally {
      setDiscardTarget(null);
    }
  };

  const openSavedDraft = async (billId) => {
    try {
      const res = await fetch(`/api/bills/${billId}`);
      if (res.ok) {
        const data = await res.json();
        setPreviewBill({
          ...data,
          items: (data.items || []).map(it => enrichPreviewItem({
            ...it,
            unit: 'units',
            low_stock_threshold: 5
          }, targetProfitMargin, products))
        });
      }
    } catch {
      showToast(t('bills.errLoadDraftFailed'), 'error');
    }
  };

  const totalPurchaseCost = previewBill ? round2(previewBill.items.reduce((s, it) => s + (parseFloat(it.total_price) || 0), 0)) : 0;
  const totalExpectedProfit = previewBill ? round2(previewBill.items.reduce((s, it) => s + (parseFloat(it.total_expected_profit) || 0), 0)) : 0;
  const totalProjectedRevenue = round2(totalPurchaseCost + totalExpectedProfit);

  return (
    <div className="space-y-6">
      {/* Upload Card */}
      <div className="glass-panel p-6 rounded-2xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <FileUp className="w-5 h-5 text-indigo-400" />
              {t('bills.title', { percent: targetProfitMargin })}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {t('bills.subtitle', {
                branch: activeBranchName || t('app.activeBranch'),
                percent: targetProfitMargin
              })}
            </p>
          </div>
        </div>

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleFileSelect(e.dataTransfer.files?.[0]);
          }}
          className="border-2 border-dashed border-slate-700 hover:border-indigo-500/70 rounded-2xl p-8 text-center bg-slate-950/30 transition-all"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
            className="hidden"
            onChange={(e) => handleFileSelect(e.target.files?.[0])}
          />

          <div className="w-14 h-14 mx-auto rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center mb-3">
            <Upload className="w-7 h-7 text-indigo-400" />
          </div>

          {!selectedFile ? (
            <>
              <p className="text-sm font-semibold text-white">{t('bills.dropPrompt')}</p>
              <p className="text-xs text-slate-400 mt-1">{t('bills.dropHint')}</p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold py-2.5 px-5 rounded-xl cursor-pointer"
              >
                {t('bills.chooseFile')}
              </button>
            </>
          ) : (
            <div className="flex flex-col items-center gap-3">
              <div className="flex items-center gap-2.5 bg-slate-900 border border-slate-700 px-4 py-2.5 rounded-xl text-xs text-white">
                {selectedFile.type === 'application/pdf'
                  ? <FileText className="w-4 h-4 text-red-400" />
                  : <ImageIcon className="w-4 h-4 text-emerald-400" />}
                <span className="font-medium">{selectedFile.name}</span>
                <span className="text-slate-500">({(selectedFile.size / 1024).toFixed(0)} KB)</span>
                <button onClick={() => setSelectedFile(null)} className="text-slate-400 hover:text-white cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={handleUploadAndExtract}
                className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold py-2.5 px-6 rounded-xl flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {uploading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t('bills.readingBill')}</span>
                  </>
                ) : (
                  <>
                    <FileUp className="w-4 h-4" />
                    <span>{t('bills.scanAndCalculate')}</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {extractError && (
          <div className="mt-4 flex items-start gap-2.5 bg-red-500/10 border border-red-500/25 text-red-300 p-3.5 rounded-xl text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
            <span>{extractError}</span>
          </div>
        )}
      </div>

      {/* Preview & Editable Confirmation Screen */}
      {previewBill && (
        <div className="glass-panel p-6 rounded-2xl border border-indigo-500/30 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                {t('bills.previewTitle')}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {t('bills.previewSubtitle', { file: previewBill.file_name })}
              </p>
            </div>
            <div className="flex items-center gap-2 self-start">
              <button
                type="button"
                onClick={applySuggestedToAll}
                className="text-[11px] px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-300 font-semibold cursor-pointer"
              >
                {t('bills.applySuggestedAll')}
              </button>
              <button
                onClick={() => setDiscardTarget(previewBill)}
                className="text-xs text-red-400 hover:text-red-300 flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> {t('common.discard')}
              </button>
            </div>
          </div>

          {warning && (
            <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/25 text-amber-300 p-3 rounded-xl text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{warning}</span>
            </div>
          )}

          {/* Header Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">{t('bills.invoiceNumber')}</label>
              <input
                type="text"
                placeholder={t('bills.invoiceNumberPlaceholder')}
                value={previewBill.invoice_number || ''}
                onChange={(e) => setPreviewBill({ ...previewBill, invoice_number: e.target.value })}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">{t('bills.invoiceDate')}</label>
              <input
                type="date"
                value={previewBill.invoice_date || ''}
                onChange={(e) => setPreviewBill({ ...previewBill, invoice_date: e.target.value })}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">{t('bills.linkMerchant')}</label>
              <select
                value={previewBill.merchant_id || ''}
                onChange={(e) => {
                  const mid = e.target.value;
                  const m = merchants.find(x => String(x.id) === String(mid));
                  setPreviewBill({
                    ...previewBill,
                    merchant_id: mid || null,
                    merchant_name: m ? m.name : previewBill.merchant_name,
                    merchant_contact: m ? m.phone : previewBill.merchant_contact
                  });
                }}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white"
              >
                <option value="">-- {t('common.optional')} --</option>
                {merchants.map(m => (
                  <option key={m.id} value={m.id}>{m.name} ({m.phone})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">{t('bills.merchantNameBill')}</label>
              <input
                type="text"
                placeholder={t('bills.merchantNamePlaceholder')}
                value={previewBill.merchant_name || ''}
                onChange={(e) => setPreviewBill({ ...previewBill, merchant_name: e.target.value })}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white"
              />
            </div>
          </div>

          {/* Profit Margin Preview Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/30">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-900/70 text-[10px] uppercase text-slate-400">
                  <th className="py-3 px-2.5">{t('bills.colProductName')}</th>
                  <th className="py-3 px-2">{t('bills.colMatch')}</th>
                  <th className="py-3 px-2 text-center">{t('bills.colQty')}</th>
                  <th className="py-3 px-2 text-center">{t('bills.colPurchaseUnit')}</th>
                  <th className="py-3 px-2 text-center">{t('bills.colProfitMarkup')}</th>
                  <th className="py-3 px-2 text-right">{t('bills.colSuggestedSell')}</th>
                  <th className="py-3 px-2 text-center">{t('bills.colApprovedSell')}</th>
                  <th className="py-3 px-2 text-right">{t('bills.colProfitUnit')}</th>
                  <th className="py-3 px-2.5 text-right">{t('bills.colTotalExpProfit')}</th>
                  <th className="py-3 px-2 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {previewBill.items.length === 0 ? (
                  <tr>
                    <td colSpan="10" className="py-6 text-center text-slate-500">
                      {t('bills.emptyRows')}
                    </td>
                  </tr>
                ) : (
                  previewBill.items.map((item, idx) => {
                    const isExisting = Boolean(item.product_id);
                    return (
                      <tr key={idx} className="hover:bg-slate-900/30">
                        <td className="py-2 px-2 min-w-[140px]">
                          <input
                            type="text"
                            value={item.product_name}
                            onChange={(e) => updateItem(idx, 'product_name', e.target.value)}
                            placeholder={t('bills.colProductName')}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg py-1.5 px-2 text-white"
                          />
                        </td>
                        <td className="py-2 px-2 min-w-[155px]">
                          <select
                            value={item.product_id || ''}
                            onChange={(e) => updateItem(idx, 'product_id', e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg py-1.5 px-1.5 text-white text-[11px]"
                          >
                            <option value="">{t('bills.newProductOption')}</option>
                            {products.map(p => (
                              <option key={p.id} value={p.id}>
                                {t('bills.updateProductOption', { name: p.name, price: p.selling_price })}
                              </option>
                            ))}
                          </select>
                          {isExisting && (
                            <label className="flex items-center gap-1 text-[10px] text-amber-300 mt-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(item.overwrite_selling_price)}
                                onChange={(e) => updateItem(idx, 'overwrite_selling_price', e.target.checked)}
                              />
                              {t('bills.updateSellPrice')}
                            </label>
                          )}
                        </td>
                        <td className="py-2 px-1.5 w-16">
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) => updateItem(idx, 'quantity', e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg py-1.5 px-1.5 text-center text-white font-bold"
                          />
                        </td>
                        <td className="py-2 px-1.5 w-24">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={item.unit_price}
                            onChange={(e) => updateItem(idx, 'unit_price', e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg py-1.5 px-1.5 text-center text-white font-mono"
                          />
                        </td>
                        <td className="py-2 px-1.5 w-20">
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            max="500"
                            value={item.profit_margin}
                            onChange={(e) => updateItem(idx, 'profit_margin', e.target.value)}
                            className="w-full bg-slate-900 border border-indigo-500/40 rounded-lg py-1.5 px-1.5 text-center text-indigo-300 font-bold"
                          />
                        </td>
                        <td className="py-2 px-2 text-right font-mono text-indigo-300 font-semibold whitespace-nowrap">
                          {formatCurrency(item.suggested_selling_price)}
                        </td>
                        <td className="py-2 px-1.5 w-24">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={item.selling_price ?? ''}
                            onChange={(e) => updateItem(idx, 'selling_price', e.target.value)}
                            className="w-full bg-slate-900 border border-emerald-500/50 rounded-lg py-1.5 px-1.5 text-center text-emerald-300 font-mono font-bold"
                          />
                        </td>
                        <td className={`py-2 px-2 text-right font-mono whitespace-nowrap ${
                          item.expected_profit_per_unit >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}>
                          {formatCurrency(item.expected_profit_per_unit)}
                        </td>
                        <td className={`py-2 px-2.5 text-right font-mono font-bold whitespace-nowrap ${
                          item.total_expected_profit >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}>
                          {formatCurrency(item.total_expected_profit)}
                        </td>
                        <td className="py-2 px-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => removeRow(idx)}
                            className="p-1.5 text-red-400 hover:bg-red-950/40 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Summary KPI Bar & Confirm */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={addManualRow}
              className="py-2 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 self-start cursor-pointer"
            >
              <Plus className="w-4 h-4" /> {t('bills.addRow')}
            </button>

            <div className="flex flex-wrap items-center gap-5">
              <div className="text-right">
                <span className="text-[10px] uppercase text-slate-400 block">{t('bills.purchaseCost')}</span>
                <span className="text-sm font-bold text-white font-mono">{formatCurrency(totalPurchaseCost)}</span>
              </div>
              <div className="text-right">
                <span className="text-[10px] uppercase text-slate-400 block">{t('bills.projectedRevenue')}</span>
                <span className="text-sm font-bold text-indigo-300 font-mono">{formatCurrency(totalProjectedRevenue)}</span>
              </div>
              <div className="text-right">
                <span className="text-[10px] uppercase text-emerald-400 flex items-center gap-1 justify-end">
                  <TrendingUp className="w-3 h-3" /> {t('bills.totalExpectedProfit')}
                </span>
                <span className="text-lg font-bold text-emerald-400 font-mono">{formatCurrency(totalExpectedProfit)}</span>
              </div>
              <button
                type="button"
                disabled={confirming || previewBill.items.length === 0}
                onClick={handleConfirmBill}
                className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold py-3 px-6 rounded-xl flex items-center gap-2 cursor-pointer disabled:opacity-50 shadow-lg shadow-emerald-600/20"
              >
                {confirming ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>{t('bills.confirmUpdateInventory')}</span>
              </button>
            </div>
          </div>

          {previewBill.raw_text && (
            <details className="text-xs bg-slate-950/50 border border-slate-800 rounded-xl p-3">
              <summary className="cursor-pointer text-slate-400 hover:text-slate-200 font-medium">
                {t('bills.viewRawText')}
              </summary>
              <pre className="mt-2 whitespace-pre-wrap text-[11px] text-slate-400 max-h-48 overflow-y-auto font-mono">
                {previewBill.raw_text}
              </pre>
            </details>
          )}
        </div>
      )}

      {/* Bill History */}
      <div className="glass-panel p-6 rounded-2xl">
        <h3 className="text-base font-bold text-white flex items-center gap-2 mb-4">
          <History className="w-4 h-4 text-indigo-400" />
          {t('bills.historyTitle')}
        </h3>
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/20">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/50 text-[11px] uppercase text-slate-400">
                <th className="py-3 px-4">{t('bills.colFileInvoice')}</th>
                <th className="py-3 px-4">{t('bills.colMerchant')}</th>
                <th className="py-3 px-4">{t('bills.colBranch')}</th>
                <th className="py-3 px-4">{t('bills.colInvoiceDate')}</th>
                <th className="py-3 px-4 text-center">{t('bills.colItems')}</th>
                <th className="py-3 px-4 text-right">{t('bills.colPurchaseTotal')}</th>
                <th className="py-3 px-4 text-center">{t('bills.colStatus')}</th>
                <th className="py-3 px-4 text-right">{t('bills.colUploaded')}</th>
                <th className="py-3 px-4 text-center">{t('bills.colAction')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {bills.length === 0 ? (
                <tr>
                  <td colSpan="9" className="py-8 text-center text-slate-500">
                    {t('bills.emptyHistory')}
                  </td>
                </tr>
              ) : (
                bills.map(b => (
                  <tr key={b.id} className="hover:bg-slate-900/20">
                    <td className="py-3 px-4">
                      <div className="font-medium text-white">{b.invoice_number || b.file_name}</div>
                      {b.invoice_number && <div className="text-[10px] text-slate-500">{b.file_name}</div>}
                    </td>
                    <td className="py-3 px-4 text-slate-300">{b.merchant_name || '—'}</td>
                    <td className="py-3 px-4 text-indigo-300">{b.branch_name}</td>
                    <td className="py-3 px-4 text-slate-300">{b.invoice_date ? formatDate(b.invoice_date) : '—'}</td>
                    <td className="py-3 px-4 text-center text-slate-300">{formatNumber(b.item_count)}</td>
                    <td className="py-3 px-4 text-right font-mono text-emerald-400">{formatCurrency(b.total_amount)}</td>
                    <td className="py-3 px-4 text-center">
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                        b.status === 'confirmed'
                          ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                          : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                      }`}>
                        {b.status === 'confirmed' ? t('common.confirmed') : t('common.pendingReview')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right text-slate-400">{formatDateTime(b.created_at)}</td>
                    <td className="py-3 px-4 text-center">
                      {b.status === 'preview' ? (
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => openSavedDraft(b.id)}
                            className="px-2 py-1 rounded bg-indigo-600/20 text-indigo-300 hover:bg-indigo-600/30 cursor-pointer"
                          >
                            {t('common.review')}
                          </button>
                          <button
                            onClick={() => setDiscardTarget(b)}
                            className="p-1 rounded text-red-400 hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-500">{t('common.applied')}</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(discardTarget)}
        title={t('bills.confirmDiscardTitle')}
        message={t('bills.confirmDiscardMsg')}
        confirmText={t('bills.confirmDiscardBtn')}
        onConfirm={handleDiscardDraft}
        onCancel={() => setDiscardTarget(null)}
      />
    </div>
  );
};

export default PurchaseBillTab;
