'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { getPlanEntitlements, type PlanCode } from '@/lib/entitlements';

export default function CustomerPortal() {
  const { slug } = useParams<{ slug: string }>();
  const supabase = createClient();

  const [tenant, setTenant] = useState<any>(null);
  const [menu, setMenu] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [phone, setPhone] = useState('+919845000000');
  const [showTeaPopup, setShowTeaPopup] = useState(true);

  async function loadAll() {
    const { data: t } = await supabase.from('tenants').select('*').eq('slug', slug).single();
    if (!t) return;
    setTenant(t);
    const [{ data: m }, { data: o }] = await Promise.all([
      supabase.from('menu_items').select('*').eq('tenant_id', t.id),
      supabase.from('orders').select('*').eq('tenant_id', t.id).order('created_at', { ascending: false }).limit(5),
    ]);
    setMenu(m ?? []);
    setOrders(o ?? []);
  }

  useEffect(() => {
    loadAll();
    const ch = supabase
      .channel('customer-orders')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, loadAll)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [slug]);

  async function placeOrder(item: any) {
    if (!tenant) return;
    const { data: usage } = await supabase
      .from('daily_scan_usage')
      .select('scan_count')
      .eq('tenant_id', tenant.id)
      .maybeSingle();

    const current = usage?.scan_count ?? 0;
    if (tenant.daily_scan_limit && current >= tenant.daily_scan_limit) {
      alert('Daily scan & pay limit reached for this plan.');
      return;
    }

    await supabase.from('daily_scan_usage').upsert({
      tenant_id: tenant.id,
      scan_count: current + 1,
    });

    await supabase
      .from('orders')
      .insert({
        tenant_id: tenant.id,
        customer_phone: phone,
        items: [{ title: item.title, qty: 1, price: item.price_inr }],
        total_inr: item.price_inr,
        status: 'ACCEPTED',
      });

    loadAll();
  }

  if (!tenant) return <div className="p-6">Loading shop portal...</div>;

  const ent = getPlanEntitlements(tenant.plan_code as PlanCode, tenant.daily_scan_limit);
  const completedOrder = orders.find((o) => o.status === 'COMPLETED');

  return (
    <main className="mx-auto max-w-md min-h-screen bg-neutral-50 p-4 space-y-4">
      {showTeaPopup && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm space-y-2">
          <div className="font-semibold">Leaving the office for a tea break?</div>
          <p className="text-neutral-700">
            Log in to the Customer Portal and order on your way—by the time you reach, your tea will be ready.
          </p>
          <div className="flex gap-2">
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="flex-1 rounded border bg-white px-2 py-1 text-xs"
              placeholder="Phone for pre-order"
            />
            <button onClick={() => setShowTeaPopup(false)} className="rounded bg-black px-3 py-1 text-xs text-white">
              Continue
            </button>
          </div>
        </div>
      )}

      <section className="rounded-2xl bg-neutral-900 text-white p-4 space-y-1">
        <div className="text-xs uppercase tracking-wider text-amber-400">Today&apos;s Special</div>
        <div className="text-lg font-bold">{tenant.special_banner}</div>
        <div className="text-xs text-neutral-300">Offer: {tenant.offer_banner}</div>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Scan &amp; Pay Menu</h2>
        {menu.map((item) => (
          <div key={item.id} className="flex items-center justify-between rounded-xl border bg-white p-3">
            <div>
              <div className="font-medium">{item.title}</div>
              <div className="text-sm text-neutral-600">₹{item.price_inr}</div>
            </div>
            <button onClick={() => placeOrder(item)} className="rounded-lg bg-black px-3 py-2 text-xs text-white">
              Order &amp; Pay
            </button>
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Live Preparation Queue</h2>
        {orders.map((o) => (
          <div
            key={o.id}
            style={ent.allowBillBg && tenant.bill_bg_url ? { backgroundImage: `url(${tenant.bill_bg_url})` } : undefined}
            className="rounded-xl border bg-white bg-cover p-3 space-y-1"
          >
            <div className="text-[11px] font-semibold text-neutral-500">
              {ent.billHeaderMode === 'VELZO_ONLY' && 'BILL BY: VELZO'}
              {ent.billHeaderMode === 'VELZO_AND_SHOP' && `BILL BY: VELZO × ${tenant.name}`}
              {ent.billHeaderMode === 'BRAND_ONLY' && `${tenant.brand_name || tenant.name} • GST: ${tenant.gstin || 'N/A'}`}
            </div>
            <div className="flex justify-between text-sm font-medium">
              <span>{o.items?.[0]?.title}</span>
              <span>₹{o.total_inr}</span>
            </div>
            <div className="text-xs text-amber-700">Status: {o.status}</div>
          </div>
        ))}
      </section>

      {completedOrder && ent.showSponsorAds && (
        <section className="rounded-xl border border-dashed bg-white p-3 space-y-2">
          <div className="text-[11px] font-semibold text-neutral-500">Sponsored (After Bill Complete)</div>
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded bg-red-50 p-2 font-medium text-red-700">Zomato</div>
            <div className="rounded bg-orange-50 p-2 font-medium text-orange-700">Swiggy</div>
            <div className="rounded bg-purple-50 p-2 font-medium text-purple-700">PhonePe</div>
          </div>
        </section>
      )}
    </main>
  );
}
