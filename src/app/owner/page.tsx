'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getPlanEntitlements, type PlanCode } from '@/lib/entitlements';
import OwnerInventorySection from '@/components/OwnerInventorySection';
import OwnerSalesChartsSection from '@/components/OwnerSalesChartsSection';
import OwnerBillLedgerSection from '@/components/OwnerBillLedgerSection';

type OwnerTab = 'queue' | 'ledger' | 'charts' | 'inventory';
type StudioDrawer = null | 'studio' | 'vendor';

const PALETTE = {
  bg: '#050811',
  card: '#0B1120',
  cardSubtle: '#080D19',
  border: '#1A2438',
  text: '#F1F5F9',
  muted: '#8B9BB4',
  amber: '#F59E0B',
  amberInk: '#090D16',
  emerald: '#10B981',
  rose: '#F87171',
};

export default function OwnersPortal() {
  const supabase = useMemo(() => createClient(), []);
  const [tenant, setTenant] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [lowStockCount, setLowStockCount] = useState(0);
  const [activeTab, setActiveTab] = useState<OwnerTab>('queue');
  const [drawer, setDrawer] = useState<StudioDrawer>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);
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
    window.setTimeout(() => setToast(null), 3200);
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
      .channel('owner-orders-bundle')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        void refresh();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [supabase]);

  async function simulateOrder() {
    if (!tenant) return;
    setSimulating(true);
    try {
      const code = `PM ${String(Math.floor(1000 + Math.random() * 8999))}#${String(
        orders.length + 1
      ).padStart(2, '0')}`;
      const { error } = await supabase.from('orders').insert({
        tenant_id: tenant.id,
        order_code: code,
        order_type: 'DINE_IN',
        status: 'ACCEPTED',
        payment_method: 'UPI (GPay)',
        total_inr: 53,
        items: [{ title: 'Irani Dum Chai', qty: 2, price_inr: 25 }],
        note: 'Extra hot',
      });
      if (error) notify('err', error.message);
      else {
        notify('ok', `Simulated ticket ${code}`);
        await refresh();
      }
    } finally {
      setSimulating(false);
    }
  }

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
      if (!res.ok) notify('err', data.error || 'Transition failed');
      else notify('ok', `Ticket updated to ${nextStatus.replaceAll('_', ' ')}`);
      await refresh();
    } finally {
      setBusyOrderId(null);
    }
  }

  async function addMenuItem() {
    if (!tenant || !newItemTitle.trim()) {
      notify('err', 'Enter an item name first.');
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
      if (insertErr) notify('err', insertErr.message);
      else {
        setNewItemTitle('');
        setFile(null);
        notify('ok', 'Menu item published.');
      }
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
      if (!res.ok) notify('err', data.error || 'Failed to send invoice');
      else notify('ok', `Sent & queued (${data.invoice?.channel_status ?? 'OK'})`);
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

  const stats = useMemo(() => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const cutoff90 = Date.now() - 90 * 86_400_000;

    let todayRevenue = 0;
    let activeQueue = 0;
    let orders90 = 0;

    for (const o of orders) {
      const amt = Number(o.total_inr ?? o.total_amount ?? 0) || 0;
      const ts = new Date(o.created_at).getTime();
      if (Number.isFinite(ts) && ts >= cutoff90) orders90 += 1;
      if (Number.isFinite(ts) && ts >= todayStart.getTime() && o.status !== 'CANCELLED') {
        todayRevenue += amt;
      }
      if (o.status !== 'COMPLETED' && o.status !== 'CANCELLED') {
        activeQueue += 1;
      }
    }

    return { todayRevenue, activeQueue, orders90 };
  }, [orders]);

  if (!tenant) {
    return (
      <div
        style={{ backgroundColor: PALETTE.bg, color: PALETTE.text, minHeight: '100vh' }}
        className="flex items-center justify-center p-6 text-xs"
      >
        Loading Velzo POS…
      </div>
    );
  }

  const ent = getPlanEntitlements(tenant.plan_code as PlanCode, tenant.daily_scan_limit);
  const openTickets = orders.filter((o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED');
  const firstIncompleteId = openTickets[0]?.id;

  const drawerInputStyle = {
    backgroundColor: PALETTE.bg,
    borderColor: PALETTE.border,
    color: PALETTE.text,
  };

  return (
    <div style={{ backgroundColor: PALETTE.bg, color: PALETTE.text, minHeight: '100vh' }}>
      {toast && (
        <div className="fixed bottom-5 right-5 z-50">
          <div
            style={{
              backgroundColor: toast.type === 'ok' ? '#064E3B' : '#4C0519',
              borderColor: toast.type === 'ok' ? '#10B981' : '#F43F5E',
              color: '#FFFFFF',
            }}
            className="rounded-lg border px-3.5 py-2 text-xs font-bold shadow-xl"
          >
            {toast.text}
          </div>
        </div>
      )}

      <div className="mx-auto max-w-6xl space-y-4 px-5 py-5">
        {/* Top Header Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-3">
            <div
              style={{ backgroundColor: PALETTE.amber, color: PALETTE.amberInk }}
              className="flex h-9 w-9 items-center justify-center rounded-lg font-mono text-xs font-black"
            >
              VZ
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-sm font-extrabold tracking-tight text-white">
                  {tenant.name} · Velzo POS
                </h1>
                <span
                  style={{
                    backgroundColor: 'rgba(16, 185, 129, 0.14)',
                    color: '#34D399',
                  }}
                  className="rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider"
                >
                  LIVE SYNC
                </span>
              </div>
              <p style={{ color: PALETTE.muted }} className="text-[11px]">
                Indiranagar 100ft Rd, Bengaluru · {ent.label} ·{' '}
                <span className="font-mono">{tenant.slug}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={simulating}
              onClick={() => void simulateOrder()}
              style={{
                backgroundColor: '#1D4ED8',
                color: '#FFFFFF',
              }}
              className="rounded-md px-3 py-1.5 text-[11px] font-bold transition hover:brightness-110 disabled:opacity-50"
            >
              + Simulate Incoming QR Order
            </button>
            <a
              href={`/s/${tenant.slug}`}
              target="_blank"
              rel="noreferrer"
              style={{
                backgroundColor: PALETTE.card,
                borderColor: PALETTE.border,
                color: '#FBBF24',
              }}
              className="rounded-md border px-3 py-1.5 text-[11px] font-bold transition hover:brightness-110"
            >
              Open Customer QR Menu ↗
            </a>
            <button
              type="button"
              onClick={() => setDrawer('studio')}
              style={{
                backgroundColor: PALETTE.card,
                borderColor: PALETTE.border,
                color: PALETTE.text,
              }}
              className="rounded-md border px-3 py-1.5 text-[11px] font-bold transition hover:brightness-110"
            >
              ✦ Menu &amp; GST
            </button>
            <button
              type="button"
              onClick={() => setDrawer('vendor')}
              style={{
                backgroundColor: PALETTE.card,
                borderColor: PALETTE.border,
                color: PALETTE.text,
              }}
              className="rounded-md border px-3 py-1.5 text-[11px] font-bold transition hover:brightness-110"
            >
              🧾 Vendor Bill
            </button>
          </div>
        </header>

        {/* 4-Card KPI Strip */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div
            style={{ backgroundColor: PALETTE.card, borderColor: PALETTE.border }}
            className="rounded-xl border px-4 py-3.5"
          >
            <div style={{ color: PALETTE.muted }} className="text-[11px]">
              Today&apos;s Revenue
            </div>
            <div className="mt-1 font-mono text-xl font-extrabold tabular-nums text-sky-400">
              ₹{stats.todayRevenue.toLocaleString('en-IN')}
            </div>
          </div>

          <div
            style={{ backgroundColor: PALETTE.card, borderColor: PALETTE.border }}
            className="rounded-xl border px-4 py-3.5"
          >
            <div style={{ color: PALETTE.muted }} className="text-[11px]">
              Active Kitchen Queue
            </div>
            <div className="mt-1 font-mono text-xl font-extrabold tabular-nums text-amber-400">
              {stats.activeQueue}
            </div>
          </div>

          <div
            style={{ backgroundColor: PALETTE.card, borderColor: PALETTE.border }}
            className="rounded-xl border px-4 py-3.5"
          >
            <div style={{ color: PALETTE.muted }} className="text-[11px]">
              90-Day Total Orders
            </div>
            <div className="mt-1 font-mono text-xl font-extrabold tabular-nums text-indigo-400">
              {stats.orders90}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('inventory')}
            style={{ backgroundColor: PALETTE.card, borderColor: PALETTE.border }}
            className="text-left rounded-xl border px-4 py-3.5 transition hover:brightness-110"
          >
            <div style={{ color: PALETTE.muted }} className="text-[11px]">
              Low Stock Alerts
            </div>
            <div
              className="mt-1 font-mono text-xl font-extrabold tabular-nums"
              style={{ color: lowStockCount > 0 ? PALETTE.rose : PALETTE.emerald }}
            >
              {lowStockCount}
            </div>
          </button>
        </section>

        {/* Tab Strip */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {(
            [
              ['queue', 'Live Kitchen Queue (FIFO)'],
              ['ledger', '3-Month Bills & Statements'],
              ['charts', 'Sales & Beverage Charts'],
              ['inventory', 'Inventory & Reorder Alerts'],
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
                    ? { backgroundColor: PALETTE.amber, color: PALETTE.amberInk }
                    : {
                        backgroundColor: PALETTE.card,
                        borderColor: PALETTE.border,
                        color: '#CBD5E1',
                      }
                }
                className={`rounded-md px-3.5 py-2 text-xs font-extrabold transition ${
                  active ? '' : 'border hover:text-white'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: LIVE KITCHEN QUEUE (Ticket Cards) */}
        {activeTab === 'queue' && (
          <section className="grid gap-3.5 md:grid-cols-2 lg:grid-cols-3">
            {openTickets.length === 0 ? (
              <div
                style={{ backgroundColor: PALETTE.card, borderColor: PALETTE.border }}
                className="col-span-full rounded-xl border p-8 text-center text-xs text-slate-400"
              >
                No open kitchen tickets. Click <strong>+ Simulate Incoming QR Order</strong> or order from{' '}
                <span className="font-mono">/s/{tenant.slug}</span>.
              </div>
            ) : (
              openTickets.map((order, idx) => {
                const locked = order.id !== firstIncompleteId;
                const isTakeaway = String(order.order_type || '')
                  .toUpperCase()
                  .includes('TAKE');
                const items = Array.isArray(order.items) ? order.items : [];
                const total = Number(order.total_inr ?? order.total_amount ?? 0) || 0;
                const dt = order.created_at ? new Date(order.created_at) : null;
                const timeStr =
                  dt && Number.isFinite(dt.getTime())
                    ? dt.toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: true,
                      })
                    : '';

                const canPrepare = !locked && order.status === 'ACCEPTED';
                const canReady = !locked && order.status === 'STARTED_PREPARING';
                const canComplete = !locked && order.status === 'READY_TO_TAKE';

                return (
                  <article
                    key={order.id}
                    style={{
                      backgroundColor: PALETTE.card,
                      borderColor: locked ? PALETTE.border : 'rgba(245, 158, 11, 0.45)',
                    }}
                    className={`rounded-xl border p-4 space-y-3 ${locked ? 'opacity-65' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        style={{
                          backgroundColor: isTakeaway
                            ? 'rgba(99, 102, 241, 0.18)'
                            : 'rgba(16, 185, 129, 0.16)',
                          color: isTakeaway ? '#A5B4FC' : '#34D399',
                        }}
                        className="rounded px-2 py-0.5 font-mono text-[9px] font-bold uppercase"
                      >
                        {isTakeaway ? 'TAKEAWAY' : 'DINE-IN'}
                      </span>
                      <span
                        style={{
                          backgroundColor: locked
                            ? 'rgba(148, 163, 184, 0.14)'
                            : 'rgba(245, 158, 11, 0.18)',
                          color: locked ? '#94A3B8' : '#FBBF24',
                        }}
                        className="rounded px-2 py-0.5 font-mono text-[9px] font-bold uppercase"
                      >
                        {locked ? `LOCKED #${idx + 1}` : order.status || 'NEW'}
                      </span>
                    </div>

                    <div>
                      <div className="font-mono text-sm font-extrabold text-white">
                        {order.order_code || order.short_token || `ORD-${order.id.slice(0, 6)}`}
                      </div>
                      <div style={{ color: PALETTE.muted }} className="text-[11px]">
                        {timeStr} {order.payment_method ? `· ${order.payment_method}` : ''}
                      </div>
                    </div>

                    <div
                      style={{ borderColor: PALETTE.border }}
                      className="space-y-1.5 border-y py-2.5 text-xs"
                    >
                      {items.length === 0 ? (
                        <div className="flex justify-between text-slate-300">
                          <span>Counter Order</span>
                          <span className="font-mono">₹{total}</span>
                        </div>
                      ) : (
                        items.map((line: any, i: number) => (
                          <div key={i} className="flex justify-between text-slate-200">
                            <span>
                              {line.title || line.name || 'Item'} × {line.qty ?? line.quantity ?? 1}
                            </span>
                            <span className="font-mono text-slate-300">
                              ₹{Number(line.price_inr ?? line.price ?? 0) * (line.qty ?? 1) || ''}
                            </span>
                          </div>
                        ))
                      )}
                      {order.note && (
                        <div className="text-[11px] text-amber-300/90">
                          Note: &ldquo;{order.note}&rdquo;
                        </div>
                      )}
                      <div className="flex justify-between pt-1 font-bold text-white">
                        <span>Paid Total</span>
                        <span className="font-mono">₹{total}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        disabled={busyOrderId === order.id || !canPrepare}
                        onClick={() => void transition(order, 'STARTED_PREPARING')}
                        style={{
                          backgroundColor: '#D97706',
                          color: '#FFFFFF',
                        }}
                        className="rounded-md py-1.5 text-[11px] font-bold transition hover:brightness-110 disabled:opacity-35"
                      >
                        Prepare
                      </button>
                      <button
                        type="button"
                        disabled={busyOrderId === order.id || !canReady}
                        onClick={() => void transition(order, 'READY_TO_TAKE')}
                        style={{
                          backgroundColor: '#059669',
                          color: '#FFFFFF',
                        }}
                        className="rounded-md py-1.5 text-[11px] font-bold transition hover:brightness-110 disabled:opacity-35"
                      >
                        Ready
                      </button>
                      <button
                        type="button"
                        disabled={busyOrderId === order.id || !canComplete}
                        onClick={() => void transition(order, 'COMPLETED')}
                        style={{
                          backgroundColor: '#1E293B',
                          color: '#E2E8F0',
                        }}
                        className="rounded-md py-1.5 text-[11px] font-bold transition hover:brightness-110 disabled:opacity-35"
                      >
                        ✓ Handed
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </section>
        )}

        {/* TAB 2: 90-DAY BILL LEDGER */}
        {activeTab === 'ledger' && (
          <OwnerBillLedgerSection orders={orders} shopName={tenant.name} />
        )}

        {/* TAB 3: SALES & BEVERAGE CHARTS */}
        {activeTab === 'charts' && <OwnerSalesChartsSection orders={orders} />}

        {/* TAB 4: INVENTORY */}
        {activeTab === 'inventory' && (
          <OwnerInventorySection
            supabase={supabase}
            tenantId={tenant.id}
            onLowStockCountChange={setLowStockCount}
          />
        )}
      </div>

      {/* DRAWER: MENU & GST STUDIO */}
      {drawer === 'studio' && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
          <div
            style={{ backgroundColor: PALETTE.card, borderColor: PALETTE.border }}
            className="h-full w-full max-w-lg overflow-y-auto border-l p-6 space-y-5"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-sm font-extrabold text-white">Menu Upload &amp; GST Studio</h2>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className="rounded-md border border-slate-700 px-3 py-1 text-xs font-bold text-slate-200"
              >
                Close ✕
              </button>
            </div>

            <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="text-xs font-bold text-amber-400">Add Menu Item + Image</div>
              <input
                style={drawerInputStyle}
                className="w-full rounded-lg border px-3 py-2 text-xs"
                placeholder="Item name"
                value={newItemTitle}
                onChange={(e) => setNewItemTitle(e.target.value)}
              />
              <input
                style={drawerInputStyle}
                className="w-full rounded-lg border px-3 py-2 text-xs"
                placeholder="Price INR"
                value={newItemPrice}
                onChange={(e) => setNewItemPrice(e.target.value)}
              />
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="text-xs text-slate-300"
              />
              <button
                type="button"
                disabled={uploadingItem}
                onClick={() => void addMenuItem()}
                style={{ backgroundColor: PALETTE.amber, color: PALETTE.amberInk }}
                className="rounded-lg px-4 py-2 text-xs font-extrabold disabled:opacity-40"
              >
                {uploadingItem ? 'Uploading…' : 'Upload Item'}
              </button>
            </div>

            <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="text-xs font-bold text-white">Banners &amp; Plan Billing</div>
              <input
                style={drawerInputStyle}
                className="w-full rounded-lg border px-3 py-2 text-xs"
                value={tenant.special_banner ?? ''}
                onChange={(e) => setTenant({ ...tenant, special_banner: e.target.value })}
                placeholder="Today's Special"
              />
              <input
                style={drawerInputStyle}
                className="w-full rounded-lg border px-3 py-2 text-xs"
                value={tenant.offer_banner ?? ''}
                onChange={(e) => setTenant({ ...tenant, offer_banner: e.target.value })}
                placeholder="Offers Banner"
              />
              {ent.allowGstBlock ? (
                <div className="space-y-2">
                  <input
                    style={drawerInputStyle}
                    className="w-full rounded-lg border px-3 py-2 text-xs"
                    value={tenant.brand_name ?? ''}
                    onChange={(e) => setTenant({ ...tenant, brand_name: e.target.value })}
                    placeholder="Custom Brand Name"
                  />
                  <input
                    style={drawerInputStyle}
                    className="w-full rounded-lg border px-3 py-2 text-xs"
                    value={tenant.gstin ?? ''}
                    onChange={(e) => setTenant({ ...tenant, gstin: e.target.value })}
                    placeholder="GSTIN"
                  />
                  <input
                    style={drawerInputStyle}
                    className="w-full rounded-lg border px-3 py-2 text-xs"
                    value={tenant.bill_bg_url ?? ''}
                    onChange={(e) => setTenant({ ...tenant, bill_bg_url: e.target.value })}
                    placeholder="Bill Background Image URL"
                  />
                </div>
              ) : (
                <p className="text-[11px] text-amber-300/90">
                  Custom brand billing &amp; GST header unlock on Top-End.
                </p>
              )}
              <button
                type="button"
                disabled={savingBrand}
                onClick={() => void saveBrandConfig()}
                style={{ backgroundColor: PALETTE.amber, color: PALETTE.amberInk }}
                className="rounded-lg px-4 py-2 text-xs font-extrabold disabled:opacity-40"
              >
                {savingBrand ? 'Saving…' : 'Save Portal Settings'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DRAWER: VENDOR GST INVOICE */}
      {drawer === 'vendor' && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
          <div
            style={{ backgroundColor: PALETTE.card, borderColor: PALETTE.border }}
            className="h-full w-full max-w-md overflow-y-auto border-l p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-sm font-extrabold text-white">Vendor GST Invoice</h2>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className="rounded-md border border-slate-700 px-3 py-1 text-xs font-bold text-slate-200"
              >
                Close ✕
              </button>
            </div>

            <input
              style={drawerInputStyle}
              className="w-full rounded-lg border px-3 py-2 text-xs"
              placeholder="Vendor Name"
              value={vendor.name}
              onChange={(e) => setVendor({ ...vendor, name: e.target.value })}
            />
            <input
              style={drawerInputStyle}
              className="w-full rounded-lg border px-3 py-2 text-xs"
              placeholder="Vendor GSTIN"
              value={vendor.gstin}
              onChange={(e) => setVendor({ ...vendor, gstin: e.target.value })}
            />
            <input
              style={drawerInputStyle}
              className="w-full rounded-lg border px-3 py-2 text-xs"
              placeholder="WhatsApp Number"
              value={vendor.phone}
              onChange={(e) => setVendor({ ...vendor, phone: e.target.value })}
            />
            <input
              style={drawerInputStyle}
              className="w-full rounded-lg border px-3 py-2 text-xs"
              placeholder="Vendor Email"
              value={vendor.email}
              onChange={(e) => setVendor({ ...vendor, email: e.target.value })}
            />
            <input
              style={drawerInputStyle}
              className="w-full rounded-lg border px-3 py-2 text-xs"
              placeholder="Amount INR"
              value={vendor.amount}
              onChange={(e) => setVendor({ ...vendor, amount: e.target.value })}
            />
            <button
              type="button"
              disabled={sendingInvoice}
              onClick={() => void sendVendorBill()}
              style={{ backgroundColor: PALETTE.amber, color: PALETTE.amberInk }}
              className="w-full rounded-lg py-2.5 text-xs font-extrabold disabled:opacity-40"
            >
              {sendingInvoice ? 'Sending…' : 'Generate & Send Invoice'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
