import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts';
import {
  LayoutDashboard, Package, Boxes, ShoppingCart, Users, Truck,
  FileUp, Bell, FileBarChart2, Settings, LogOut, Store,
  Building2, ChevronDown, Plus, Menu, X, Volume2, VolumeX,
  Square, IndianRupee, ShoppingBag, AlertTriangle,
  Clock, MessageSquare, CheckCircle2, AlertCircle, Globe
} from 'lucide-react';
import { useVoiceAlert } from '../hooks/useVoiceAlert';
import { getTodayISTInput } from '../utils/datetime';
import { calculateMarginPricing } from '../utils/pricing';
import ProductsInventoryTab from '../components/owner/ProductsInventoryTab';
import SalesTab from '../components/owner/SalesTab';
import WorkersTab from '../components/owner/WorkersTab';
import MerchantsTab from '../components/owner/MerchantsTab';
import PurchaseBillTab from '../components/owner/PurchaseBillTab';
import NotificationsTab from '../components/owner/NotificationsTab';
import ReportsTab from '../components/owner/ReportsTab';
import SettingsTab from '../components/owner/SettingsTab';
import OrderApprovalModal from '../components/owner/OrderApprovalModal';

const CHART_COLORS = ['#6366f1', '#a855f7', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#f43f5e', '#14b8a6'];

const EMPTY_PRODUCT_FORM = {
  name: '',
  category: '',
  cost_price: '',
  selling_price: '',
  quantity_in_stock: '',
  low_stock_threshold: '5',
  reorder_quantity: '',
  unit: 'units',
  merchant_id: '',
  sku: '',
  branch_id: ''
};

const OwnerDashboard = () => {
  const { user, logout, updatePreferences } = useAuth();
  const {
    language: appLanguage,
    syncFromUserIfUnset,
    meta: langMeta,
    t,
    tUnit,
    tError,
    formatDate,
    formatCurrency,
    formatNumber
  } = useLanguage();

  // Sync user's DB preference only if no language is already saved in localStorage
  useEffect(() => {
    if (user?.voice_language) {
      syncFromUserIfUnset(user.voice_language);
    }
  }, [user?.voice_language, syncFromUserIfUnset]);

  const NAV_ITEMS = [
    { id: 'overview', label: t('nav.overview'), icon: LayoutDashboard },
    { id: 'products', label: t('nav.products'), icon: Package },
    { id: 'inventory', label: t('nav.inventory'), icon: Boxes },
    { id: 'sales', label: t('nav.sales'), icon: ShoppingCart },
    { id: 'workers', label: t('nav.workers'), icon: Users },
    { id: 'merchants', label: t('nav.merchants'), icon: Truck },
    { id: 'bills', label: t('nav.bills'), icon: FileUp },
    { id: 'notifications', label: t('nav.notifications'), icon: Bell },
    { id: 'reports', label: t('nav.reports'), icon: FileBarChart2 },
    { id: 'settings', label: t('nav.settings'), icon: Settings }
  ];

  // Navigation & layout
  const [activeTab, setActiveTab] = useState('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [branchDropdownOpen, setBranchDropdownOpen] = useState(false);

  // Toast
  const [toast, setToast] = useState({ type: '', text: '' });
  const showToast = useCallback((text, type = 'success') => {
    setToast({ text, type });
    setTimeout(() => setToast({ text: '', type: '' }), 5500);
  }, []);

  // Voice Engine synchronized with global app language (never silently switches languages)
  const {
    isSpeaking,
    enabled: voiceEnabled,
    lastError: voiceError,
    lastPlayedInfo: voiceLastPlayedInfo,
    serverTtsConfigured,
    serverTtsProvider,
    availableLanguages,
    detectedVoices,
    browserInfo,
    voicesChangedCount,
    stop: stopSpeaking,
    speakProductAlert,
    speakNotification,
    speakAllAlerts,
    speakSaleAlert,
    speakOrderReminder,
    testVoice,
    refreshVoices
  } = useVoiceAlert(
    user?.voice_enabled ?? true,
    appLanguage,
    (errMsg) => showToast(errMsg, 'error'),
    (okMsg) => showToast(okMsg, 'success')
  );

  const targetProfitMargin = user?.target_profit_margin ?? 40;

  // Data States
  const [branches, setBranches] = useState([]);
  const [activeBranchId, setActiveBranchId] = useState(null);
  const [shop, setShop] = useState(null);
  const [products, setProducts] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [merchants, setMerchants] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [allBranchAlerts, setAllBranchAlerts] = useState([]);
  const [todaySalesSnapshot, setTodaySalesSnapshot] = useState({ worker_totals: [], overall: { total_sales: 0, total_transactions: 0 } });
  const [summary, setSummary] = useState({
    today: { revenue: 0, cost: 0, profit: 0, units_sold: 0 },
    thisMonth: { revenue: 0, cost: 0, profit: 0, units_sold: 0 },
    total: { revenue: 0, cost: 0, profit: 0, units_sold: 0, estimated_sales_count: 0 },
    inventoryExpected: { purchase_cost: 0, selling_value: 0, markup_percent: 40, expected_profit: 0, expected_selling_value: 0, at_cost_product_count: 0 },
    chartData: []
  });

  // Modals & forms
  const [showAddBranch, setShowAddBranch] = useState(false);
  const [branchForm, setBranchForm] = useState({ shop_name: '', branch_name: '', address: '', contact: '', tax_id: '', hours: '' });
  const [shopForm, setShopForm] = useState({ shop_name: '', branch_name: '', address: '', contact: '', tax_id: '', hours: '' });
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [productForm, setProductForm] = useState(EMPTY_PRODUCT_FORM);
  const [editingProduct, setEditingProduct] = useState(null);
  const [orderModalItem, setOrderModalItem] = useState(null);
  const [ordersRefreshKey, setOrdersRefreshKey] = useState(0);

  // Load all dashboard data
  const fetchDashboardData = useCallback(async (targetBranchId = null) => {
    try {
      const branchesRes = await fetch('/api/branches');
      let currentActiveId = targetBranchId;
      if (branchesRes.ok) {
        const bData = await branchesRes.json();
        setBranches(bData.branches || []);
        if (!currentActiveId) currentActiveId = bData.active_branch_id;
        setActiveBranchId(currentActiveId);
      }

      const q = currentActiveId ? `?branch_id=${currentActiveId}` : '';

      const [
        allAlertsRes,
        shopRes,
        prodRes,
        workersRes,
        merchRes,
        notifRes,
        summaryRes,
        todaySalesRes
      ] = await Promise.all([
        fetch('/api/branches/all-stock-alerts'),
        fetch(`/api/shop${q}`),
        fetch(`/api/products${q}`),
        fetch('/api/shop/workers'),
        fetch('/api/merchants'),
        fetch('/api/notifications?all_branches=true'),
        fetch(`/api/sales/summary${q}`),
        fetch(`/api/sales/records${q}&scope=today`)
      ]);

      if (allAlertsRes.ok) {
        const aData = await allAlertsRes.json();
        setAllBranchAlerts(aData.alerts || []);
      }
      if (shopRes.ok) {
        const sData = await shopRes.json();
        setShop(sData);
        setShopForm({
          shop_name: sData.shop_name || '',
          branch_name: sData.branch_name || 'Main Branch',
          address: sData.address || '',
          contact: sData.contact || '',
          tax_id: sData.tax_id || '',
          hours: sData.hours || ''
        });
        setBranchForm(prev => ({ ...prev, shop_name: sData.shop_name || '' }));
      }
      if (prodRes.ok) setProducts(await prodRes.json());
      if (workersRes.ok) setWorkers(await workersRes.json());
      if (merchRes.ok) setMerchants(await merchRes.json());
      if (notifRes.ok) setNotifications(await notifRes.json());
      if (summaryRes.ok) setSummary(await summaryRes.json());
      if (todaySalesRes.ok) setTodaySalesSnapshot(await todaySalesRes.json());
    } catch (err) {
      console.error('Error loading dashboard data:', err);
    }
  }, []);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  useEffect(() => {
    if (activeTab === 'overview' && activeBranchId) {
      fetchDashboardData(activeBranchId);
    }
  }, [activeTab, activeBranchId, fetchDashboardData]);

  // Branch switch
  const handleSwitchBranch = async (branchId) => {
    try {
      const res = await fetch(`/api/branches/switch/${branchId}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('owner.toastSwitchFailed'));
      setActiveBranchId(branchId);
      setBranchDropdownOpen(false);
      showToast(t('owner.toastSwitchedBranch', { branch: data.branch?.branch_name || t('common.branch') }));
      fetchDashboardData(branchId);
    } catch (err) {
      showToast(tError(err.message, 'owner.toastSwitchFailed'), 'error');
    }
  };

  // Add branch
  const handleAddBranch = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/branches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(branchForm)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('owner.toastCreateBranchFailed'));
      showToast(t('owner.toastBranchCreated', { branch: branchForm.branch_name }));
      setShowAddBranch(false);
      setBranchForm({ shop_name: shop?.shop_name || '', branch_name: '', address: '', contact: '', tax_id: '', hours: '' });
      if (data.branch?.id) {
        handleSwitchBranch(data.branch.id);
      } else {
        fetchDashboardData();
      }
    } catch (err) {
      showToast(tError(err.message, 'owner.toastCreateBranchFailed'), 'error');
    }
  };

  // Update shop details
  const handleUpdateShop = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/shop', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...shopForm, branch_id: activeBranchId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('owner.toastUpdateShopFailed'));
      showToast(t('owner.toastShopUpdated'));
      fetchDashboardData(activeBranchId);
    } catch (err) {
      showToast(tError(err.message, 'owner.toastUpdateShopFailed'), 'error');
    }
  };

  // Add product
  const handleAddProduct = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: productForm.name,
          category: productForm.category,
          cost_price: parseFloat(productForm.cost_price),
          selling_price: parseFloat(productForm.selling_price),
          quantity_in_stock: parseInt(productForm.quantity_in_stock, 10),
          low_stock_threshold: parseInt(productForm.low_stock_threshold || '5', 10),
          reorder_quantity: parseInt(productForm.reorder_quantity || '0', 10),
          unit: productForm.unit || 'units',
          merchant_id: productForm.merchant_id || null,
          sku: productForm.sku || '',
          branch_id: productForm.branch_id || activeBranchId
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('owner.toastAddProductFailed'));
      showToast(t('owner.toastProductAdded'));
      setShowAddProduct(false);
      setProductForm(EMPTY_PRODUCT_FORM);
      fetchDashboardData(activeBranchId);
    } catch (err) {
      showToast(tError(err.message, 'owner.toastAddProductFailed'), 'error');
    }
  };

  // Edit product
  const handleEditProduct = async (e) => {
    e.preventDefault();
    if (!editingProduct) return;
    try {
      const res = await fetch(`/api/products/${editingProduct.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editingProduct.name,
          category: editingProduct.category,
          cost_price: parseFloat(editingProduct.cost_price),
          selling_price: parseFloat(editingProduct.selling_price),
          quantity_in_stock: parseInt(editingProduct.quantity_in_stock, 10),
          low_stock_threshold: parseInt(editingProduct.low_stock_threshold || '5', 10),
          reorder_quantity: parseInt(editingProduct.reorder_quantity || '0', 10),
          unit: editingProduct.unit || 'units',
          merchant_id: editingProduct.merchant_id || '',
          sku: editingProduct.sku || ''
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('owner.toastUpdateProductFailed'));
      showToast(t('owner.toastProductUpdated'));
      setEditingProduct(null);
      fetchDashboardData(activeBranchId);
    } catch (err) {
      showToast(tError(err.message, 'owner.toastUpdateProductFailed'), 'error');
    }
  };

  // Apply bulk markup
  const handleApplyMarkupToAtCost = async () => {
    try {
      const res = await fetch('/api/products/apply-markup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branch_id: activeBranchId,
          markup_percent: targetProfitMargin,
          mode: 'at_cost'
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('owner.toastApplyMarkupFailed'));
      showToast(t('owner.toastMarkupApplied', { percent: targetProfitMargin }));
      fetchDashboardData(activeBranchId);
    } catch (err) {
      showToast(tError(err.message, 'owner.toastApplyMarkupFailed'), 'error');
    }
  };

  // Delete product
  const handleDeleteProduct = async (product) => {
    try {
      const res = await fetch(`/api/products/${product.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('owner.toastDeleteProductFailed'));
      showToast(t('owner.toastProductDeleted', { name: product.name }));
      fetchDashboardData(activeBranchId);
    } catch (err) {
      showToast(tError(err.message, 'owner.toastDeleteProductFailed'), 'error');
    }
  };

  // Mark notification read / all read
  const handleMarkAsRead = async (id) => {
    try {
      const res = await fetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      if (res.ok) fetchDashboardData(activeBranchId);
    } catch (err) {
      console.error(err);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      const res = await fetch('/api/notifications/read-all', { method: 'PATCH' });
      if (res.ok) {
        showToast(t('owner.toastAllRead'));
        fetchDashboardData(activeBranchId);
      }
    } catch {
      showToast(t('owner.toastMarkReadFailed'), 'error');
    }
  };

  // Quick toggle voice enabled (persisted to DB)
  const handleToggleVoiceEnabled = async () => {
    try {
      await updatePreferences({ voice_enabled: !voiceEnabled });
      showToast(!voiceEnabled ? t('owner.toastVoiceEnabled') : t('owner.toastVoiceMuted'));
    } catch (err) {
      showToast(tError(err.message), 'error');
    }
  };

  // Computed helpers
  const activeBranch = branches.find(b => b.id === activeBranchId) || shop;
  const unreadCount = notifications.filter(n => !n.is_read).length;
  const currentLowStock = products.filter(p => p.quantity_in_stock <= p.low_stock_threshold);
  const productKeys = Array.from(new Set(summary.chartData.flatMap(d => Object.keys(d).filter(k => k !== 'month'))));

  const handleNavigate = (tabId) => {
    setActiveTab(tabId);
    setMobileNavOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#030712] text-slate-100 flex font-outfit">
      {/* Toast Notification */}
      {toast.text && (
        <div className={`fixed bottom-5 right-5 z-[80] flex items-center gap-2.5 px-4 py-3 rounded-xl border shadow-2xl text-xs font-medium max-w-sm ${
          toast.type === 'error'
            ? 'bg-red-950/95 border-red-500/40 text-red-200'
            : toast.type === 'info'
              ? 'bg-indigo-950/95 border-indigo-500/40 text-indigo-200'
              : 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
        }`}>
          {toast.type === 'error'
            ? <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
            : <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-40 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* SIDEBAR NAVIGATION */}
      <aside className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-64 glass-panel border-r border-slate-800/80 flex flex-col transition-transform duration-200 ${
        mobileNavOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
      }`}>
        <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 bg-indigo-500/15 border border-indigo-500/30 rounded-xl shrink-0">
              <Store className="w-5 h-5 text-indigo-400" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-bold text-white truncate">{shop?.shop_name || t('app.name')}</h1>
              <p className="text-[10px] text-indigo-300 truncate">{activeBranch?.branch_name || t('app.defaultBranch')}</p>
            </div>
          </div>
          <button
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map(item => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const badge = item.id === 'notifications' && unreadCount > 0 ? unreadCount : null;
            return (
              <button
                key={item.id}
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {badge !== null && (
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                    active ? 'bg-white text-indigo-700' : 'bg-amber-500 text-slate-950'
                  }`}>
                    {formatNumber(badge)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer */}
        <div className="p-4 border-t border-slate-800/80 space-y-3">
          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 text-[11px]">
            <div className="font-semibold text-white truncate">{user?.name}</div>
            <div className="text-slate-400 truncate font-mono text-[10px]">{user?.email}</div>
            <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-800 text-[10px] text-slate-400">
              <span className="flex items-center gap-1"><Clock className="w-3 h-3 text-indigo-400" /> {t('app.timezoneShort')}</span>
              <span className="flex items-center gap-1 text-purple-300"><Globe className="w-3 h-3" /> {langMeta.short}</span>
            </div>
          </div>

          <button
            onClick={logout}
            className="w-full py-2 px-3 rounded-xl bg-red-950/20 hover:bg-red-950/40 border border-red-900/30 text-red-400 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{t('nav.signOut')}</span>
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* TOP HEADER */}
        <header className="glass-panel sticky top-0 z-30 px-4 sm:px-6 py-3 border-b border-slate-800/80">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setMobileNavOpen(true)}
                className="lg:hidden p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>

              {/* Branch Switcher */}
              <div className="relative">
                <button
                  onClick={() => setBranchDropdownOpen(p => !p)}
                  className="flex items-center gap-2 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-xl text-xs cursor-pointer"
                >
                  <Building2 className="w-4 h-4 text-indigo-400 shrink-0" />
                  <span className="font-bold text-white truncate max-w-[140px] sm:max-w-[220px]">
                    {activeBranch?.branch_name || t('app.defaultBranch')}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                </button>

                {branchDropdownOpen && (
                  <div className="absolute left-0 mt-2 w-72 glass-panel rounded-2xl p-3 border border-slate-700 shadow-2xl z-50">
                    <div className="flex items-center justify-between px-2 pb-2 mb-2 border-b border-slate-800">
                      <span className="text-[11px] font-bold text-slate-400 uppercase">{t('common.branches')} ({formatNumber(branches.length)})</span>
                      <button
                        onClick={() => { setShowAddBranch(true); setBranchDropdownOpen(false); }}
                        className="text-xs text-indigo-400 hover:text-indigo-300 font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> {t('common.add')}
                      </button>
                    </div>
                    <div className="max-h-56 overflow-y-auto space-y-1">
                      {branches.map(b => (
                        <button
                          key={b.id}
                          onClick={() => handleSwitchBranch(b.id)}
                          className={`w-full text-left p-2.5 rounded-xl border text-xs cursor-pointer ${
                            b.id === activeBranchId
                              ? 'bg-indigo-600/20 border-indigo-500/40 text-white'
                              : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">{b.branch_name}</span>
                            {b.low_stock_count > 0 && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold">
                                {formatNumber(b.low_stock_count)} {t('common.low')}
                              </span>
                            )}
                          </div>
                          {b.address && <p className="text-[10px] text-slate-400 truncate mt-0.5">{b.address}</p>}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <span className="hidden md:inline-flex items-center gap-1 text-[11px] text-slate-400 bg-slate-900/80 border border-slate-800 px-2.5 py-1 rounded-lg">
                <Clock className="w-3 h-3 text-indigo-400" />
                {formatDate(getTodayISTInput())} • {t('app.timezoneShort')}
              </span>
            </div>

            {/* Right Controls */}
            <div className="flex items-center gap-2">
              {isSpeaking ? (
                <button
                  onClick={stopSpeaking}
                  className="px-3 py-1.5 rounded-xl bg-red-600/20 border border-red-500/40 text-red-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span className="hidden sm:inline">{t('common.stop')}</span>
                </button>
              ) : (
                <button
                  onClick={() => speakAllAlerts(allBranchAlerts, activeBranch?.branch_name, true)}
                  className="px-3 py-1.5 rounded-xl bg-purple-600/15 hover:bg-purple-600/25 border border-purple-500/30 text-purple-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  title={t('owner.voiceAlertTitle')}
                >
                  <Volume2 className="w-4 h-4" />
                  <span className="hidden sm:inline">{t('owner.voiceAlertBtn', { lang: langMeta.short })}</span>
                </button>
              )}

              <button
                onClick={handleToggleVoiceEnabled}
                className={`p-2 rounded-xl border cursor-pointer ${
                  voiceEnabled
                    ? 'bg-slate-900 border-slate-800 text-emerald-400'
                    : 'bg-red-950/30 border-red-900/40 text-red-400'
                }`}
                title={voiceEnabled ? t('owner.disableVoiceTitle') : t('owner.enableVoiceTitle')}
              >
                {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>

              <button
                onClick={() => handleNavigate('notifications')}
                className={`p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 relative cursor-pointer ${
                  unreadCount > 0 ? 'text-amber-400 border-amber-500/30' : 'text-slate-300'
                }`}
                title={t('owner.openNotificationsTitle')}
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-500 text-slate-950 text-[9px] font-bold flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </header>

        {/* TAB BODY */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-6">
          {/* 1. OVERVIEW */}
          {activeTab === 'overview' && (
            <>
              {/* KPI Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="glass-card p-5 rounded-2xl flex items-center gap-4">
                  <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl">
                    <IndianRupee className="w-6 h-6 text-emerald-400" />
                  </div>
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">{t('owner.todaySalesTitle')}</span>
                    <h3 className="text-xl font-bold text-white font-mono mt-0.5">{formatCurrency(summary.today?.revenue || 0)}</h3>
                    <p className="text-[11px] text-emerald-400">{t('owner.dailyProfit', { amount: formatCurrency(summary.today?.profit || 0) })}</p>
                    {(summary.today?.estimated_profit || 0) > 0 && (
                      <p className="text-[10px] text-amber-300 font-mono">
                        {t('owner.estMarkup', { percent: targetProfitMargin, amount: formatCurrency(summary.today.estimated_profit) })}
                      </p>
                    )}
                  </div>
                </div>

                <div className="glass-card p-5 rounded-2xl flex items-center gap-4">
                  <div className="p-3 bg-purple-500/10 border border-purple-500/20 rounded-xl">
                    <ShoppingBag className="w-6 h-6 text-purple-400" />
                  </div>
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                      {t('owner.expectedProfitStock')}
                    </span>
                    <h3 className="text-xl font-bold text-emerald-400 font-mono mt-0.5">
                      {formatCurrency(summary.inventoryExpected?.expected_profit || 0)}
                    </h3>
                    <p className="text-[11px] text-slate-300">
                      {t('owner.costLabel')} <strong className="font-mono">{formatCurrency(summary.inventoryExpected?.purchase_cost || 0)}</strong>
                    </p>
                    <p className="text-[10px] text-indigo-300 font-mono">
                      {t('owner.sellValueMarkup', {
                        percent: summary.inventoryExpected?.markup_percent ?? targetProfitMargin,
                        amount: formatCurrency(summary.inventoryExpected?.expected_selling_value || 0)
                      })}
                    </p>
                  </div>
                </div>

                <div className="glass-card p-5 rounded-2xl flex items-center gap-4 cursor-pointer" onClick={() => handleNavigate('notifications')}>
                  <div className={`p-3 rounded-xl border ${
                    allBranchAlerts.length > 0
                      ? 'bg-amber-500/10 border-amber-500/25 text-amber-400'
                      : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
                  }`}>
                    <AlertTriangle className="w-6 h-6" />
                  </div>
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">{t('owner.lowStockAlerts')}</span>
                    <h3 className="text-xl font-bold text-white mt-0.5">{t('owner.itemsCount', { count: formatNumber(allBranchAlerts.length) })}</h3>
                    <p className="text-[11px] text-amber-400">{t('owner.branchesTapReview', { count: formatNumber(branches.length) })}</p>
                  </div>
                </div>
              </div>

              {/* Quick Actions */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: t('owner.quickUploadBill'), icon: FileUp, tab: 'bills', cls: 'text-emerald-400' },
                  { label: t('owner.quickRecordSale'), icon: ShoppingCart, tab: 'sales', cls: 'text-indigo-400' },
                  { label: t('owner.quickAddMerchant'), icon: Truck, tab: 'merchants', cls: 'text-purple-400' },
                  { label: t('owner.quickViewReports'), icon: FileBarChart2, tab: 'reports', cls: 'text-amber-400' }
                ].map(q => {
                  const Icon = q.icon;
                  return (
                    <button
                      key={q.tab}
                      onClick={() => handleNavigate(q.tab)}
                      className="glass-card p-4 rounded-xl flex items-center gap-3 text-left cursor-pointer"
                    >
                      <Icon className={`w-5 h-5 ${q.cls}`} />
                      <span className="text-xs font-bold text-white">{q.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Chart + Worker Today Snapshot */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-8 glass-panel p-6 rounded-2xl">
                  <h2 className="text-base font-bold text-white mb-1">{t('owner.monthlyUnitsTrend')}</h2>
                  <p className="text-xs text-slate-400 mb-4">{t('owner.istCalendar', { branch: activeBranch?.branch_name || t('app.activeBranch') })}</p>
                  {summary.chartData.length === 0 ? (
                    <div className="h-64 flex items-center justify-center text-xs text-slate-500">
                      {t('owner.noSalesChartData')}
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height={280}>
                      <BarChart data={summary.chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                        <XAxis dataKey="month" stroke="#94a3b8" fontSize={11} />
                        <YAxis stroke="#94a3b8" fontSize={11} />
                        <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#fff' }} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        {productKeys.map((k, idx) => (
                          <Bar key={k} dataKey={k} fill={CHART_COLORS[idx % CHART_COLORS.length]} radius={[4, 4, 0, 0]} />
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>

                <div className="lg:col-span-4 glass-panel p-6 rounded-2xl flex flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-bold text-white">{t('owner.todaysWorkers')}</h2>
                    <button onClick={() => handleNavigate('sales')} className="text-xs text-indigo-400 hover:text-indigo-300 cursor-pointer">
                      {t('common.viewAll')}
                    </button>
                  </div>
                  <div className="space-y-2.5 flex-1">
                    {(todaySalesSnapshot.worker_totals || []).length === 0 ? (
                      <p className="text-xs text-slate-500 py-8 text-center">{t('owner.noSalesToday')}</p>
                    ) : (
                      todaySalesSnapshot.worker_totals.map(w => (
                        <div key={String(w.worker_id ?? 'del')} className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 flex items-center justify-between">
                          <div>
                            <div className="text-xs font-bold text-white">{w.worker_name}</div>
                            <div className="text-[10px] text-slate-400">
                              {t('owner.salesAndUnits', { txns: formatNumber(w.total_transactions), units: formatNumber(w.total_units) })}
                            </div>
                          </div>
                          <div className="text-right">
                            <span className="text-xs font-mono font-bold text-emerald-400 block">{formatCurrency(w.total_sales)}</span>
                            <span className="text-[10px] font-mono text-indigo-300">{t('owner.profitAmount', { amount: formatCurrency(w.total_profit || 0) })}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Low-stock Quick Reorder List */}
              {currentLowStock.length > 0 && (
                <div className="glass-panel p-6 rounded-2xl border border-amber-500/20">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-bold text-white flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-400" />
                      {t('owner.lowStockAttention', { count: formatNumber(currentLowStock.length) })}
                    </h2>
                    <button
                      onClick={() => speakAllAlerts(currentLowStock, activeBranch?.branch_name, false)}
                      className="px-3 py-1.5 rounded-lg bg-purple-600/20 border border-purple-500/30 text-purple-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" /> {t('common.speak')}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {currentLowStock.slice(0, 6).map(p => (
                      <div key={p.id} className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">{p.name}</div>
                          <div className="text-[11px] text-red-400">
                            {t('owner.remainingOfMin', {
                              qty: formatNumber(p.quantity_in_stock),
                              min: formatNumber(p.low_stock_threshold),
                              unit: tUnit(p.unit)
                            })}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {p.merchant_name ? t('owner.supplierLabel', { name: p.merchant_name }) : t('common.noMerchantLinked')}
                          </div>
                        </div>
                        <button
                          onClick={() => setOrderModalItem({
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
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold shrink-0 flex items-center gap-1 cursor-pointer"
                        >
                          <MessageSquare className="w-3 h-3" /> {t('common.order')}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* 2. PRODUCTS */}
          {activeTab === 'products' && (
            <ProductsInventoryTab
              mode="products"
              products={products}
              activeBranchName={activeBranch?.branch_name}
              targetProfitMarkup={targetProfitMargin}
              onApplyMarkupAtCost={handleApplyMarkupToAtCost}
              onAddProduct={() => { setProductForm({ ...EMPTY_PRODUCT_FORM, branch_id: activeBranchId || '' }); setShowAddProduct(true); }}
              onEditProduct={(p) => setEditingProduct({ ...p, merchant_id: p.merchant_id || '' })}
              onDeleteProduct={handleDeleteProduct}
              onSpeakProduct={(p) => speakProductAlert(p, activeBranch?.branch_name)}
              onSpeakAllLow={() => speakAllAlerts(currentLowStock, activeBranch?.branch_name, false)}
              onOpenOrderModal={(item) => setOrderModalItem(item)}
            />
          )}

          {/* 3. INVENTORY */}
          {activeTab === 'inventory' && (
            <ProductsInventoryTab
              mode="inventory"
              products={products}
              activeBranchName={activeBranch?.branch_name}
              targetProfitMarkup={targetProfitMargin}
              onApplyMarkupAtCost={handleApplyMarkupToAtCost}
              onAddProduct={() => { setProductForm({ ...EMPTY_PRODUCT_FORM, branch_id: activeBranchId || '' }); setShowAddProduct(true); }}
              onEditProduct={(p) => setEditingProduct({ ...p, merchant_id: p.merchant_id || '' })}
              onDeleteProduct={handleDeleteProduct}
              onSpeakProduct={(p) => speakProductAlert(p, activeBranch?.branch_name)}
              onSpeakAllLow={() => speakAllAlerts(currentLowStock, activeBranch?.branch_name, false)}
              onOpenOrderModal={(item) => setOrderModalItem(item)}
            />
          )}

          {/* 4. SALES */}
          {activeTab === 'sales' && (
            <SalesTab
              activeBranchId={activeBranchId}
              activeBranchName={activeBranch?.branch_name}
              workers={workers}
              products={products}
              onSaleRecorded={(saleData) => {
                fetchDashboardData(activeBranchId);
                if (saleData?.low_stock_alert) {
                  setTimeout(() => {
                    speakProductAlert({
                      name: saleData.low_stock_alert.product_name,
                      quantity_in_stock: saleData.low_stock_alert.remaining_stock,
                      unit: saleData.low_stock_alert.unit
                    }, activeBranch?.branch_name);
                  }, 2500);
                }
              }}
              onSpeakSale={speakSaleAlert}
              showToast={showToast}
            />
          )}

          {/* 5. WORKERS */}
          {activeTab === 'workers' && (
            <WorkersTab
              workers={workers}
              branches={branches}
              activeBranchId={activeBranchId}
              onRefresh={() => fetchDashboardData(activeBranchId)}
              showToast={showToast}
            />
          )}

          {/* 6. MERCHANTS */}
          {activeTab === 'merchants' && (
            <MerchantsTab
              merchants={merchants}
              allProducts={products}
              onRefresh={() => fetchDashboardData(activeBranchId)}
              showToast={showToast}
            />
          )}

          {/* 7. PURCHASE BILLS */}
          {activeTab === 'bills' && (
            <PurchaseBillTab
              activeBranchId={activeBranchId}
              activeBranchName={activeBranch?.branch_name}
              targetProfitMargin={targetProfitMargin}
              products={products}
              merchants={merchants}
              onInventoryUpdated={() => fetchDashboardData(activeBranchId)}
              showToast={showToast}
            />
          )}

          {/* 8. NOTIFICATIONS */}
          {activeTab === 'notifications' && (
            <NotificationsTab
              notifications={notifications}
              activeBranchId={activeBranchId}
              activeBranchName={activeBranch?.branch_name}
              onMarkAsRead={handleMarkAsRead}
              onMarkAllRead={handleMarkAllRead}
              onSpeakNotification={speakNotification}
              onSpeakAll={speakAllAlerts}
              onOpenOrderModal={(n) => setOrderModalItem(n)}
              ordersRefreshKey={ordersRefreshKey}
              showToast={showToast}
            />
          )}

          {/* 9. REPORTS */}
          {activeTab === 'reports' && (
            <ReportsTab
              activeBranchId={activeBranchId}
              activeBranchName={activeBranch?.branch_name}
            />
          )}

          {/* 10. SETTINGS */}
          {activeTab === 'settings' && (
            <SettingsTab
              user={user}
              shopForm={shopForm}
              setShopForm={setShopForm}
              onUpdateShop={handleUpdateShop}
              branches={branches}
              activeBranchId={activeBranchId}
              onSwitchBranch={handleSwitchBranch}
              onOpenAddBranch={() => setShowAddBranch(true)}
              voiceEnabled={voiceEnabled}
              voiceLanguage={appLanguage}
              voiceError={voiceError}
              serverTtsConfigured={serverTtsConfigured}
              serverTtsProvider={serverTtsProvider}
              availableLanguages={availableLanguages}
              detectedVoices={detectedVoices}
              lastPlayedInfo={voiceLastPlayedInfo}
              browserInfo={browserInfo}
              voicesChangedCount={voicesChangedCount}
              onSavePreferences={updatePreferences}
              onTestVoice={testVoice}
              onRefreshVoices={refreshVoices}
              showToast={showToast}
            />
          )}
        </main>
      </div>

      {/* ADD BRANCH MODAL */}
      {showAddBranch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="glass-panel w-full max-w-md rounded-2xl p-6 border border-slate-700 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Building2 className="w-5 h-5 text-indigo-400" /> {t('owner.addNewBranch')}
              </h3>
              <button onClick={() => setShowAddBranch(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddBranch} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">{t('owner.branchNameReq')}</label>
                <input type="text" required value={branchForm.branch_name} onChange={(e) => setBranchForm({ ...branchForm, branch_name: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">{t('owner.shopNameReq')}</label>
                <input type="text" required value={branchForm.shop_name} onChange={(e) => setBranchForm({ ...branchForm, shop_name: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">{t('owner.addressLabel')}</label>
                <input type="text" value={branchForm.address} onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.contactPhoneReq')}</label>
                  <input type="text" required value={branchForm.contact} onChange={(e) => setBranchForm({ ...branchForm, contact: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.gstinLabel')}</label>
                  <input type="text" value={branchForm.tax_id} onChange={(e) => setBranchForm({ ...branchForm, tax_id: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
                </div>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">{t('owner.operatingHours')}</label>
                <input type="text" placeholder={t('owner.hoursPlaceholder')} value={branchForm.hours} onChange={(e) => setBranchForm({ ...branchForm, hours: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
              </div>
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setShowAddBranch(false)} className="flex-1 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 cursor-pointer">{t('common.cancel')}</button>
                <button type="submit" className="flex-1 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer">{t('owner.createBranch')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD PRODUCT MODAL */}
      {showAddProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="glass-panel w-full max-w-lg rounded-2xl p-6 border border-slate-700 shadow-2xl my-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-white">{t('owner.addNewProduct')}</h3>
              <button onClick={() => setShowAddProduct(false)} className="text-slate-400 hover:text-white cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleAddProduct} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">{t('common.branch')}</label>
                  <select value={productForm.branch_id || activeBranchId || ''} onChange={(e) => setProductForm({ ...productForm, branch_id: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white">
                    {branches.map(b => <option key={b.id} value={b.id}>{b.branch_name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.merchantSupplier')}</label>
                  <select value={productForm.merchant_id} onChange={(e) => setProductForm({ ...productForm, merchant_id: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white">
                    <option value="">-- {t('common.optional')} --</option>
                    {merchants.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.productNameReq')}</label>
                  <input type="text" required value={productForm.name} onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.categoryReq')}</label>
                  <input type="text" required value={productForm.category} onChange={(e) => setProductForm({ ...productForm, category: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.costPriceReq')}</label>
                  <input
                    type="number" step="0.01" min="0" required value={productForm.cost_price}
                    onChange={(e) => {
                      const nextCost = e.target.value;
                      const calc = calculateMarginPricing(nextCost, targetProfitMargin, 1);
                      setProductForm({
                        ...productForm,
                        cost_price: nextCost,
                        selling_price: nextCost !== '' ? String(calc.suggested_selling_price) : ''
                      });
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.sellingPriceReq')}</label>
                  <input type="number" step="0.01" min="0" required value={productForm.selling_price} onChange={(e) => setProductForm({ ...productForm, selling_price: e.target.value })}
                    className="w-full bg-slate-900 border border-emerald-500/40 rounded-lg py-2 px-3 text-emerald-300 font-mono font-bold" />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.initialStockReq')}</label>
                  <input type="number" min="0" required value={productForm.quantity_in_stock} onChange={(e) => setProductForm({ ...productForm, quantity_in_stock: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
                </div>
              </div>
              {productForm.cost_price !== '' && (() => {
                const calc = calculateMarginPricing(productForm.cost_price, targetProfitMargin, productForm.quantity_in_stock || 1);
                const actualSell = Number(productForm.selling_price || 0);
                const profitUnit = actualSell - Number(productForm.cost_price || 0);
                return (
                  <div className="bg-emerald-950/20 border border-emerald-500/25 rounded-xl px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-300">
                      {t('owner.markupSuggested', { percent: targetProfitMargin })}{' '}
                      <strong className="text-indigo-300 font-mono">{formatCurrency(calc.suggested_selling_price)}</strong>
                    </span>
                    <span className={`font-mono font-bold ${profitUnit >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {t('owner.profitPerUnitLabel', { amount: formatCurrency(profitUnit) })}
                    </span>
                  </div>
                );
              })()}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">{t('common.unit')}</label>
                  <input type="text" placeholder={t('owner.unitPlaceholder')} value={productForm.unit} onChange={(e) => setProductForm({ ...productForm, unit: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.minThresholdReq')}</label>
                  <input type="number" min="0" required value={productForm.low_stock_threshold} onChange={(e) => setProductForm({ ...productForm, low_stock_threshold: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.reorderQtyLabel')}</label>
                  <input type="number" min="0" placeholder={t('common.auto')} value={productForm.reorder_quantity} onChange={(e) => setProductForm({ ...productForm, reorder_quantity: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setShowAddProduct(false)} className="flex-1 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 cursor-pointer">{t('common.cancel')}</button>
                <button type="submit" className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer">{t('owner.addProductBtn')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT / RESTOCK PRODUCT MODAL */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="glass-panel w-full max-w-lg rounded-2xl p-6 border border-slate-700 shadow-2xl my-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-white">{t('owner.editRestockProduct')}</h3>
              <button onClick={() => setEditingProduct(null)} className="text-slate-400 hover:text-white cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleEditProduct} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.productNameReq')}</label>
                  <input type="text" required value={editingProduct.name} onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.categoryReq')}</label>
                  <input type="text" required value={editingProduct.category} onChange={(e) => setEditingProduct({ ...editingProduct, category: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
                </div>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">{t('owner.linkedMerchantSupplier')}</label>
                <select value={editingProduct.merchant_id || ''} onChange={(e) => setEditingProduct({ ...editingProduct, merchant_id: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white">
                  <option value="">-- {t('common.none')} --</option>
                  {merchants.map(m => <option key={m.id} value={m.id}>{m.name}{m.business_name ? ` (${m.business_name})` : ''}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.costPriceReq')}</label>
                  <input type="number" step="0.01" min="0" required value={editingProduct.cost_price} onChange={(e) => setEditingProduct({ ...editingProduct, cost_price: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white font-mono" />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.sellingPriceReq')}</label>
                  <input type="number" step="0.01" min="0" required value={editingProduct.selling_price} onChange={(e) => setEditingProduct({ ...editingProduct, selling_price: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white font-mono" />
                </div>
                <div>
                  <label className="block text-amber-400 font-semibold mb-1">{t('owner.stockQtyReq')}</label>
                  <input type="number" min="0" required value={editingProduct.quantity_in_stock} onChange={(e) => setEditingProduct({ ...editingProduct, quantity_in_stock: e.target.value })}
                    className="w-full bg-slate-900 border border-amber-500/50 rounded-lg py-2 px-3 text-white font-bold" />
                </div>
              </div>
              {(() => {
                const calc = calculateMarginPricing(editingProduct.cost_price, targetProfitMargin, 1);
                const profitUnit = Number(editingProduct.selling_price || 0) - Number(editingProduct.cost_price || 0);
                return (
                  <div className="bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-300">
                      {t('owner.markupSuggested', { percent: targetProfitMargin })}{' '}
                      <strong className="text-indigo-300 font-mono">{formatCurrency(calc.suggested_selling_price)}</strong>
                      <button
                        type="button"
                        onClick={() => setEditingProduct({ ...editingProduct, selling_price: String(calc.suggested_selling_price) })}
                        className="ml-2 text-indigo-400 hover:text-indigo-300 underline cursor-pointer"
                      >
                        {t('common.apply')}
                      </button>
                    </span>
                    <span className={`font-mono font-bold ${profitUnit >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {t('owner.profitPerUnitLabel', { amount: formatCurrency(profitUnit) })}
                    </span>
                  </div>
                );
              })()}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">{t('common.unit')}</label>
                  <input type="text" value={editingProduct.unit || 'units'} onChange={(e) => setEditingProduct({ ...editingProduct, unit: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.minThresholdReq')}</label>
                  <input type="number" min="0" required value={editingProduct.low_stock_threshold} onChange={(e) => setEditingProduct({ ...editingProduct, low_stock_threshold: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">{t('owner.reorderQtyLabel')}</label>
                  <input type="number" min="0" value={editingProduct.reorder_quantity || 0} onChange={(e) => setEditingProduct({ ...editingProduct, reorder_quantity: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-white" />
                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setEditingProduct(null)} className="flex-1 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 cursor-pointer">{t('common.cancel')}</button>
                <button type="submit" className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold cursor-pointer">{t('common.saveUpdates')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ORDER APPROVAL MODAL */}
      <OrderApprovalModal
        open={Boolean(orderModalItem)}
        item={orderModalItem}
        merchants={merchants}
        defaultLanguage={appLanguage}
        onClose={() => setOrderModalItem(null)}
        onOrderComplete={() => {
          setOrdersRefreshKey(k => k + 1);
          fetchDashboardData(activeBranchId);
        }}
        onSpeakReminder={speakOrderReminder}
        showToast={showToast}
      />
    </div>
  );
};

export default OwnerDashboard;
