'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface PortalTenant {
  id: string;
  slug: string;
  name: string;
  plan_code?: string | null;
}

export interface PortalMenuItem {
  id: string;
  tenant_id: string;
  name: string;
  price: number;
  category?: string | null;
  description?: string | null;
  emoji?: string | null;
  pack_type?: 'beverage' | 'snack' | null;
  is_available?: boolean | null;
  is_popular?: boolean | null;
}

export interface PortalOrderItem {
  id: string;
  name: string;
  qty: number;
  price: number;
}

export interface PortalOrder {
  id: string;
  tenant_id: string;
  order_code?: string | null;
  short_token?: string | null;
  order_type?: 'dine-in' | 'takeaway' | string | null;
  customer_name?: string | null;
  kitchen_note?: string | null;
  items?: PortalOrderItem[] | null;
  subtotal?: number | null;
  packaging_fee?: number | null;
  gst?: number | null;
  total_amount?: number | null;
  status: string;
  created_at?: string;
}

export interface PlaceOrderInput {
  diningMode: 'dine-in' | 'takeaway';
  customerName: string;
  kitchenNote: string;
  items: PortalOrderItem[];
  subtotal: number;
  packagingFee: number;
  gst: number;
  totalAmount: number;
}

interface CustomerPortalTemplateProps {
  tenant: PortalTenant;
  menu: PortalMenuItem[];
  orders: PortalOrder[];
  activeOrderId: string | null;
  onSelectActiveOrder: (orderId: string) => void;
  onPlaceOrder: (input: PlaceOrderInput) => Promise<PortalOrder | null>;
  toastMessage?: string | null;
}

