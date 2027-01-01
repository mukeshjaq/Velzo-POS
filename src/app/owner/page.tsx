'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getPlanEntitlements, type PlanCode } from '@/lib/entitlements';
import OwnerInventorySection from '@/components/OwnerInventorySection';
import OwnerSalesChartsSection from '@/components/OwnerSalesChartsSection';
import OwnerBillLedgerSection from '@/components/OwnerBillLedgerSection';

type OwnerTab = 'queue' | 'charts' | 'ledger' | 'inventory';
type StudioDrawer = null | 'studio' | 'vendor';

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
      <div className="min-h-screen bg-[#070B14] text-slate-200 flex items-center justify-center p-6">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 px-6 py-4 text-sm text-slate-300 flex items-center gap-3">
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

  const inputCls =
    'w-full rounded-xl border border-slate-700/80 bg-slate-950/90 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400/80 focus:outline-none';
  const primaryBtnCls =
    'rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-extrabold text-slate-950 transition hover:bg-amber-300 active:scale-[0.99] disabled:opacity-40';
  const secondaryBtnCls =
    'rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 disabled:opacity-40';

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100">
      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50">
          <div
            className={`rounded-2xl border px-4 py-3 text-xs font-bold shadow-2xl backdrop-blur-md ${
              toast.type === 'ok'
                ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-200'
                : 'border-rose-500/40 bg-rose-950/90 text-rose-200'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* Top Command Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#070B14]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 font-mono text-sm font-black text-slate-950 shadow-lg shadow-amber-500/15">
              VZ
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight text-white">
                  {tenant.name}
                </h1>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Live Sync
                </span>
                <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[10px] font-semibold text-slate-300">
                  {ent.label}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Velzo POS Command Center · Slug: <span className="font-mono text-slate-300">{tenant.slug}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawer('studio')}
              className={secondaryBtnCls}
            >
              ✦ Menu &amp; Studio
            </button>
            <button
              type="button"
              onClick={() => setDrawer('vendor')}
              className={secondaryBtnCls}
            >
              🧾 GST Invoice
            </button>
            <a
              href={`/s/${tenant.slug}`}
              target="_blank"
              rel="noreferrer"
              className={primaryBtnCls}
            >
              Open QR Menu ↗
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-5 py-6">
        {/* KPI Strip */}
        <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/65 p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Today&apos;s Revenue
            </div>
            <div className="mt-1.5 font-mono text-2xl font-black tabular-nums text-white">
              ₹{kpis.todayRevenue.toLocaleString('en-IN')}
            </div>
            <div className="mt-1 text-[11px] text-emerald-400/90">Live settled orders</div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/65 p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Active Kitchen Queue
            </div>
            <div className="mt-1.5 font-mono text-2xl font-black tabular-nums text-amber-300">
              {kpis.activeQueue}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">Strict 1-active FIFO gate</div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/65 p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Total Orders
            </div>
            <div className="mt-1.5 font-mono text-2xl font-black tabular-nums text-white">
              {kpis.totalOrders}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">Synced with ledger</div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('inventory')}
            className={`text-left rounded-2xl border p-4 transition ${
              lowStockCount > 0
                ? 'border-rose-500/40 bg-rose-950/25 hover:border-rose-400/60'
                : 'border-slate-800/90 bg-slate-900/65 hover:border-slate-700'
            }`}
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Low Stock Alerts
            </div>
            <div
              className={`mt-1.5 font-mono text-2xl font-black tabular-nums ${
                lowStockCount > 0 ? 'text-rose-400' : 'text-emerald-300'
              }`}
            >
              {lowStockCount}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">Tap to manage stock →</div>
          </button>
        </section>

        {/* Workspace Navigation Pills */}
        <nav className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/80 bg-slate-900/45 p-2">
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
                  className={`rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                    active
                      ? 'bg-amber-400 text-slate-950 shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void refresh()}
            className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            ↻ Sync now
          </button>
        </nav>

        {/* TAB 1: LIVE KITCHEN QUEUE */}
        {activeTab === 'queue' && (
          <section className="space-y-4">
            {activeOrder ? (
              <div className="rounded-3xl border border-amber-400/35 bg-gradient-to-br from-slate-900 via-slate-900 to-amber-950/25 p-6 shadow-xl">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="inline-flex items-center gap-2 rounded-full bg-amber-400/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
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
                    <p className="mt-1 font-mono text-sm text-slate-300">
                      ₹{Number(activeOrder.total_inr ?? 0).toLocaleString('en-IN')} ·{' '}
                      <span className="text-amber-300">{activeOrder.status}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyOrderId === activeOrder.id || activeOrder.status !== 'ACCEPTED'}
                      onClick={() => void transition(activeOrder, 'STARTED_PREPARING')}
                      className={secondaryBtnCls}
                    >
                      Start Preparing
                    </button>
                    <button
                      type="button"
                      disabled={
                        busyOrderId === activeOrder.id || activeOrder.status !== 'STARTED_PREPARING'
                      }
                      onClick={() => void transition(activeOrder, 'READY_TO_TAKE')}
                      className="rounded-xl border border-sky-400/40 bg-sky-500/15 px-4 py-2 text-xs font-extrabold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-40"
                    >
                      Ready to Take
                    </button>
                    <button
                      type="button"
                      disabled={
                        busyOrderId === activeOrder.id || activeOrder.status !== 'READY_TO_TAKE'
                      }
                      onClick={() => void transition(activeOrder, 'COMPLETED')}
                      className={primaryBtnCls}
                    >
                      Complete &amp; Next →
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-3xl border border-slate-800 bg-slate-900/50 p-8 text-center">
                <div className="text-sm font-bold text-slate-200">Kitchen queue is clear</div>
                <p className="mt-1 text-xs text-slate-400">
                  Incoming QR orders from <span className="font-mono">/s/{tenant.slug}</span> appear here automatically.
                </p>
              </div>
            )}

            {/* Upcoming Locked Tickets */}
            <div className="rounded-3xl border border-slate-800/90 bg-slate-900/55 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-100">Upcoming Queue (FIFO)</h3>
                <span className="text-xs text-slate-400">{upcomingOrders.length} waiting</span>
              </div>

              {upcomingOrders.length === 0 ? (
                <p className="text-xs text-slate-500">No queued tickets behind the active order.</p>
              ) : (
                <div className="divide-y divide-slate-800/80">
                  {upcomingOrders.map((o, idx) => (
                    <div
                      key={o.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm opacity-75"
                    >
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-xs font-bold text-slate-500">
                          #{String(idx + 2).padStart(2, '0')}
                        </span>
                        <span className="font-semibold text-slate-200">
                          {o.items?.[0]?.title ?? 'Order'}
                        </span>
                        <span className="font-mono text-xs text-slate-400">
                          ₹{Number(o.total_inr ?? 0)}
                        </span>
                      </div>
                      <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-0.5 font-mono text-[10px] font-bold text-slate-400">
                        {o.status} · LOCKED
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* TAB 2: SALES & BEVERAGE CHARTS */}
        {activeTab === 'charts' && <OwnerSalesChartsSection orders={orders} />}

        {/* TAB 3: BILL LEDGER */}
        {activeTab === 'ledger' && (
          <OwnerBillLedgerSection orders={orders} shopName={tenant.name} />
        )}

        {/* TAB 4: INVENTORY */}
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
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
          <div className="h-full w-full max-w-lg overflow-y-auto border-l border-slate-800 bg-[#0B101B] p-6 space-y-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-base font-black text-white">Menu &amp; Billing Studio</h2>
                <p className="text-xs text-slate-400">Publish items, banners &amp; GST styling</p>
              </div>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className={secondaryBtnCls}
              >
                Close ✕
              </button>
            </div>

            <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
              <h3 className="text-sm font-extrabold text-amber-300">Add Menu Item + Photo</h3>
              <input
                className={inputCls}
                placeholder="Item name (e.g. Irani Bun Maska)"
                value={newItemTitle}
                onChange={(e) => setNewItemTitle(e.target.value)}
              />
              <input
                className={inputCls}
                placeholder="Price INR"
                value={newItemPrice}
                onChange={(e) => setNewItemPrice(e.target.value)}
              />
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block w-full text-xs text-slate-300 file:mr-3 file:rounded-xl file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-xs file:font-bold file:text-amber-300"
              />
              <button
                type="button"
                disabled={uploadingItem}
                onClick={() => void addMenuItem()}
                className={primaryBtnCls}
              >
                {uploadingItem ? 'Uploading…' : 'Upload Item'}
              </button>
            </section>

            <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
              <h3 className="text-sm font-extrabold text-white">Landing Banners &amp; Billing</h3>
              <input
                className={inputCls}
                value={tenant.special_banner ?? ''}
                onChange={(e) => setTenant({ ...tenant, special_banner: e.target.value })}
                placeholder="Today's Special"
              />
              <input
                className={inputCls}
                value={tenant.offer_banner ?? ''}
                onChange={(e) => setTenant({ ...tenant, offer_banner: e.target.value })}
                placeholder="Offers Banner"
              />

              {ent.allowGstBlock ? (
                <div className="space-y-2.5 pt-1">
                  <input
                    className={inputCls}
                    value={tenant.brand_name ?? ''}
                    onChange={(e) => setTenant({ ...tenant, brand_name: e.target.value })}
                    placeholder="Custom Brand Name"
                  />
                  <input
                    className={inputCls}
                    value={tenant.gstin ?? ''}
                    onChange={(e) => setTenant({ ...tenant, gstin: e.target.value })}
                    placeholder="GSTIN"
                  />
                  <input
                    className={inputCls}
                    value={tenant.bill_bg_url ?? ''}
                    onChange={(e) => setTenant({ ...tenant, bill_bg_url: e.target.value })}
                    placeholder="Bill Background Image URL"
                  />
                </div>
              ) : (
                <p className="rounded-xl border border-amber-500/25 bg-amber-950/25 p-3 text-xs text-amber-200/90">
                  Custom brand billing, GST header, and bill background unlock automatically when HQ upgrades this shop to <strong>Top-End</strong>.
                </p>
              )}

              <button
                type="button"
                disabled={savingBrand}
                onClick={() => void saveBrandConfig()}
                className={primaryBtnCls}
              >
                {savingBrand ? 'Saving…' : 'Save Portal Settings'}
              </button>
            </section>
          </div>
        </div>
      )}

      {/* DRAWER: VENDOR GST INVOICE */}
      {drawer === 'vendor' && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
          <div className="h-full w-full max-w-md overflow-y-auto border-l border-slate-800 bg-[#0B101B] p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-base font-black text-white">Vendor GST Invoice</h2>
                <p className="text-xs text-slate-400">Dispatch via WhatsApp &amp; Email</p>
              </div>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className={secondaryBtnCls}
              >
                Close ✕
              </button>
            </div>

            <div className="space-y-3">
              <input
                className={inputCls}
                placeholder="Vendor Name"
                value={vendor.name}
                onChange={(e) => setVendor({ ...vendor, name: e.target.value })}
              />
              <input
                className={inputCls}
                placeholder="Vendor GSTIN"
                value={vendor.gstin}
                onChange={(e) => setVendor({ ...vendor, gstin: e.target.value })}
              />
              <input
                className={inputCls}
                placeholder="WhatsApp Number"
                value={vendor.phone}
                onChange={(e) => setVendor({ ...vendor, phone: e.target.value })}
              />
              <input
                className={inputCls}
                placeholder="Vendor Email"
                value={vendor.email}
                onChange={(e) => setVendor({ ...vendor, email: e.target.value })}
              />
              <input
                className={inputCls}
                placeholder="Amount INR"
                value={vendor.amount}
                onChange={(e) => setVendor({ ...vendor, amount: e.target.value })}
              />
              <button
                type="button"
                disabled={sendingInvoice}
                onClick={() => void sendVendorBill()}
                className={`${primaryBtnCls} w-full`}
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
