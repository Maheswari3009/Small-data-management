import React, { useState, useEffect } from 'react';
import {
  Bell, AlertTriangle, Check, CheckCheck, Volume2, MessageSquare,
  Phone, Store, ExternalLink, Clock, Package, Trash2
} from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import { useLanguage } from '../../context/LanguageContext';

const NotificationsTab = ({
  notifications = [],
  activeBranchId,
  activeBranchName,
  onMarkAsRead,
  onMarkAllRead,
  onSpeakNotification,
  onSpeakAll,
  onOpenOrderModal,
  ordersRefreshKey,
  showToast
}) => {
  const { t, tUnit, tError, formatDateTime, formatNumber } = useLanguage();
  const [scope, setScope] = useState('all'); // 'all' | 'current'
  const [showUnreadOnly, setShowUnreadOnly] = useState(false);
  const [orders, setOrders] = useState([]);
  const [deleteOrderTarget, setDeleteOrderTarget] = useState(null);

  const ORDER_STATUS_BADGE = {
    pending_approval: { label: t('notifications.statusPendingApproval'), cls: 'bg-amber-500/15 border-amber-500/30 text-amber-300' },
    approved: { label: t('notifications.statusApproved'), cls: 'bg-indigo-500/15 border-indigo-500/30 text-indigo-300' },
    whatsapp_opened: { label: t('notifications.statusWhatsappOpened'), cls: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300' },
    sent: { label: t('notifications.statusSentApi'), cls: 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400' },
    failed: { label: t('notifications.statusFailed'), cls: 'bg-red-500/15 border-red-500/30 text-red-400' }
  };

  const fetchOrders = async () => {
    try {
      const res = await fetch('/api/orders');
      if (res.ok) {
        const data = await res.json();
        setOrders(data.orders || []);
      }
    } catch (err) {
      console.error('Error loading orders:', err);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, [ordersRefreshKey]);

  const handleDeleteOrder = async () => {
    if (!deleteOrderTarget) return;
    try {
      const res = await fetch(`/api/orders/${deleteOrderTarget.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(t('notifications.toastOrderDeleteFailed'));
      showToast(t('notifications.toastOrderDeleted'));
      fetchOrders();
    } catch (err) {
      showToast(tError(err.message, 'notifications.toastOrderDeleteFailed'), 'error');
    } finally {
      setDeleteOrderTarget(null);
    }
  };

  const filtered = notifications.filter(n => {
    if (scope === 'current' && n.branch_id !== activeBranchId) return false;
    if (showUnreadOnly && n.is_read) return false;
    return true;
  });

  const unreadCount = notifications.filter(n => !n.is_read).length;

  return (
    <div className="space-y-6">
      {/* Low Stock Notifications */}
      <div className="glass-panel p-6 rounded-2xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2 flex-wrap">
              <Bell className="w-5 h-5 text-amber-400" />
              {t('notifications.title')}
              {unreadCount > 0 && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold">
                  {t('notifications.unreadBadge', { count: formatNumber(unreadCount) })}
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {t('notifications.subtitle')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl bg-slate-900 border border-slate-800 p-1 text-xs">
              <button
                onClick={() => setScope('all')}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${scope === 'all' ? 'bg-indigo-600 text-white' : 'text-slate-400'}`}
              >
                {t('notifications.allBranches')}
              </button>
              <button
                onClick={() => setScope('current')}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${scope === 'current' ? 'bg-indigo-600 text-white' : 'text-slate-400'}`}
              >
                {activeBranchName || t('common.branch')}
              </button>
            </div>

            <button
              onClick={() => setShowUnreadOnly(p => !p)}
              className={`px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                showUnreadOnly
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {t('notifications.unreadOnly')}
            </button>

            <button
              onClick={() => onSpeakAll(filtered.filter(n => !n.is_read), activeBranchName, scope === 'all')}
              className="px-3 py-2 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/30 text-purple-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" /> {t('notifications.speakAlerts')}
            </button>

            {unreadCount > 0 && (
              <button
                onClick={onMarkAllRead}
                className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" /> {t('notifications.markAllRead')}
              </button>
            )}
          </div>
        </div>

        <div className="space-y-3">
          {filtered.length === 0 ? (
            <div className="text-center py-12 border border-dashed border-slate-800 rounded-2xl bg-slate-950/30 text-slate-500 text-sm">
              {t('notifications.empty')}
            </div>
          ) : (
            filtered.map(n => (
              <div
                key={n.id}
                className={`p-4 rounded-2xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                  n.is_read
                    ? 'bg-slate-900/30 border-slate-800/60 text-slate-400'
                    : 'bg-amber-500/5 border-amber-500/25 shadow-sm'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className={`p-2 rounded-xl border shrink-0 ${
                    n.is_read
                      ? 'bg-slate-800/60 border-slate-700 text-slate-500'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                  }`}>
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-white">{n.product_name}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 font-semibold">
                        {n.branch_name}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-500/15 text-red-300 border border-red-500/25 font-bold">
                        {t('notifications.remainingLabel', {
                          qty: formatNumber(n.quantity_in_stock),
                          unit: tUnit(n.unit),
                          min: formatNumber(n.low_stock_threshold)
                        })}
                      </span>
                      {n.latest_order_status && (
                        <span className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${
                          (ORDER_STATUS_BADGE[n.latest_order_status] || ORDER_STATUS_BADGE.pending_approval).cls
                        }`}>
                          {t('notifications.orderStatusBadge', {
                            status: (ORDER_STATUS_BADGE[n.latest_order_status] || ORDER_STATUS_BADGE.pending_approval).label
                          })}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-300">{n.message}</p>
                    <div className="flex flex-wrap items-center gap-4 text-[11px] pt-1">
                      <span className="text-indigo-300 font-semibold flex items-center gap-1">
                        <Package className="w-3 h-3" />
                        {t('notifications.suggestedReorder', {
                          qty: formatNumber(n.suggested_qty),
                          unit: tUnit(n.unit)
                        })}
                      </span>
                      {n.merchant_name ? (
                        <span className="text-emerald-400 flex items-center gap-1.5">
                          <Store className="w-3 h-3" />
                          <strong>{n.merchant_name}</strong>
                          {n.merchant_phone && <span className="font-mono flex items-center gap-0.5"><Phone className="w-3 h-3" />{n.merchant_phone}</span>}
                        </span>
                      ) : (
                        <span className="text-slate-500 italic">{t('notifications.noMerchantLinkedYet')}</span>
                      )}
                      <span className="text-slate-500 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatDateTime(n.created_at)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    onClick={() => onOpenOrderModal(n)}
                    className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>{t('notifications.createOrder')}</span>
                  </button>
                  <button
                    onClick={() => onSpeakNotification(n, n.branch_name)}
                    className="p-2 rounded-xl bg-purple-500/15 hover:bg-purple-500/30 border border-purple-500/30 text-purple-300 cursor-pointer"
                    title={t('notifications.speakAlertTitle')}
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                  {!n.is_read && (
                    <button
                      onClick={() => onMarkAsRead(n.id)}
                      className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-amber-400 cursor-pointer"
                      title={t('notifications.markAsReadTitle')}
                    >
                      <Check className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Merchant Orders History */}
      <div className="glass-panel p-6 rounded-2xl">
        <h3 className="text-base font-bold text-white flex items-center gap-2 mb-4">
          <MessageSquare className="w-4 h-4 text-emerald-400" />
          {t('notifications.orderHistoryTitle')}
        </h3>
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/20">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/50 text-[11px] uppercase text-slate-400">
                <th className="py-3 px-4">{t('notifications.colProduct')}</th>
                <th className="py-3 px-4">{t('notifications.colMerchant')}</th>
                <th className="py-3 px-4 text-center">{t('notifications.colOrderQty')}</th>
                <th className="py-3 px-4 text-center">{t('notifications.colLanguage')}</th>
                <th className="py-3 px-4 text-center">{t('notifications.colStatus')}</th>
                <th className="py-3 px-4 text-right">{t('notifications.colCreated')}</th>
                <th className="py-3 px-4 text-center">{t('notifications.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-8 text-center text-slate-500">
                    {t('notifications.emptyOrders')}
                  </td>
                </tr>
              ) : (
                orders.map(o => {
                  const badge = ORDER_STATUS_BADGE[o.status] || ORDER_STATUS_BADGE.pending_approval;
                  return (
                    <tr key={o.id} className="hover:bg-slate-900/20">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-white">{o.product_name}</div>
                        <div className="text-[10px] text-slate-500">{o.branch_name}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-200">{o.merchant_name || '—'}</div>
                        <div className="text-[10px] font-mono text-emerald-400">{o.merchant_phone}</div>
                      </td>
                      <td className="py-3 px-4 text-center font-bold text-indigo-300">{formatNumber(o.quantity)} {tUnit(o.unit)}</td>
                      <td className="py-3 px-4 text-center uppercase text-slate-300">{o.language}</td>
                      <td className="py-3 px-4 text-center">
                        <span className={`text-[10px] px-2 py-0.5 rounded-full border font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                        {o.delivery_error && (
                          <div className="text-[10px] text-red-400 mt-1 max-w-[180px] mx-auto truncate" title={o.delivery_error}>
                            {o.delivery_error}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-400 whitespace-nowrap">{formatDateTime(o.created_at)}</td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {o.whatsapp_url && (
                            <a
                              href={o.whatsapp_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/25"
                              title={t('notifications.openWhatsAppTitle')}
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            onClick={() => setDeleteOrderTarget(o)}
                            className="p-1.5 rounded-lg text-red-400 hover:bg-red-950/40 cursor-pointer"
                            title={t('notifications.deleteOrderTitle')}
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
        open={Boolean(deleteOrderTarget)}
        title={t('notifications.confirmDeleteOrderTitle')}
        message={t('notifications.confirmDeleteOrderMsg', {
          name: deleteOrderTarget?.product_name || '',
          qty: deleteOrderTarget?.quantity ?? 0,
          unit: tUnit(deleteOrderTarget?.unit)
        })}
        confirmText={t('common.delete')}
        onConfirm={handleDeleteOrder}
        onCancel={() => setDeleteOrderTarget(null)}
      />
    </div>
  );
};

export default NotificationsTab;