export default function CustomerPortalTemplate({
  tenant,
  menu,
  orders,
  activeOrderId,
  onSelectActiveOrder,
  onPlaceOrder,
  toastMessage,
}: CustomerPortalTemplateProps) {
  const storageKey = `velzo_my_order_${tenant.slug}`;

  const [view, setView] = useState<'menu' | 'checkout' | 'tracker'>('menu');
  const [diningMode, setDiningMode] = useState<'dine-in' | 'takeaway'>('dine-in');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [customerName, setCustomerName] = useState('');
  const [kitchenNote, setKitchenNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [localToast, setLocalToast] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastNotifiedStatusRef = useRef<string | null>(null);

  const pushToast = (msg: string) => {
    setLocalToast(msg);
    window.setTimeout(() => {
      setLocalToast((prev) => (prev === msg ? null : prev));
    }, 5000);
  };

  // Restore this phone's active order ID on reload
  useEffect(() => {
    if (!activeOrderId) {
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) : null;
      if (saved) onSelectActiveOrder(saved);
    }
  }, [activeOrderId, onSelectActiveOrder, storageKey]);

  const unlockAudioAndNotifications = async () => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
        if (audioCtxRef.current.state === 'suspended') {
          await audioCtxRef.current.resume();
        }
      }
      if ('Notification' in window && Notification.permission === 'default') {
        await Notification.requestPermission();
      }
      setAlertsEnabled(true);
      playChime('alert');
      pushToast('🔔 Alerts on! This phone will ring when your order is Ready.');
    } catch {
      pushToast('Alerts enabled for this session.');
    }
  };

  const playChime = (kind: 'alert' | 'ready') => {
    try {
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      if (ctx.state === 'suspended') void ctx.resume();
      const now = ctx.currentTime;
      const notes =
        kind === 'ready' ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = kind === 'ready' ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.12);
        gain.gain.setValueAtTime(kind === 'ready' ? 0.25 : 0.16, now + i * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.55);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.12);
        osc.stop(now + i * 0.12 + 0.55);
      });
    } catch {
      // Ignore autoplay blocks
    }
  };

  const activeOrder = orders.find((o) => o.id === activeOrderId) || null;

  // Trigger notification ONLY on the device that placed activeOrderId
  useEffect(() => {
    if (!activeOrder) return;
    const status = (activeOrder.status || '').toLowerCase();
    const key = `${activeOrder.id}:${status}`;
    if (lastNotifiedStatusRef.current === key) return;
    lastNotifiedStatusRef.current = key;

    if (status === 'ready') {
      playChime('ready');
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate([250, 120, 250]);
      }
      const title = `Order ${activeOrder.short_token || ''} is READY!`;
      const body = `Show ${activeOrder.order_code || activeOrder.short_token || 'your token'} at ${tenant.name} counter.`;
      pushToast(`🔔 ${title} ${body}`);

      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        new Notification(title, { body });
      }
    } else if (status === 'preparing') {
      playChime('alert');
      pushToast(`🔥 Your order ${activeOrder.short_token || ''} is now being prepared!`);
    }
  }, [activeOrder, tenant.name]);

  const categories = useMemo(() => {
    const names = menu
      .filter((m) => m.is_available !== false)
      .map((m) => m.category || 'Menu');
    return ['All', ...Array.from(new Set(names))];
  }, [menu]);

  const filteredMenu = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menu.filter((item) => {
      if (item.is_available === false) return false;
      const cat = item.category || 'Menu';
      const matchesCat = selectedCategory === 'All' || cat === selectedCategory;
      const matchesSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [menu, selectedCategory, searchQuery]);

  const bill = useMemo(() => {
    const items: PortalOrderItem[] = [];
    let count = 0;
    let subtotal = 0;
    let bevQty = 0;
    let snackQty = 0;

    for (const [id, qty] of Object.entries(cart)) {
      if (qty <= 0) continue;
      const found = menu.find((m) => m.id === id);
      if (!found) continue;
      const price = Number(found.price) || 0;
      items.push({ id: found.id, name: found.name, qty, price });
      count += qty;
      subtotal += price * qty;
      const isBev =
        found.pack_type === 'beverage' ||
        (found.category || '').toLowerCase().includes('bev') ||
        /chai|tea|coffee|milk/i.test(found.name);
      if (isBev) bevQty += qty;
      else snackQty += qty;
    }

    const packagingFee =
      diningMode === 'takeaway' && count > 0 ? bevQty * 5 + snackQty * 8 + 5 : 0;
    const gst = Number(((subtotal + packagingFee) * 0.05).toFixed(2));
    const totalAmount = Number((subtotal + packagingFee + gst).toFixed(2));

    return { items, count, subtotal, packagingFee, gst, totalAmount };
  }, [cart, menu, diningMode]);

  const updateCartQty = (id: string, delta: number) => {
    setCart((prev) => {
      const next = (prev[id] || 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      }
      return { ...prev, [id]: next };
    });
  };

  const quickAddCombo = (mode: 'chai-samosa' | 'filter-bun') => {
    const match = (re: RegExp) => menu.find((m) => re.test(m.name));
    if (mode === 'chai-samosa') {
      const chai = match(/chai|tea/i);
      const snack = match(/samosa|vada|poha|maggi/i);
      if (chai) updateCartQty(chai.id, 1);
      if (snack) updateCartQty(snack.id, 1);
      pushToast('Added Kadak Chai + Snack combo.');
      return;
    }
    const coffee = match(/coffee/i);
    const bun = match(/bun|maska|biscuit/i);
    if (coffee) updateCartQty(coffee.id, 1);
    if (bun) updateCartQty(bun.id, 1);
    pushToast('Added Coffee + Bun pair.');
  };

  const handleCheckoutSubmit = async () => {
    if (bill.count === 0 || submitting) return;
    setSubmitting(true);
    try {
      // Request notification permission right on the user's order tap
      await unlockAudioAndNotifications();

      const created = await onPlaceOrder({
        diningMode,
        customerName:
          customerName.trim() || (diningMode === 'takeaway' ? 'Parcel Guest' : 'Counter Guest'),
        kitchenNote: kitchenNote.trim(),
        items: bill.items,
        subtotal: bill.subtotal,
        packagingFee: bill.packagingFee,
        gst: bill.gst,
        totalAmount: bill.totalAmount,
      });

      if (created) {
        window.localStorage.setItem(storageKey, created.id);
        onSelectActiveOrder(created.id);
        setCart({});
        setKitchenNote('');
        setView('tracker');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const preparingOrders = orders.filter((o) =>
    ['accepted', 'preparing'].includes((o.status || '').toLowerCase())
  );
  const readyOrders = orders.filter((o) => (o.status || '').toLowerCase() === 'ready');
  const activeToast = toastMessage || localToast;

  const stageSteps = [
    { key: 'placed', label: 'Placed' },
    { key: 'accepted', label: 'Accepted' },
    { key: 'preparing', label: 'Preparing' },
    { key: 'ready', label: 'Ready' },
    { key: 'picked_up', label: 'Picked Up' },
  ];
  const currentStageIndex = Math.max(
    0,
    stageSteps.findIndex((s) => s.key === (activeOrder?.status || 'placed').toLowerCase())
  );

  return (
    <div className="min-h-screen bg-[#fdf8f2] text-slate-900 flex flex-col">
      {activeToast && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md bg-[#231711] text-white border-l-4 border-emerald-400 px-4 py-3 rounded-2xl shadow-xl text-xs font-bold">
          {activeToast}
        </div>
      )}

      {/* Mobile Header */}
      <header className="sticky top-0 z-30 bg-[#231711] text-white shadow-md border-b border-[#4e3326]/60">
        <div className="max-w-lg mx-auto px-3.5 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#d97706] text-[#17100c] flex items-center justify-center font-extrabold text-lg shrink-0">
              ☕
            </div>
            <div className="min-w-0">
              <h1 className="font-extrabold text-sm tracking-tight truncate">{tenant.name}</h1>
              <p className="text-[11px] text-amber-200/80 truncate">
                No App Required • Order & Track Live
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void unlockAudioAndNotifications()}
              className="px-2.5 py-1.5 rounded-xl bg-[#36231a] border border-[#4e3326] text-amber-200 text-[11px] font-semibold"
            >
              {alertsEnabled ? '🔔 On' : '🔔 Alerts'}
            </button>
            {activeOrder && (
              <button
                type="button"
                onClick={() => setView('tracker')}
                className="px-2.5 py-1.5 rounded-xl bg-[#d97706] text-[#17100c] text-[11px] font-extrabold font-mono"
              >
                {activeOrder.short_token || 'Track'}
              </button>
            )}
          </div>
        </div>

        {/* Live Kitchen Queue Strip */}
        <div className="bg-[#17100c] border-t border-[#36231a] px-3.5 py-2 text-[11px]">
          <div className="max-w-lg mx-auto flex items-center justify-between gap-3 overflow-x-auto">
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-extrabold text-[10px]">
                🔥 Preparing
              </span>
              <span className="font-mono font-bold text-amber-200">
                {preparingOrders.length
                  ? preparingOrders.map((o) => o.short_token || o.id.slice(0, 4)).join(', ')
                  : 'Clear'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-300 font-extrabold text-[10px]">
                ✅ Ready Now
              </span>
              <span className="font-mono font-bold text-emerald-300">
                {readyOrders.length
                  ? readyOrders.map((o) => o.short_token || o.id.slice(0, 4)).join(', ')
                  : '—'}
              </span>
            </div>
          </div>
        </div>
      </header>

      {view === 'menu' && (
        <main className="flex-1 max-w-lg w-full mx-auto px-3.5 pt-3.5 pb-28 space-y-3.5">
          {/* Step 1: Order Mode */}
          <div className="bg-white rounded-2xl p-3 border border-amber-200/80 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#92400e]">
                Step 1 • Select Order Mode
              </span>
              <span className="text-[10px] text-slate-500">
                {diningMode === 'dine-in' ? 'Zero packaging fee' : 'Parcel fees apply'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setDiningMode('dine-in')}
                className={`py-2 rounded-lg text-xs font-extrabold transition ${
                  diningMode === 'dine-in' ? 'bg-[#047857] text-white' : 'text-slate-600'
                }`}
              >
                🍽️ Dine-In
              </button>
              <button
                type="button"
                onClick={() => setDiningMode('takeaway')}
                className={`py-2 rounded-lg text-xs font-extrabold transition ${
                  diningMode === 'takeaway' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                }`}
              >
                🥡 Takeaway
              </button>
            </div>
          </div>

          {/* Running Combo & Ad Banners */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                ✨ Today&apos;s Combos &amp; Deals
              </span>
              <span className="text-[10px] text-slate-400">Swipe →</span>
            </div>
            <div className="flex gap-2.5 overflow-x-auto pb-1 snap-x">
              <button
                type="button"
                onClick={() => quickAddCombo('chai-samosa')}
                className="min-w-[235px] snap-start text-left rounded-2xl p-3.5 bg-gradient-to-br from-amber-600 via-orange-600 to-rose-600 text-white shadow-sm"
              >
                <span className="inline-block px-2 py-0.5 rounded-full bg-white/20 text-[10px] font-extrabold uppercase">
                  🔥 Bestseller Combo
                </span>
                <div className="font-extrabold text-sm mt-1">Kadak Chai + Samosa</div>
                <div className="text-[11px] text-amber-100 mt-0.5">Tap to quick-add</div>
              </button>

              <button
                type="button"
                onClick={() => quickAddCombo('filter-bun')}
                className="min-w-[235px] snap-start text-left rounded-2xl p-3.5 bg-gradient-to-br from-[#231711] via-[#36231a] to-amber-900 text-white shadow-sm"
              >
                <span className="inline-block px-2 py-0.5 rounded-full bg-amber-400/25 text-amber-300 text-[10px] font-extrabold uppercase">
                  🥐 Irani Special
                </span>
                <div className="font-extrabold text-sm mt-1">Filter Coffee + Bun Maska</div>
                <div className="text-[11px] text-amber-200/80 mt-0.5">Freshly brewed pair</div>
              </button>

              <button
                type="button"
                onClick={() => setDiningMode('takeaway')}
                className="min-w-[235px] snap-start text-left rounded-2xl p-3.5 bg-gradient-to-br from-indigo-700 via-blue-700 to-cyan-700 text-white shadow-sm"
              >
                <span className="inline-block px-2 py-0.5 rounded-full bg-white/20 text-[10px] font-extrabold uppercase">
                  🥡 Parcel Express
                </span>
                <div className="font-extrabold text-sm mt-1">Spill-Proof Flask &amp; Bag</div>
                <div className="text-[11px] text-blue-100 mt-0.5">Switch to Takeaway →</div>
              </button>
            </div>
          </div>

          {/* Search & Category Pills */}
          <div className="space-y-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Masala Chai, Filter Coffee, Samosa..."
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-amber-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#d97706]"
            />
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold whitespace-nowrap ${
                    selectedCategory === cat
                      ? 'bg-[#231711] text-white'
                      : 'bg-white border border-amber-200 text-slate-600'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Mobile Bento Grid Menu */}
          <div className="grid grid-cols-2 gap-2.5">
            {filteredMenu.map((item) => {
              const qty = cart[item.id] || 0;
              return (
                <div
                  key={item.id}
                  className="bg-white rounded-2xl p-3 border border-amber-200/70 flex flex-col justify-between gap-2 shadow-xs"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <div className="w-10 h-10 rounded-xl bg-[#fbeed9] flex items-center justify-center text-xl">
                        {item.emoji || '☕'}
                      </div>
                      {item.is_popular && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-[#92400e] text-[9px] font-extrabold uppercase">
                          Popular
                        </span>
                      )}
                    </div>
                    <h2 className="font-extrabold text-xs text-slate-900 leading-snug line-clamp-2">
                      {item.name}
                    </h2>
                    {item.description && (
                      <p className="text-[10px] text-slate-500 line-clamp-2 leading-tight">
                        {item.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="font-mono font-extrabold text-sm text-[#231711]">
                      ₹{Number(item.price).toFixed(0)}
                    </span>

                    {qty === 0 ? (
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.id, 1)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#fbeed9] text-[#17100c] border border-amber-400/50 font-extrabold text-[11px]"
                      >
                        + ADD
                      </button>
                    ) : (
                      <div className="flex items-center bg-[#231711] text-white rounded-lg overflow-hidden">
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.id, -1)}
                          className="px-2 py-1 text-[11px] font-extrabold"
                        >
                          −
                        </button>
                        <span className="px-1.5 text-[11px] font-mono font-extrabold">{qty}</span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(item.id, 1)}
                          className="px-2 py-1 text-[11px] font-extrabold"
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </main>
      )}

      {view === 'checkout' && (
        <section className="flex-1 max-w-lg w-full mx-auto px-3.5 py-4 pb-24 space-y-3.5">
          <button
            type="button"
            onClick={() => setView('menu')}
            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold"
          >
            ← Back to Menu
          </button>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
            <h2 className="text-xs font-extrabold uppercase text-slate-500">
              {diningMode === 'takeaway' ? 'Takeaway Bill' : 'Dine-In Bill'}
            </h2>
            {bill.items.map((item) => (
              <div key={item.id} className="flex justify-between text-xs">
                <span className="font-bold">
                  {item.qty}× {item.name}
                </span>
                <span className="font-mono font-extrabold">
                  ₹{(item.qty * item.price).toFixed(2)}
                </span>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Your Name / Table No. (optional)"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />
            <input
              type="text"
              value={kitchenNote}
              onChange={(e) => setKitchenNote(e.target.value)}
              placeholder="Kitchen note (e.g., less sugar, extra ginger)"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span>Items</span>
              <span className="font-mono">₹{bill.subtotal.toFixed(2)}</span>
            </div>
            {diningMode === 'takeaway' && (
              <div className="flex justify-between text-indigo-700 font-bold">
                <span>Packaging &amp; Carry Bag</span>
                <span className="font-mono">₹{bill.packagingFee.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>GST (5%)</span>
              <span className="font-mono">₹{bill.gst.toFixed(2)}</span>
            </div>
            <div className="pt-2 border-t border-dashed flex justify-between font-extrabold text-base">
              <span>Total</span>
              <span className="font-mono">₹{bill.totalAmount.toFixed(2)}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleCheckoutSubmit()}
            className="w-full py-3.5 rounded-2xl bg-[#2b84ea] text-white font-extrabold text-sm shadow-lg disabled:opacity-60"
          >
            {submitting
              ? 'Placing Order...'
              : `Pay & Place Order • ₹${bill.totalAmount.toFixed(2)}`}
          </button>
        </section>
      )}

      {view === 'tracker' && activeOrder && (
        <section className="flex-1 max-w-lg w-full mx-auto px-3.5 py-4 pb-20 space-y-3.5">
          <button
            type="button"
            onClick={() => setView('menu')}
            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold"
          >
            + Order More Items
          </button>

          <div className="rounded-3xl p-5 bg-white border-2 border-emerald-500 shadow-md space-y-3">
            <div className="flex items-center justify-between">
              <span className="px-3 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-extrabold uppercase">
                {activeOrder.status.replace('_', ' ')}
              </span>
              <span className="font-mono font-extrabold text-xl text-emerald-900">
                {activeOrder.short_token || ''}
              </span>
            </div>
            <h2 className="font-extrabold text-lg text-slate-900">
              {activeOrder.order_code || 'Order Confirmed'}
            </h2>
            <p className="text-xs text-slate-600">
              Keep this tab open on your phone—you&apos;ll get a chime, vibration, and alert the moment your order is <strong>Ready</strong>.
            </p>

            <div className="grid grid-cols-5 gap-1 pt-1">
              {stageSteps.map((step, idx) => (
                <div key={step.key} className="text-center">
                  <div
                    className={`h-2 rounded-full ${
                      idx <= currentStageIndex ? 'bg-emerald-600' : 'bg-slate-200'
                    }`}
                  />
                  <div className="text-[10px] font-bold text-slate-600 mt-1">{step.label}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {view === 'menu' && bill.count > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 p-3 bg-gradient-to-t from-[#fdf8f2] via-[#fdf8f2]/95 to-transparent">
          <div className="max-w-lg mx-auto">
            <button
              type="button"
              onClick={() => setView('checkout')}
              className="w-full py-3.5 px-5 rounded-2xl bg-[#231711] text-white shadow-xl flex items-center justify-between"
            >
              <span className="text-xs font-extrabold">
                {bill.count} {bill.count === 1 ? 'Item' : 'Items'} •{' '}
                {diningMode === 'takeaway' ? 'Takeaway' : 'Dine-In'}
              </span>
              <span className="font-mono font-extrabold text-sm">
                ₹{bill.totalAmount.toFixed(2)} →
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
