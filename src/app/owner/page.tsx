'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getPlanEntitlements, type PlanCode } from '@/lib/entitlements';
import OwnerInventorySection from '@/components/OwnerInventorySection';
import OwnerSalesChartsSection from '@/components/OwnerSalesChartsSection';
import OwnerBillLedgerSection from '@/components/OwnerBillLedgerSection';

export default function OwnersPortal() {
  const supabase = createClient();
  const [tenant, setTenant] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [lowStockCount, setLowStockCount] = useState(0);
  const [vendor, setVendor] = useState({ name: '', gstin: '', phone: '', email: '', amount: '1200' });
  const [newItemTitle, setNewItemTitle] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('40');
  const [file, setFile] = useState<File | null>(null);
  const [activeTab, setActiveTab] = useState<'queue' | 'ledger' | 'charts' | 'inventory'>('queue');

  async function refresh() {
    const { data: t } = await supabase.from('tenants').select('*').eq('slug', '0mini-chai').single();
    if (!t) return;
    setTenant(t);
    const { data: o } = await supabase.from('orders').select('*').eq('tenant_id', t.id).order('created_at', { ascending: true });
    setOrders(o ?? []);
  }

  useEffect(() => {
    refresh();
    const ch = supabase
      .channel('owner-orders')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, refresh)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  async function transition(order: any, nextStatus: 'STARTED_PREPARING' | 'READY_TO_TAKE' | 'COMPLETED') {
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
    if (!res.ok) alert(data.error);
    refresh();
  }

  async function addMenuItem() {
    if (!tenant || !newItemTitle) return;
    let imageUrl: string | null = null;
    if (file) {
      const path = `${tenant.id}/${Date.now()}-${file.name}`;
      const { error } = await supabase.storage.from('menu-images').upload(path, file);
      if (!error) {
        imageUrl = supabase.storage.from('menu-images').getPublicUrl(path).data.publicUrl;
      }
    }
    await supabase.from('menu_items').insert({
      tenant_id: tenant.id,
      title: newItemTitle,
      price_inr: Number(newItemPrice),
      image_url: imageUrl,
    });
    setNewItemTitle('');
    setFile(null);
    alert('Menu item uploaded');
  }

  async function sendVendorBill() {
    if (!tenant) return;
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
    alert(res.ok ? `Sent & queued (${data.invoice.channel_status})` : data.error);
  }

  async function saveBrandConfig() {
    if (!tenant) return;
    await supabase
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
    alert('Saved');
  }

  if (!tenant) return <div className="p-6">Loading Owners Portal...</div>;
  const ent = getPlanEntitlements(tenant.plan_code as PlanCode, tenant.daily_scan_limit);
  const firstIncompleteId = orders.find((o) => o.status !== 'COMPLETED')?.id;

  return (
    <main className="mx-auto max-w-4xl p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Owners Portal — {tenant.name}</h1>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-rose-950/60 border border-rose-500/40 px-3 py-1 text-xs text-rose-300">
            Low Stock: {lowStockCount}
          </span>
          <span className="rounded-full bg-neutral-900 px-3 py-1 text-xs text-white">{ent.label}</span>
        </div>
      </div>

      {/* TAB BUTTON BAR */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('queue')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold ${
            activeTab === 'queue'
              ? 'bg-amber-500 text-slate-950'
              : 'bg-slate-900 text-slate-300 border border-slate-800'
          }`}
        >
          Live Kitchen Queue
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('charts')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold ${
            activeTab === 'charts'
              ? 'bg-amber-500 text-slate-950'
              : 'bg-slate-900 text-slate-300 border border-slate-800'
          }`}
        >
          Sales &amp; Beverage Charts
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ledger')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold ${
            activeTab === 'ledger'
              ? 'bg-amber-500 text-slate-950'
              : 'bg-slate-900 text-slate-300 border border-slate-800'
          }`}
        >
          3-Month Bills &amp; Statements
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('inventory')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold ${
            activeTab === 'inventory'
              ? 'bg-amber-500 text-slate-950'
              : 'bg-slate-900 text-slate-300 border border-slate-800'
          }`}
        >
          📦 Inventory &amp; Reorder Alerts
        </button>
      </div>

      {activeTab === 'queue' && (
        <section className="rounded-xl border p-4 space-y-3">
          <h2 className="font-semibold">Gated Order Queue (1 Active Order at a Time)</h2>
          {orders.map((o) => {
            const locked = o.status !== 'COMPLETED' && o.id !== firstIncompleteId;
            return (
              <div key={o.id} className={`rounded-lg border p-3 ${locked ? 'opacity-50' : ''}`}>
                <div className="flex justify-between text-sm font-medium">
                  <span>{o.items?.[0]?.title} — ₹{o.total_inr}</span>
                  <span>{o.status} {locked ? '(LOCKED)' : ''}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button disabled={locked || o.status !== 'ACCEPTED'} onClick={() => transition(o, 'STARTED_PREPARING')} className="rounded border px-2 py-1 text-xs">
                    Started Preparing
                  </button>
                  <button disabled={locked || o.status !== 'STARTED_PREPARING'} onClick={() => transition(o, 'READY_TO_TAKE')} className="rounded border px-2 py-1 text-xs">
                    Ready to Take
                  </button>
                  <button disabled={locked || o.status !== 'READY_TO_TAKE'} onClick={() => transition(o, 'COMPLETED')} className="rounded bg-black px-2 py-1 text-xs text-white">
                    Complete Order
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {activeTab === 'ledger' && (
        <OwnerBillLedgerSection orders={orders} shopName={tenant.name} />
      )}

      {activeTab === 'charts' && (
        <OwnerSalesChartsSection orders={orders} />
      )}

      {activeTab === 'inventory' && (
        <OwnerInventorySection
          supabase={supabase}
          tenantId={tenant.id}
          onLowStockCountChange={setLowStockCount}
        />
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-xl border p-4 space-y-2">
          <h2 className="font-semibold">Menu Item + Image Upload</h2>
          <input className="w-full rounded border p-2 text-sm" placeholder="Item name" value={newItemTitle} onChange={(e) => setNewItemTitle(e.target.value)} />
          <input className="w-full rounded border p-2 text-sm" placeholder="Price INR" value={newItemPrice} onChange={(e) => setNewItemPrice(e.target.value)} />
          <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-xs" />
          <button onClick={addMenuItem} className="rounded bg-black px-3 py-2 text-xs text-white">Upload Item</button>
        </section>

        <section className="rounded-xl border p-4 space-y-2">
          <h2 className="font-semibold">Vendor GST Invoice (WhatsApp + Email)</h2>
          <input className="w-full rounded border p-2 text-sm" placeholder="Vendor Name" value={vendor.name} onChange={(e) => setVendor({ ...vendor, name: e.target.value })} />
          <input className="w-full rounded border p-2 text-sm" placeholder="Vendor GSTIN" value={vendor.gstin} onChange={(e) => setVendor({ ...vendor, gstin: e.target.value })} />
          <input className="w-full rounded border p-2 text-sm" placeholder="WhatsApp Number" value={vendor.phone} onChange={(e) => setVendor({ ...vendor, phone: e.target.value })} />
          <input className="w-full rounded border p-2 text-sm" placeholder="Vendor Email" value={vendor.email} onChange={(e) => setVendor({ ...vendor, email: e.target.value })} />
          <input className="w-full rounded border p-2 text-sm" placeholder="Amount INR" value={vendor.amount} onChange={(e) => setVendor({ ...vendor, amount: e.target.value })} />
          <button onClick={sendVendorBill} className="rounded bg-black px-3 py-2 text-xs text-white">Generate &amp; Send Invoice</button>
        </section>
      </div>

      <section className="rounded-xl border p-4 space-y-2">
        <h2 className="font-semibold">Landing Banners &amp; Plan-Unlocked Billing Studio</h2>
        <input className="w-full rounded border p-2 text-sm" value={tenant.special_banner} onChange={(e) => setTenant({ ...tenant, special_banner: e.target.value })} placeholder="Today's Special" />
        <input className="w-full rounded border p-2 text-sm" value={tenant.offer_banner} onChange={(e) => setTenant({ ...tenant, offer_banner: e.target.value })} placeholder="Offers Banner" />

        {ent.allowGstBlock ? (
          <div className="grid gap-2 sm:grid-cols-3 pt-2">
            <input className="rounded border p-2 text-sm" value={tenant.brand_name ?? ''} onChange={(e) => setTenant({ ...tenant, brand_name: e.target.value })} placeholder="Custom Brand Name" />
            <input className="rounded border p-2 text-sm" value={tenant.gstin ?? ''} onChange={(e) => setTenant({ ...tenant, gstin: e.target.value })} placeholder="GSTIN" />
            <input className="rounded border p-2 text-sm" value={tenant.bill_bg_url ?? ''} onChange={(e) => setTenant({ ...tenant, bill_bg_url: e.target.value })} placeholder="Bill Background Image URL" />
          </div>
        ) : (
          <p className="text-xs text-amber-700">
            Custom brand billing, GST header, and bill background image unlock automatically when Admin switches this shop to <strong>Top-End</strong>.
          </p>
        )}
        <button onClick={saveBrandConfig} className="rounded bg-black px-3 py-2 text-xs text-white">Save Portal Settings</button>
      </section>
    </main>
  );
}
