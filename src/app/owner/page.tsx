'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getPlanEntitlements, type PlanCode } from '@/lib/entitlements';
import OwnerInventorySection from '@/components/OwnerInventorySection';
import OwnerSalesChartsSection from '@/components/OwnerSalesChartsSection';
import OwnerBillLedgerSection from '@/components/OwnerBillLedgerSection';

type OwnerTab = 'queue' | 'charts' | 'ledger' | 'inventory';
type StudioDrawer = null | 'studio' | 'vendor';

const THEME = {
  bg: '#070B14',
  surface: '#0F172A',
  surfaceElev: '#111C33',
  border: 'rgba(148, 163, 184, 0.2)',
  amber: '#F59E0B',
  amberText: '#090D16',
  text: '#F8FAFC',
  muted: '#94A3B8',
};

export default function OwnersPortal() {
  const supabase = useMemo(() => createClient(), []);
  const [tenant, setTenant] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [lowStockCount, setLowStockCount] = useState(0);
  const [activeTab, setActiveTab] = useState<OwnerTab>('queue');
  const [drawer, setDrawer] = useState<StudioDrawer>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [savingBrand, setSavingBrand] = useState(false);
  const [uploadingItem, setUploadingItem] = useState(false);
  const [sendingInvoice, setSendingInvoice] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [vendor, setVendor] = useState({
    name: '',
    gstin: '',
    phone: '',
    email: '',
    amount: '1200',
  });
  const [newItemTitle, setNewItemTitle] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('40');
  const [file, setFile] = useState<File | null>(null);

  const notify = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 3500);
  };

  async function refresh() {
    const { data: t } = await supabase
      .from('tenants')
      .select('*')
      .eq('slug', '0mini-chai')
      .single();
    if (!t) return;
    setTenant(t);

    const { data: o } = await supabase
      .from('orders')
      .select('*')
      .eq('tenant_id', t.id)
      .order('created_at', { ascending: true });
    setOrders(o ?? []);
  }

  useEffect(() => {
    void refresh();
    const ch = supabase
      .channel('owner-orders-command')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        void refresh();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [supabase]);

  async function transition(
    order: any,
    nextStatus: 'STARTED_PREPARING' | 'READY_TO_TAKE' | 'COMPLETED'
  ) {
    setBusyOrderId(order.id);
    try {
      const res = await fetch('/api/orders/transition', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.id,
          nextStatus,
          checkPrepStarted: true,
          checkReadyVerified: nextStatus === 'READY_TO_TAKE' || nextStatus === 'COMPLETED',
          checkHandedOver: nextStatus === 'COMPLETED',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify('err', data.error || 'Could not update order');
      } else {
        notify('ok', `Order moved to ${nextStatus.replaceAll('_', ' ')}`);
      }
      await refresh();
    } finally {
      setBusyOrderId(null);
    }
  }

  async function addMenuItem() {
    if (!tenant || !newItemTitle.trim()) {
      notify('err', 'Enter a menu item name first.');
      return;
    }
    setUploadingItem(true);
    try {
      let imageUrl: string | null = null;
      if (file) {
        const path = `${tenant.id}/${Date.now()}-${file.name}`;
        const { error } = await supabase.storage.from('menu-images').upload(path, file);
        if (!error) {
          imageUrl = supabase.storage.from('menu-images').getPublicUrl(path).data.publicUrl;
        }
      }
      const { error: insertErr } = await supabase.from('menu_items').insert({
        tenant_id: tenant.id,
        title: newItemTitle.trim(),
        price_inr: Number(newItemPrice) || 0,
        image_url: imageUrl,
      });
      if (insertErr) {
        notify('err', insertErr.message);
        return;
      }
      setNewItemTitle('');
      setFile(null);
      notify('ok', 'Menu item published to QR portal.');
    } finally {
      setUploadingItem(false);
    }
  }

  async function sendVendorBill() {
    if (!tenant) return;
    setSendingInvoice(true);
    try {
      const res = await fetch('/api/vendor-invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: tenant.id,
          vendorName: vendor.name,
          vendorGstin: vendor.gstin,
          vendorPhone: vendor.phone,
          vendorEmail: vendor.email,
          amountInr: Number(vendor.amount),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify('err', data.error || 'Failed to send invoice');
      } else {
        notify('ok', `Sent & queued (${data.invoice?.channel_status ?? 'OK'})`);
      }
    } finally {
      setSendingInvoice(false);
    }
  }

  async function saveBrandConfig() {
    if (!tenant) return;
    setSavingBrand(true);
    try {
      const { error } = await supabase
        .from('tenants')
        .update({
          brand_name: tenant.brand_name,
          gstin: tenant.gstin,
          primary_color: tenant.primary_color,
          bill_bg_url: tenant.bill_bg_url,
          special_banner: tenant.special_banner,
          offer_banner: tenant.offer_banner,
        })
        .eq('id', tenant.id);
      if (error) notify('err', error.message);
      else notify('ok', 'Portal settings saved.');
    } finally {
      setSavingBrand(false);
    }
  }

  const kpis = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    let todayRevenue = 0;
    let activeQueue = 0;

    for (const o of orders) {
      const amt = Number(o.total_inr ?? o.total_amount ?? 0) || 0;
      const created = new Date(o.created_at).getTime();
      if (Number.isFinite(created) && created >= startOfToday.getTime() && o.status !== 'CANCELLED') {
        todayRevenue += amt;
      }
      if (o.status !== 'COMPLETED' && o.status !== 'CANCELLED') {
        activeQueue += 1;
      }
    }

    return { todayRevenue, activeQueue, totalOrders: orders.length };
  }, [orders]);

  if (!tenant) {
    return (
      <div
        style={{ backgroundColor: THEME.bg, color: THEME.text, minHeight: '100vh' }}
        className="flex items-center justify-center p-6"
      >
        <div
          style={{ backgroundColor: THEME.surface, borderColor: THEME.border }}
          className="rounded-2xl border px-6 py-4 text-sm text-slate-200 flex items-center gap-3"
        >
          <span className="h-2.5 w-2.5 rounded-full bg-amber-400 animate-pulse" />
          Loading Velzo Command Center…
        </div>
      </div>
    );
  }

  const ent = getPlanEntitlements(tenant.plan_code as PlanCode, tenant.daily_scan_limit);
  const firstIncompleteId = orders.find((o) => o.status !== 'COMPLETED')?.id;
  const activeOrder = orders.find((o) => o.id === firstIncompleteId);
  const upcomingOrders = orders.filter((o) => o.id !== firstIncompleteId && o.status !== 'COMPLETED');

  const inputStyle = {
    backgroundColor: '#060A13',
    borderColor: THEME.border,
    color: THEME.text,
  };

  return (
    <div style={{ backgroundColor: THEME.bg, color: THEME.text, minHeight: '100vh' }}>
      {toast && (
        <div className="fixed bottom-5 right-5 z-50">
          <div
            style={{
              backgroundColor: toast.type === 'ok' ? '#064E3B' : '#4C0519',
              borderColor: toast.type === 'ok' ? '#10B981' : '#F43F5E',
              color: '#FFFFFF',
            }}
            className="rounded-2xl border px-4 py-3 text-xs font-bold shadow-2xl"
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* Top Command Bar */}
      <header
        style={{
          backgroundColor: 'rgba(11, 18, 34, 0.92)',
          borderColor: THEME.border,
        }}
        className="sticky top-0 z-30 border-b backdrop-blur-xl"
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3.5">
            <div
              style={{
                background: 'linear-gradient(135deg, #F59E0B 0%, #EA580C 100%)',
                color: THEME.amberText,
              }}
              className="flex h-11 w-11 items-center justify-center rounded-2xl font-mono text-sm font-black shadow-lg"
            >
              VZ
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight text-white">
                  {tenant.name}
                </h1>
                <span
                  style={{
                    backgroundColor: 'rgba(16, 185, 129, 0.14)',
                    borderColor: 'rgba(16, 185, 129, 0.4)',
                    color: '#6EE7B7',
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Live Sync
                </span>
                <span
                  style={{
                    backgroundColor: THEME.surfaceElev,
                    borderColor: THEME.border,
                    color: '#CBD5E1',
                  }}
                  className="rounded-full border px-2.5 py-0.5 text-[10px] font-semibold"
                >
                  {ent.label}
                </span>
              </div>
              <p style={{ color: THEME.muted }} className="text-xs">
                Velzo POS Command Center · Slug:{' '}
                <span className="font-mono text-slate-200">{tenant.slug}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawer('studio')}
              style={{
                backgroundColor: THEME.surfaceElev,
                borderColor: THEME.border,
                color: '#F1F5F9',
              }}
              className="rounded-xl border px-3.5 py-2 text-xs font-bold transition hover:brightness-110"
            >
              ✦ Menu &amp; Studio
            </button>
            <button
              type="button"
              onClick={() => setDrawer('vendor')}
              style={{
                backgroundColor: THEME.surfaceElev,
                borderColor: THEME.border,
                color: '#F1F5F9',
              }}
              className="rounded-xl border px-3.5 py-2 text-xs font-bold transition hover:brightness-110"
            >
              🧾 GST Invoice
            </button>
            <a
              href={`/s/${tenant.slug}`}
              target="_blank"
              rel="noreferrer"
              style={{ backgroundColor: THEME.amber, color: THEME.amberText }}
              className="rounded-xl px-4 py-2.5 text-xs font-extrabold transition hover:brightness-110"
            >
              Open QR Menu ↗
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-5 py-6">
        {/* KPI Strip */}
        <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <div
            style={{ backgroundColor: THEME.surface, borderColor: THEME.border }}
            className="rounded-2xl border p-4"
          >
            <div style={{ color: THEME.muted }} className="text-[11px] font-semibold uppercase tracking-wider">
              Today&apos;s Revenue
            </div>
            <div className="mt-1.5 font-mono text-2xl font-black tabular-nums text-white">
              ₹{kpis.todayRevenue.toLocaleString('en-IN')}
            </div>
            <div className="mt-1 text-[11px] text-emerald-400">Live settled orders</div>
          </div>

          <div
            style={{ backgroundColor: THEME.surface, borderColor: THEME.border }}
            className="rounded-2xl border p-4"
          >
            <div style={{ color: THEME.muted }} className="text-[11px] font-semibold uppercase tracking-wider">
              Active Kitchen Queue
            </div>
            <div className="mt-1.5 font-mono text-2xl font-black tabular-nums text-amber-400">
              {kpis.activeQueue}
            </div>
            <div style={{ color: THEME.muted }} className="mt-1 text-[11px]">
              Strict 1-active FIFO gate
            </div>
          </div>

          <div
            style={{ backgroundColor: THEME.surface, borderColor: THEME.border }}
            className="rounded-2xl border p-4"
          >
            <div style={{ color: THEME.muted }} className="text-[11px] font-semibold uppercase tracking-wider">
              Total Orders
            </div>
            <div className="mt-1.5 font-mono text-2xl font-black tabular-nums text-white">
              {kpis.totalOrders}
            </div>
            <div style={{ color: THEME.muted }} className="mt-1 text-[11px]">
              Synced with ledger
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('inventory')}
            style={{
              backgroundColor: lowStockCount > 0 ? 'rgba(127, 29, 29, 0.35)' : THEME.surface,
              borderColor: lowStockCount > 0 ? 'rgba(248, 113, 113, 0.55)' : THEME.border,
            }}
            className="text-left rounded-2xl border p-4 transition hover:brightness-110"
          >
            <div style={{ color: THEME.muted }} className="text-[11px] font-semibold uppercase tracking-wider">
              Low Stock Alerts
            </div>
            <div
              className={`mt-1.5 font-mono text-2xl font-black tabular-nums ${
                lowStockCount > 0 ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {lowStockCount}
            </div>
            <div style={{ color: THEME.muted }} className="mt-1 text-[11px]">
              Tap to manage stock →
            </div>
          </button>
        </section>

        {/* Workspace Navigation Pills */}
        <nav
          style={{ backgroundColor: THEME.surface, borderColor: THEME.border }}
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-2"
        >
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['queue', '🍳 Live Kitchen Queue'],
                ['charts', '📊 Sales & Beverage Charts'],
                ['ledger', '🧾 3-Month Bills & Statements'],
                ['inventory', '📦 Inventory & Reorder Alerts'],
              ] as Array<[OwnerTab, string]>
            ).map(([key, label]) => {
              const active = activeTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  style={
                    active
                      ? { backgroundColor: THEME.amber, color: THEME.amberText }
                      : { backgroundColor: 'transparent', color: '#CBD5E1' }
                  }
                  className="rounded-xl px-4 py-2 text-xs font-extrabold transition"
                >
                  {label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void refresh()}
            style={{ color: THEME.muted }}
            className="rounded-xl px-3 py-2 text-xs font-semibold transition hover:text-white"
          >
            ↻ Sync now
          </button>
        </nav>

        {/* TAB 1: LIVE KITCHEN QUEUE */}
        {activeTab === 'queue' && (
          <section className="space-y-4">
            {activeOrder ? (
              <div
                style={{
                  background: 'linear-gradient(135deg, #111C33 0%, #261A0A 100%)',
                  borderColor: 'rgba(245, 158, 11, 0.45)',
                }}
                className="rounded-3xl border p-6 shadow-xl"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div
                      style={{
                        backgroundColor: 'rgba(245, 158, 11, 0.18)',
                        color: '#FBBF24',
                      }}
                      className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider"
                    >
                      Active Ticket · Now Preparing
                    </div>
                    <h2 className="mt-3 text-xl font-black text-white">
                      {activeOrder.items?.[0]?.title ?? 'Order Ticket'}
                      {activeOrder.items?.length > 1 && (
                        <span className="ml-2 text-sm font-semibold text-slate-400">
                          +{activeOrder.items.length - 1} more
                        </span>
                      )}
                    </h2>
                    <p className="mt-1 font-mono text-sm text-slate-200">
                      ₹{Number(activeOrder.total_inr ?? 0).toLocaleString('en-IN')} ·{' '}
                      <span className="text-amber-300">{activeOrder.status}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyOrderId === activeOrder.id || activeOrder.status !== 'ACCEPTED'}
                      onClick={() => void transition(activeOrder, 'STARTED_PREPARING')}
                      style={{
                        backgroundColor: THEME.surfaceElev,
                        borderColor: THEME.border,
                        color: '#F8FAFC',
                      }}
                      className="rounded-xl border px-3.5 py-2 text-xs font-bold disabled:opacity-40"
                    >
                      Start Preparing
                    </button>
                    <button
                      type="button"
                      disabled={
                        busyOrderId === activeOrder.id || activeOrder.status !== 'STARTED_PREPARING'
                      }
                      onClick={() => void transition(activeOrder, 'READY_TO_TAKE')}
                      style={{
                        backgroundColor: 'rgba(14, 165, 233, 0.2)',
                        borderColor: 'rgba(56, 189, 248, 0.5)',
                        color: '#7DD3FC',
                      }}
                      className="rounded-xl border px-4 py-2 text-xs font-extrabold disabled:opacity-40"
                    >
                      Ready to Take
                    </button>
                    <button
                      type="button"
                      disabled={
                        busyOrderId === activeOrder.id || activeOrder.status !== 'READY_TO_TAKE'
                      }
                      onClick={() => void transition(activeOrder, 'COMPLETED')}
                      style={{ backgroundColor: THEME.amber, color: THEME.amberText }}
                      className="rounded-xl px-4 py-2.5 text-xs font-extrabold disabled:opacity-40"
                    >
                      Complete &amp; Next →
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div
                style={{ backgroundColor: THEME.surface, borderColor: THEME.border }}
                className="rounded-3xl border p-8 text-center"
              >
                <div className="text-sm font-bold text-slate-100">Kitchen queue is clear</div>
                <p style={{ color: THEME.muted }} className="mt-1 text-xs">
                  Incoming QR orders from <span className="font-mono">/s/{tenant.slug}</span> appear here automatically.
                </p>
              </div>
            )}

            <div
              style={{ backgroundColor: THEME.surface, borderColor: THEME.border }}
              className="rounded-3xl border p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-100">Upcoming Queue (FIFO)</h3>
                <span style={{ color: THEME.muted }} className="text-xs">
                  {upcomingOrders.length} waiting
                </span>
              </div>

              {upcomingOrders.length === 0 ? (
                <p style={{ color: THEME.muted }} className="text-xs">
                  No queued tickets behind the active order.
                </p>
              ) : (
                <div className="divide-y divide-slate-800/80">
                  {upcomingOrders.map((o, idx) => (
                    <div
                      key={o.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm opacity-80"
                    >
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-xs font-bold text-slate-400">
                          #{String(idx + 2).padStart(2, '0')}
                        </span>
                        <span className="font-semibold text-slate-100">
                          {o.items?.[0]?.title ?? 'Order'}
                        </span>
                        <span className="font-mono text-xs text-slate-300">
                          ₹{Number(o.total_inr ?? 0)}
                        </span>
                      </div>
                      <span
                        style={{ backgroundColor: '#060A13', borderColor: THEME.border }}
                        className="rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold text-slate-300"
                      >
                        {o.status} · LOCKED
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === 'charts' && <OwnerSalesChartsSection orders={orders} />}
        {activeTab === 'ledger' && (
          <OwnerBillLedgerSection orders={orders} shopName={tenant.name} />
        )}
        {activeTab === 'inventory' && (
          <OwnerInventorySection
            supabase={supabase}
            tenantId={tenant.id}
            onLowStockCountChange={setLowStockCount}
          />
        )}
      </main>

      {/* DRAWER: MENU & BRAND STUDIO */}
      {drawer === 'studio' && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
          <div
            style={{ backgroundColor: '#0B1120', borderColor: THEME.border }}
            className="h-full w-full max-w-lg overflow-y-auto border-l p-6 space-y-6"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-base font-black text-white">Menu &amp; Billing Studio</h2>
                <p style={{ color: THEME.muted }} className="text-xs">
                  Publish items, banners &amp; GST styling
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                style={{
                  backgroundColor: THEME.surfaceElev,
                  borderColor: THEME.border,
                  color: '#F1F5F9',
                }}
                className="rounded-xl border px-3.5 py-2 text-xs font-bold"
              >
                Close ✕
              </button>
            </div>

            <section
              style={{ backgroundColor: THEME.surface, borderColor: THEME.border }}
              className="rounded-2xl border p-4 space-y-3"
            >
              <h3 className="text-sm font-extrabold text-amber-400">Add Menu Item + Photo</h3>
              <input
                style={inputStyle}
                className="w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none"
                placeholder="Item name (e.g. Irani Bun Maska)"
                value={newItemTitle}
                onChange={(e) => setNewItemTitle(e.target.value)}
              />
              <input
                style={inputStyle}
                className="w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none"
                placeholder="Price INR"
                value={newItemPrice}
                onChange={(e) => setNewItemPrice(e.target.value)}
              />
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block w-full text-xs text-slate-300"
              />
              <button
                type="button"
                disabled={uploadingItem}
                onClick={() => void addMenuItem()}
                style={{ backgroundColor: THEME.amber, color: THEME.amberText }}
                className="rounded-xl px-4 py-2.5 text-xs font-extrabold disabled:opacity-40"
              >
                {uploadingItem ? 'Uploading…' : 'Upload Item'}
              </button>
            </section>

            <section
              style={{ backgroundColor: THEME.surface, borderColor: THEME.border }}
              className="rounded-2xl border p-4 space-y-3"
            >
              <h3 className="text-sm font-extrabold text-white">Landing Banners &amp; Billing</h3>
              <input
                style={inputStyle}
                className="w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none"
                value={tenant.special_banner ?? ''}
                onChange={(e) => setTenant({ ...tenant, special_banner: e.target.value })}
                placeholder="Today's Special"
              />
              <input
                style={inputStyle}
                className="w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none"
                value={tenant.offer_banner ?? ''}
                onChange={(e) => setTenant({ ...tenant, offer_banner: e.target.value })}
                placeholder="Offers Banner"
              />

              {ent.allowGstBlock ? (
                <div className="space-y-2.5 pt-1">
                  <input
                    style={inputStyle}
                    className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                    value={tenant.brand_name ?? ''}
                    onChange={(e) => setTenant({ ...tenant, brand_name: e.target.value })}
                    placeholder="Custom Brand Name"
                  />
                  <input
                    style={inputStyle}
                    className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                    value={tenant.gstin ?? ''}
                    onChange={(e) => setTenant({ ...tenant, gstin: e.target.value })}
                    placeholder="GSTIN"
                  />
                  <input
                    style={inputStyle}
                    className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                    value={tenant.bill_bg_url ?? ''}
                    onChange={(e) => setTenant({ ...tenant, bill_bg_url: e.target.value })}
                    placeholder="Bill Background Image URL"
                  />
                </div>
              ) : (
                <p className="rounded-xl border border-amber-500/30 bg-amber-950/30 p-3 text-xs text-amber-200">
                  Custom brand billing, GST header, and bill background unlock automatically when HQ upgrades this shop to <strong>Top-End</strong>.
                </p>
              )}

              <button
                type="button"
                disabled={savingBrand}
                onClick={() => void saveBrandConfig()}
                style={{ backgroundColor: THEME.amber, color: THEME.amberText }}
                className="rounded-xl px-4 py-2.5 text-xs font-extrabold disabled:opacity-40"
              >
                {savingBrand ? 'Saving…' : 'Save Portal Settings'}
              </button>
            </section>
          </div>
        </div>
      )}

      {/* DRAWER: VENDOR GST INVOICE */}
      {drawer === 'vendor' && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
          <div
            style={{ backgroundColor: '#0B1120', borderColor: THEME.border }}
            className="h-full w-full max-w-md overflow-y-auto border-l p-6 space-y-5"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-base font-black text-white">Vendor GST Invoice</h2>
                <p style={{ color: THEME.muted }} className="text-xs">
                  Dispatch via WhatsApp &amp; Email
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                style={{
                  backgroundColor: THEME.surfaceElev,
                  borderColor: THEME.border,
                  color: '#F1F5F9',
                }}
                className="rounded-xl border px-3.5 py-2 text-xs font-bold"
              >
                Close ✕
              </button>
            </div>

            <div className="space-y-3">
              <input
                style={inputStyle}
                className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                placeholder="Vendor Name"
                value={vendor.name}
                onChange={(e) => setVendor({ ...vendor, name: e.target.value })}
              />
              <input
                style={inputStyle}
                className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                placeholder="Vendor GSTIN"
                value={vendor.gstin}
                onChange={(e) => setVendor({ ...vendor, gstin: e.target.value })}
              />
              <input
                style={inputStyle}
                className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                placeholder="WhatsApp Number"
                value={vendor.phone}
                onChange={(e) => setVendor({ ...vendor, phone: e.target.value })}
              />
              <input
                style={inputStyle}
                className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                placeholder="Vendor Email"
                value={vendor.email}
                onChange={(e) => setVendor({ ...vendor, email: e.target.value })}
              />
              <input
                style={inputStyle}
                className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                placeholder="Amount INR"
                value={vendor.amount}
                onChange={(e) => setVendor({ ...vendor, amount: e.target.value })}
              />
              <button
                type="button"
                disabled={sendingInvoice}
                onClick={() => void sendVendorBill()}
                style={{ backgroundColor: THEME.amber, color: THEME.amberText }}
                className="w-full rounded-xl px-4 py-2.5 text-xs font-extrabold disabled:opacity-40"
              >
                {sendingInvoice ? 'Sending…' : 'Generate & Send Invoice'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
