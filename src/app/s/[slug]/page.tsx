'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { createBrowserClient } from '@supabase/ssr';

type Tenant = {
  id: string;
  slug: string;
  name: string;
  plan_code?: string | null;
};

type MenuItem = {
  id: string;
  tenant_id: string;
  name: string;
  price: number;
  category?: string | null;
  description?: string | null;
  emoji?: string | null;
  is_available?: boolean | null;
};

type OrderRow = {
  id: string;
  tenant_id: string;
  order_code?: string | null;
  short_token?: string | null;
  order_type?: 'dine-in' | 'takeaway' | string | null;
  customer_name?: string | null;
  kitchen_note?: string | null;
  items?: Array<{ id: string; name: string; qty: number; price: number }> | null;
  subtotal?: number | null;
  packaging_fee?: number | null;
  gst?: number | null;
  total_amount?: number | null;
  status: string;
  created_at?: string;
};

export default function CustomerShopPortal() {
  const params = useParams<{ slug: string }>();
  const slug = params?.slug || '0mini-chai';

  const supabase = useMemo(
    () =>
      createBrowserClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
      ),
    []
  );

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);

  const [view, setView] = useState<'menu' | 'checkout' | 'tracker'>('menu');
  const [diningMode, setDiningMode] = useState<'dine-in' | 'takeaway'>('dine-in');
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [custName, setCustName] = useState('');
  const [custNote, setCustNote] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 4000);
  }

  function playChime(type: 'preparing' | 'ready' | 'new') {
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new Ctx();
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') ctx.resume();
      const now = ctx.currentTime;
      const notes = type === 'ready' ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type === 'ready' ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.12);
        gain.gain.setValueAtTime(0.18, now + idx * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.12 + 0.5);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.12);
        osc.stop(now + idx * 0.12 + 0.5);
      });
    } catch {
      // Ignore autoplay blocks
    }
  }

  async function loadShop() {
    setLoading(true);
    setErrorMsg('');
    try {
      const { data: tData, error: tErr } = await supabase
        .from('tenants')
        .select('*')
        .eq('slug', slug)
        .single();

      if (tErr || !tData) {
        setErrorMsg(`Shop "${slug}" not found or unavailable.`);
        return;
      }
      setTenant(tData as Tenant);

      const [{ data: mData }, { data: oData }] = await Promise.all([
        supabase.from('menu_items').select('*').eq('tenant_id', tData.id).order('name'),
        supabase
          .from('orders')
          .select('*')
          .eq('tenant_id', tData.id)
          .order('created_at', { ascending: false })
          .limit(30),
      ]);

      setMenu((mData || []) as MenuItem[]);
      setOrders((oData || []) as OrderRow[]);
    } catch {
      setErrorMsg('Unable to load shop portal. Please refresh.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadShop();
  }, [slug]);

  // Live Realtime updates for queue & active order
  useEffect(() => {
    if (!tenant?.id) return;
    const channel = supabase
      .channel(`cust-orders-${tenant.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: `tenant_id=eq.${tenant.id}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const next = payload.new as OrderRow;
            setOrders((prev) => [next, ...prev]);
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as OrderRow;
            setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
            if (activeOrderId && updated.id === activeOrderId) {
              const s = (updated.status || '').toLowerCase();
              if (s.includes('prepar')) {
                playChime('preparing');
                showToast(`👨‍🍳 Your order ${updated.short_token || ''} is now preparing!`);
              } else if (s.includes('ready')) {
                playChime('ready');
                showToast(`🔔 Order ${updated.short_token || ''} is READY to collect!`);
              }
            }
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [tenant?.id, activeOrderId]);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(menu.map((m) => m.category || 'Menu')))],
    [menu]
  );

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menu.filter((item) => {
      const cat = item.category || 'Menu';
      const matchCat = category === 'All' || cat === category;
      const matchText =
        item.name.toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q);
      return matchCat && matchText;
    });
  }, [menu, category, search]);

  const cartSummary = useMemo(() => {
    const items: Array<MenuItem & { qty: number }> = [];
    let count = 0;
    let subtotal = 0;
    let bevCount = 0;
    let snackCount = 0;

    for (const [id, qty] of Object.entries(cart)) {
      const found = menu.find((m) => m.id === id);
      if (found && qty > 0) {
        items.push({ ...found, qty });
        count += qty;
        subtotal += Number(found.price) * qty;
        const isBev =
          (found.category || '').toLowerCase().includes('bev') ||
          found.name.toLowerCase().includes('chai') ||
          found.name.toLowerCase().includes('tea') ||
          found.name.toLowerCase().includes('coffee');
        if (isBev) bevCount += qty;
        else snackCount += qty;
      }
    }

    const packFee = diningMode === 'takeaway' && count > 0 ? bevCount * 5 + snackCount * 8 + 5 : 0;
    const gst = Number(((subtotal + packFee) * 0.05).toFixed(2));
    const total = Number((subtotal + packFee + gst).toFixed(2));
    return { items, count, subtotal, packFee, gst, total };
  }, [cart, menu, diningMode]);

  function updateQty(id: string, delta: number) {
    setCart((prev) => {
      const next = (prev[id] || 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      }
      return { ...prev, [id]: next };
    });
  }

  async function placeOrder() {
    if (!tenant || cartSummary.count === 0) return;
    setPlacingOrder(true);
    try {
      const seq = String(orders.length + 1).padStart(2, '0');
      const now = new Date();
      const hh = String(now.getHours() % 12 || 12).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const period = now.getHours() < 12 ? 'AM' : 'PM';
      const orderCode =
        diningMode === 'takeaway' ? `TKW-${period} ${hh}${mm}@${seq}` : `${period} ${hh}${mm}#${seq}`;

      const payload = {
        tenant_id: tenant.id,
        status: 'placed',
        customer_name: custName.trim() || (diningMode === 'takeaway' ? 'Parcel Guest' : 'Counter Guest'),
        total_amount: cartSummary.total,
        order_code: orderCode,
        short_token: `#${seq}`,
        order_type: diningMode,
        kitchen_note: custNote.trim(),
        items: cartSummary.items.map((i) => ({
          id: i.id,
          name: i.name,
          qty: i.qty,
          price: Number(i.price),
        })),
        subtotal: cartSummary.subtotal,
        packaging_fee: cartSummary.packFee,
        gst: cartSummary.gst,
      };

      const { data, error } = await supabase.from('orders').insert(payload).select().single();
      if (error || !data) {
        showToast('Could not place order. Please check Supabase orders columns.');
        return;
      }

      setActiveOrderId((data as OrderRow).id);
      setCart({});
      setCustNote('');
      playChime('new');
      showToast(`✅ Order ${orderCode} placed!`);
      setView('tracker');
    } finally {
      setPlacingOrder(false);
    }
  }

  const preparingOrders = orders.filter((o) => (o.status || '').toLowerCase().includes('prepar'));
  const readyOrders = orders.filter((o) => (o.status || '').toLowerCase().includes('ready'));
  const activeOrder = orders.find((o) => o.id === activeOrderId) || null;

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fdf8f2] flex items-center justify-center p-6 text-[#231711] font-semibold">
        Loading shop portal...
      </div>
    );
  }

  if (errorMsg || !tenant) {
    return (
      <div className="min-h-screen bg-[#fdf8f2] flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-white rounded-2xl border border-amber-200 p-6 text-center space-y-3 shadow-sm">
          <div className="text-3xl">☕</div>
          <h1 className="font-extrabold text-lg text-[#231711]">Shop Unavailable</h1>
          <p className="text-xs text-slate-500">{errorMsg}</p>
          <button
            onClick={loadShop}
            className="px-4 py-2 rounded-xl bg-[#231711] text-white text-xs font-extrabold"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fdf8f2] text-slate-900 flex flex-col">
      {toast && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md bg-[#231711] text-white border-l-4 border-emerald-400 px-4 py-3 rounded-2xl shadow-xl text-xs font-bold">
          {toast}
        </div>
      )}

      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#231711] text-white shadow-md border-b border-[#4e3326]/60">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#d97706] text-[#17100c] flex items-center justify-center font-extrabold text-lg">
              ☕
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-extrabold text-sm sm:text-base tracking-tight leading-none">
                  {tenant.name}
                </h1>
                <span className="px-2 py-0.5 rounded-full bg-emerald-600/25 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold">
                  ● Instant Web Menu
                </span>
              </div>
              <p className="text-[11px] text-amber-200/80 mt-0.5">
                No App Required • Order, Pay & Track Live
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                playChime('preparing');
                showToast('🔔 Audio notifications enabled!');
              }}
              className="px-2.5 py-1.5 rounded-xl bg-[#36231a] hover:bg-[#4e3326] border border-[#4e3326] text-amber-200 text-[11px] font-semibold"
            >
              🔔 Alerts
            </button>
            {activeOrder && (
              <button
                onClick={() => setView('tracker')}
                className="px-3 py-1.5 rounded-xl bg-[#d97706] text-[#17100c] text-xs font-extrabold font-mono"
              >
                {activeOrder.short_token || 'Order'} • {activeOrder.status}
              </button>
            )}
          </div>
        </div>

        {/* Live Kitchen Queue Bar */}
        <div className="bg-[#17100c] border-t border-[#36231a] px-4 py-2">
          <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 overflow-x-auto">
              <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                🔥 Preparing
              </span>
              <span className="font-mono font-bold text-amber-200 text-[11px]">
                {preparingOrders.length
                  ? preparingOrders.map((o) => o.short_token || o.id.slice(0, 4)).join(', ')
                  : 'Counter clear'}
              </span>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto">
              <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-emerald-500/25 text-emerald-300 border border-emerald-500/40">
                ✅ Ready Now
              </span>
              <span className="font-mono font-bold text-emerald-300 text-[11px]">
                {readyOrders.length
                  ? readyOrders.map((o) => o.short_token || o.id.slice(0, 4)).join(', ')
                  : '—'}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* MENU VIEW */}
      {view === 'menu' && (
        <main className="flex-1 max-w-4xl w-full mx-auto px-4 pt-4 pb-28 space-y-4">
          {/* Dining Mode Switcher */}
          <div className="bg-white rounded-2xl p-3 border border-amber-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#92400e]">
                Step 1 • Select Order Mode
              </span>
              <p className="text-xs text-slate-500">
                {diningMode === 'dine-in'
                  ? 'Dine-In at Table / Counter • Zero packaging fees'
                  : 'Takeaway Parcel • ₹5 cups, ₹8 snack boxes & ₹5 eco bag'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl sm:w-72">
              <button
                onClick={() => setDiningMode('dine-in')}
                className={`py-2 px-3 rounded-lg text-xs font-extrabold transition ${
                  diningMode === 'dine-in' ? 'bg-[#047857] text-white shadow-sm' : 'text-slate-600'
                }`}
              >
                🍽️ Dine-In
              </button>
              <button
                onClick={() => setDiningMode('takeaway')}
                className={`py-2 px-3 rounded-lg text-xs font-extrabold transition ${
                  diningMode === 'takeaway' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600'
                }`}
              >
                🥡 Takeaway
              </button>
            </div>
          </div>

          {/* Search & Category Filter */}
          <div className="space-y-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Masala Chai, Filter Coffee, Bun Maska..."
              className="w-full px-4 py-2.5 text-xs sm:text-sm bg-white border border-amber-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#d97706]"
            />
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCategory(cat)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold whitespace-nowrap ${
                    category === cat
                      ? 'bg-[#231711] text-white'
                      : 'bg-white border border-amber-200 text-slate-600'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Menu Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {filteredMenu.map((item) => {
              const qty = cart[item.id] || 0;
              return (
                <div
                  key={item.id}
                  className="bg-white rounded-2xl p-3.5 border border-amber-200/70 flex items-center justify-between gap-3 shadow-sm"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-[#fbeed9] border border-amber-200 flex items-center justify-center text-2xl shrink-0">
                      {item.emoji || '☕'}
                    </div>
                    <div>
                      <h3 className="font-extrabold text-sm text-slate-900">{item.name}</h3>
                      {item.description && (
                        <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                          {item.description}
                        </p>
                      )}
                      <div className="font-mono font-extrabold text-sm text-[#231711] mt-1">
                        ₹{item.price}
                      </div>
                    </div>
                  </div>

                  {qty === 0 ? (
                    <button
                      onClick={() => updateQty(item.id, 1)}
                      className="px-4 py-2 rounded-xl bg-[#fbeed9] hover:bg-[#f5d9ae] text-[#17100c] border border-amber-400/50 font-extrabold text-xs shrink-0"
                    >
                      + ADD
                    </button>
                  ) : (
                    <div className="flex items-center bg-[#231711] text-white rounded-xl overflow-hidden shrink-0">
                      <button
                        onClick={() => updateQty(item.id, -1)}
                        className="px-2.5 py-1.5 text-xs font-extrabold hover:bg-[#4e3326]"
                      >
                        −
                      </button>
                      <span className="px-2.5 text-xs font-mono font-extrabold">{qty}</span>
                      <button
                        onClick={() => updateQty(item.id, 1)}
                        className="px-2.5 py-1.5 text-xs font-extrabold hover:bg-[#4e3326]"
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </main>
      )}

      {/* CHECKOUT VIEW */}
      {view === 'checkout' && (
        <section className="flex-1 max-w-2xl w-full mx-auto px-4 py-4 pb-24 space-y-4">
          <button
            onClick={() => setView('menu')}
            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold"
          >
            ← Back to Menu
          </button>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Selected Items ({diningMode === 'takeaway' ? 'Takeaway' : 'Dine-In'})
            </h2>
            {cartSummary.items.map((item) => (
              <div key={item.id} className="flex items-center justify-between text-xs">
                <span className="font-bold">
                  {item.qty}× {item.name}
                </span>
                <span className="font-mono font-extrabold">₹{(Number(item.price) * item.qty).toFixed(2)}</span>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={custName}
              onChange={(e) => setCustName(e.target.value)}
              placeholder="Your Name / Table No. (Optional)"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />
            <input
              type="text"
              value={custNote}
              onChange={(e) => setCustNote(e.target.value)}
              placeholder="Kitchen Note (e.g., Less sugar)"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 text-xs">
            <div className="flex justify-between">
              <span>Item Total</span>
              <span className="font-mono">₹{cartSummary.subtotal.toFixed(2)}</span>
            </div>
            {diningMode === 'takeaway' && (
              <div className="flex justify-between text-indigo-700 font-bold">
                <span>Takeaway Packaging & Bag</span>
                <span className="font-mono">₹{cartSummary.packFee.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>GST (5%)</span>
              <span className="font-mono">₹{cartSummary.gst.toFixed(2)}</span>
            </div>
            <div className="pt-2 border-t border-dashed flex justify-between font-extrabold text-base">
              <span>To Pay</span>
              <span className="font-mono">₹{cartSummary.total.toFixed(2)}</span>
            </div>
          </div>

          <button
            disabled={placingOrder}
            onClick={placeOrder}
            className="w-full py-4 rounded-2xl bg-[#2b84ea] hover:bg-blue-600 text-white font-extrabold text-sm shadow-lg disabled:opacity-60"
          >
            {placingOrder ? 'Placing Order...' : `Pay & Place Order • ₹${cartSummary.total.toFixed(2)}`}
          </button>
        </section>
      )}

      {/* LIVE TRACKER VIEW */}
      {view === 'tracker' && activeOrder && (
        <section className="flex-1 max-w-2xl w-full mx-auto px-4 py-4 pb-20 space-y-4">
          <button
            onClick={() => setView('menu')}
            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold"
          >
            + Order More Items
          </button>

          <div className="rounded-3xl p-5 bg-white border-2 border-emerald-400 shadow-md space-y-2">
            <div className="flex items-center justify-between">
              <span className="px-3 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-extrabold uppercase">
                Status: {activeOrder.status}
              </span>
              <span className="font-mono font-extrabold text-xl text-emerald-900">
                {activeOrder.short_token || ''}
              </span>
            </div>
            <h2 className="font-extrabold text-xl text-slate-900">
              {activeOrder.order_code || 'Order Confirmed'}
            </h2>
            <p className="text-xs text-slate-600">
              Keep this page open—you’ll hear an alert when your order moves to{' '}
              <strong>Preparing</strong> and <strong>Ready</strong>.
            </p>
          </div>
        </section>
      )}

      {/* Floating Bottom Cart Bar */}
      {view === 'menu' && cartSummary.count > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 p-3 bg-gradient-to-t from-[#fdf8f2] via-[#fdf8f2]/95 to-transparent">
          <div className="max-w-4xl mx-auto">
            <button
              onClick={() => setView('checkout')}
              className="w-full py-3.5 px-5 rounded-2xl bg-[#231711] text-white shadow-xl flex items-center justify-between"
            >
              <div className="flex items-center gap-3">
                <span className="px-2.5 py-1 rounded-xl bg-[#d97706] text-[#17100c] font-mono font-extrabold text-xs">
                  {cartSummary.count} Items
                </span>
                <span className="text-xs font-extrabold">
                  {diningMode === 'takeaway' ? 'Takeaway Order' : 'Dine-In Order'}
                </span>
              </div>
              <span className="font-mono font-extrabold text-sm">
                ₹{cartSummary.total.toFixed(2)} →
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
