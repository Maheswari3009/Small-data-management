import React, { useState, useEffect } from 'react';
import {
  X, MessageSquare, CheckCircle2, ExternalLink, AlertTriangle,
  Phone, Store, Package, Globe, Send, Volume2
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

const OrderApprovalModal = ({
  open,
  item,
  merchants = [],
  defaultLanguage = 'en',
  onClose,
  onOrderComplete,
  onSpeakReminder,
  showToast
}) => {
  const { t, tUnit, tError, languages } = useLanguage();
  const [merchantId, setMerchantId] = useState('');
  const [quantity, setQuantity] = useState(10);
  const [language, setLanguage] = useState(defaultLanguage || 'en');
  const [messageText, setMessageText] = useState('');
  const [apiConfigured, setApiConfigured] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [createdOrderId, setCreatedOrderId] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !item) return;
    setMerchantId(item.merchant_id ? String(item.merchant_id) : (merchants[0]?.id ? String(merchants[0].id) : ''));
    setQuantity(item.suggested_qty || Math.max((item.low_stock_threshold || 5) * 2 - (item.quantity_in_stock || 0), 5));
    setLanguage(['en', 'te', 'hi'].includes(defaultLanguage) ? defaultLanguage : 'en');
    setCreatedOrderId(null);
    setError('');
  }, [open, item, defaultLanguage, merchants]);

  useEffect(() => {
    if (!open || !item?.product_id) return;
    let active = true;
    const loadPreview = async () => {
      setLoadingPreview(true);
      setError('');
      try {
        const res = await fetch('/api/orders/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            product_id: item.product_id,
            merchant_id: merchantId ? parseInt(merchantId, 10) : null,
            quantity: Math.max(1, parseInt(quantity, 10) || 1),
            language
          })
        });
        const data = await res.json();
        if (!active) return;
        if (!res.ok) throw new Error(data.error || t('orders.errPreviewFailed'));
        setMessageText(data.message_text || '');
        setApiConfigured(Boolean(data.whatsapp_api_configured));
      } catch (err) {
        if (active) setError(tError(err.message, 'orders.errPreviewFailed'));
      } finally {
        if (active) setLoadingPreview(false);
      }
    };
    const timer = setTimeout(loadPreview, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, item, merchantId, quantity, language, t, tError]);

  if (!open || !item) return null;

  const selectedMerchant = merchants.find(m => String(m.id) === String(merchantId));

  const ensureDraftOrder = async () => {
    if (createdOrderId) return createdOrderId;
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        product_id: item.product_id,
        merchant_id: merchantId ? parseInt(merchantId, 10) : null,
        notification_id: item.id && item.is_read !== undefined ? item.id : (item.notification_id || null),
        quantity: Math.max(1, parseInt(quantity, 10) || 1),
        language,
        message_text: messageText
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || t('orders.errCreateFailed'));
    setCreatedOrderId(data.order.id);
    return data.order.id;
  };

  const handleSaveDraft = async () => {
    if (!merchantId) {
      setError(t('orders.errSelectMerchant'));
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await ensureDraftOrder();
      showToast(t('orders.toastDraftSaved'));
      if (onOrderComplete) onOrderComplete();
      onClose();
    } catch (err) {
      setError(tError(err.message, 'orders.errCreateFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveAndSend = async (mode = 'auto') => {
    if (!merchantId) {
      setError(t('orders.errSelectMerchantApprove'));
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const orderId = await ensureDraftOrder();
      const res = await fetch(`/api/orders/${orderId}/approve-and-send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quantity: Math.max(1, parseInt(quantity, 10) || 1),
          language,
          message_text: messageText,
          mode
        })
      });
      const data = await res.json();

      if (data.whatsapp_url && (mode === 'whatsapp_link' || !apiConfigured)) {
        window.open(data.whatsapp_url, '_blank', 'noopener,noreferrer');
      }

      if (!res.ok) {
        const msg = tError(data.error, 'orders.errSendFailed');
        setError(msg);
        showToast(t('orders.toastSendFailed'), 'error');
        if (onOrderComplete) onOrderComplete();
        return;
      }

      showToast(t('orders.toastApproved'), data.sent ? 'success' : 'info');
      if (onOrderComplete) onOrderComplete();
      onClose();
    } catch (err) {
      setError(tError(err.message, 'orders.errSendFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="glass-panel w-full max-w-xl rounded-2xl p-6 border border-slate-700 shadow-2xl my-auto">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-500/15 border border-indigo-500/30 rounded-xl">
              <MessageSquare className="w-5 h-5 text-indigo-400" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">{t('orders.title')}</h3>
              <p className="text-[11px] text-slate-400">
                {t('orders.subtitlePrefix')} <strong className="text-amber-300">{t('orders.subtitleStrong')}</strong>{t('orders.subtitleSuffix')}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Product Summary */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-3.5 mb-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <Package className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <div className="font-bold text-white text-sm">{item.product_name}</div>
              <div className="text-slate-400">
                {t('orders.currentStock')} <span className="text-red-400 font-bold">{item.quantity_in_stock} {tUnit(item.unit)}</span>
                {' '}• {t('orders.minThreshold')} <span className="text-slate-200 font-semibold">{item.low_stock_threshold}</span>
              </div>
            </div>
          </div>
          {onSpeakReminder && (
            <button
              type="button"
              onClick={() => onSpeakReminder({
                productName: item.product_name,
                merchantName: selectedMerchant?.name || '',
                quantity,
                unit: item.unit || 'units'
              })}
              className="px-2.5 py-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-purple-300 flex items-center gap-1.5 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{t('common.speak')}</span>
            </button>
          )}
        </div>

        {error && (
          <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/25 text-red-300 p-3 rounded-xl text-xs mb-4">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 mb-4 text-xs">
          <div>
            <label className="block text-slate-300 font-medium mb-1">{t('orders.selectMerchantReq')}</label>
            <select
              value={merchantId}
              onChange={(e) => setMerchantId(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="">{t('orders.chooseMerchant')}</option>
              {merchants.map(m => (
                <option key={m.id} value={m.id}>
                  {m.name}{m.business_name ? ` (${m.business_name})` : ''} — {m.phone}
                </option>
              ))}
            </select>
            {merchants.length === 0 && (
              <p className="text-[11px] text-amber-400 mt-1">
                {t('orders.noMerchantsHint')}
              </p>
            )}
          </div>

          <div>
            <label className="block text-slate-300 font-medium mb-1">{t('orders.orderQuantityReq', { unit: tUnit(item.unit) })}</label>
            <input
              type="number"
              min="1"
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value, 10) || 1))}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white font-bold focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        </div>

        {/* Selected Merchant Card */}
        {selectedMerchant && (
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300 bg-indigo-950/20 border border-indigo-500/20 rounded-xl px-3.5 py-2.5 mb-4">
            <span className="flex items-center gap-1.5 font-semibold text-white">
              <Store className="w-3.5 h-3.5 text-indigo-400" />
              {selectedMerchant.name} {selectedMerchant.business_name ? `• ${selectedMerchant.business_name}` : ''}
            </span>
            <span className="flex items-center gap-1.5 font-mono text-emerald-400">
              <Phone className="w-3.5 h-3.5" />
              {selectedMerchant.phone}
            </span>
          </div>
        )}

        {/* Language Selector */}
        <div className="mb-3">
          <label className="text-slate-300 text-xs font-medium mb-1.5 flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-indigo-400" />
            {t('orders.messageLanguage')}
          </label>
          <div className="grid grid-cols-3 gap-2">
            {languages.map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLanguage(opt.id)}
                className={`py-2 px-2 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                  language === opt.id
                    ? 'bg-indigo-600 border-indigo-500 text-white'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {opt.native} ({opt.label})
              </button>
            ))}
          </div>
        </div>

        {/* Message Preview (Editable) */}
        <div className="mb-4">
          <div className="flex items-center justify-between mb-1">
            <label className="text-slate-300 text-xs font-medium">{t('orders.messagePreviewEditable')}</label>
            {loadingPreview && <span className="text-[11px] text-indigo-400">{t('orders.updatingPreview')}</span>}
          </div>
          <textarea
            rows={7}
            value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
            className="w-full bg-slate-950/70 border border-slate-700 rounded-xl p-3 text-xs text-slate-100 leading-relaxed focus:outline-none focus:ring-1 focus:ring-indigo-500 font-sans"
          />
        </div>

        {/* Delivery Status Notice */}
        <div className={`text-[11px] rounded-xl p-3 mb-5 border ${
          apiConfigured
            ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
            : 'bg-amber-500/10 border-amber-500/20 text-amber-300'
        }`}>
          {apiConfigured ? t('orders.apiConfiguredNotice') : t('orders.apiMissingNotice')}
        </div>

        {/* Actions */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            disabled={submitting || !merchantId}
            onClick={handleSaveDraft}
            className="py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {t('orders.savePendingBtn')}
          </button>

          {apiConfigured ? (
            <>
              <button
                type="button"
                disabled={submitting || !merchantId}
                onClick={() => handleApproveAndSend('whatsapp_link')}
                className="py-2.5 px-4 rounded-xl bg-emerald-700/30 hover:bg-emerald-700/40 border border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{t('orders.openWhatsAppBtn')}</span>
              </button>
              <button
                type="button"
                disabled={submitting || !merchantId}
                onClick={() => handleApproveAndSend('auto')}
                className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submitting ? t('common.sending') : t('orders.approveSendBtn')}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={submitting || !merchantId}
              onClick={() => handleApproveAndSend('whatsapp_link')}
              className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submitting ? t('common.approving') : t('orders.approveOpenWhatsAppBtn')}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default OrderApprovalModal;
