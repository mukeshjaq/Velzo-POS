'use client';

import React, { useMemo, useState } from 'react';

export interface PortalMenuItem {
  id: string;
  tenant_id?: string;
  title?: string;
  name?: string;
  description?: string | null;
  price_inr?: number;
  price?: number;
  category?: string | null;
  image_url?: string | null;
  emoji?: string | null;
  pack_fee_inr?: number | null;
  is_special?: boolean | null;
  is_popular?: boolean | null;
  is_available?: boolean | null;
}

export interface PortalQueueOrder {
  id: string;
  fifo_number?: number | null;
  short_token?: string | null;
  status: string;
  order_type?: string | null;
  total_inr?: number | null;
}

export interface CartLine {
  item: PortalMenuItem;
  qty: number;
}

interface CustomerPortalTemplateProps {
  shopName: string;
  tagline?: string;
  ownerHref?: string;
  orderType: 'DINE_IN' | 'TAKEAWAY';
  onOrderTypeChange: (mode: 'DINE_IN' | 'TAKEAWAY') => void;
  menuItems: PortalMenuItem[];
  queueOrders: PortalQueueOrder[];
  cart: CartLine[];
  onAdd: (item: PortalMenuItem) => void;
  onDecrement: (itemId: string) => void;
  onOpenCheckout: () => void;
  featuredCombo?: {
    eyebrow: string;
    title: string;
    subtitle: string;
    priceLabel: string;
    onAddCombo: () => void;
  };
  activeOrder?: {
    id: string;
    token: string;
    status: string;
  } | null;
}

const CATEGORIES = ['All', 'Chai', 'Coffee', 'Bites'] as const;

export interface PortalTenant {
  id: string;
  slug: string;
  name: string;
  brand_name?: string | null;
  gstin?: string | null;
  primary_color?: string | null;
  bill_bg_url?: string | null;
  special_banner?: string | null;
  offer_banner?: string | null;
  plan_code?: string | null;
  daily_scan_limit?: number | null;
}

export interface PortalOrder {
  id: string;
  tenant_id?: string;
  fifo_number?: number | null;
  short_token?: string | null;
  status: string;
  order_type?: string | null;
  total_inr?: number | null;
  created_at?: string;
  items?: Array<{
    id?: string;
    title?: string;
    name?: string;
    price_inr?: number;
    qty?: number;
  }> | null;
}

export interface PlaceOrderInput {
  tenantId: string;
  orderType: 'DINE_IN' | 'TAKEAWAY';
  items: Array<{
    id: string;
    title: string;
    price_inr: number;
    qty: number;
    pack_fee_inr?: number;
  }>;
  customerName?: string;
  customerPhone?: string;
  paymentMethod?: string;
}

function getItemTitle(item: PortalMenuItem): string {
  return item.title ?? item.name ?? 'Item';
}

function getItemPrice(item: PortalMenuItem): number {
  return Number(item.price_inr ?? item.price ?? 0);
}

function getItemFeatured(item: PortalMenuItem): boolean {
  return Boolean(item.is_special ?? item.is_popular);
}

export default function CustomerPortalTemplate({
  shopName,
  tagline = 'Small-batch decoctions & warm counter bakes.',
  ownerHref = '/owner',
  orderType,
  onOrderTypeChange,
  menuItems,
  queueOrders,
  cart,
  onAdd,
  onDecrement,
  onOpenCheckout,
  featuredCombo,
  activeOrder,
}: CustomerPortalTemplateProps) {
  const [category, setCategory] = useState<string>('All');
  const [query, setQuery] = useState('');

  const preparingTokens = useMemo(
    () =>
      queueOrders
        .filter((o) => ['ACCEPTED', 'STARTED_PREPARING', 'PREPARING'].includes(o.status))
        .slice(0, 3)
        .map((o) => o.short_token || `#${o.fifo_number ?? '01'}`),
    [queueOrders]
  );

  const readyTokens = useMemo(
    () =>
      queueOrders
        .filter((o) => ['READY_TO_TAKE', 'READY'].includes(o.status))
        .slice(0, 3)
        .map((o) => o.short_token || `#${o.fifo_number ?? '01'}`),
    [queueOrders]
  );

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (item.is_available === false) return false;
      const catMatch =
        category === 'All' ||
        String(item.category || '').toLowerCase().includes(category.toLowerCase());
      const titleText = getItemTitle(item).toLowerCase();
      const textMatch =
        !q ||
        titleText.includes(q) ||
        String(item.description || '').toLowerCase().includes(q);
      return catMatch && textMatch;
    });
  }, [menuItems, category, query]);

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of cart) map.set(row.item.id, row.qty);
    return map;
  }, [cart]);

  const totalCount = cart.reduce((acc, r) => acc + r.qty, 0);
  const subtotal = cart.reduce((acc, r) => acc + getItemPrice(r.item) * r.qty, 0);
  const packTotal =
    orderType === 'TAKEAWAY'
      ? cart.reduce((acc, r) => acc + Number(r.item.pack_fee_inr ?? 5) * r.qty, 0)
      : 0;
  const gstTotal = Math.round((subtotal + packTotal) * 0.05);
  const grandTotal = subtotal + packTotal + gstTotal;

  return (
    <div className="min-h-screen bg-[#FAF6F0] text-[#1E140E] pb-28 selection:bg-[#D97706]/20">
      {/* Sticky Editorial Header */}
      <header className="sticky top-0 z-30 border-b border-[#1E140E]/10 bg-[#1B120C]/95 text-[#FAF6F0] backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3.5">
          <div className="flex items-baseline gap-2.5">
            <span className="font-serif text-2xl tracking-tight text-white">{shopName}</span>
            <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#F59E0B]">
              Tea &amp; Bites
            </span>
          </div>
          <a
            href={ownerHref}
            className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-[#FAF6F0]/90 transition hover:border-[#F59E0B]/60 hover:text-[#FBBF24]"
          >
            Owner ↗
          </a>
        </div>
        <p className="mx-auto max-w-2xl px-4 pb-3 text-xs text-[#FAF6F0]/65">{tagline}</p>
      </header>

      <main className="mx-auto max-w-2xl space-y-5 px-4 pt-4">
        {/* Live Queue Ticket Strip */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#1E140E]/10 bg-white/80 px-4 py-3 shadow-[0_1px_0_rgba(30,20,14,0.04)]">
          <div className="flex items-center gap-6">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#1E140E]/50">
                Preparing
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#1E140E]">
                {preparingTokens.length ? preparingTokens.join(' · ') : '—'}
              </div>
            </div>
            <div className="h-7 w-px bg-[#1E140E]/10" />
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-700">
                Ready Now
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-emerald-700">
                {readyTokens.length ? readyTokens.join(' · ') : '—'}
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />
            Live Queue
          </span>
        </section>

        {/* Active Order Tracker Banner (when tracking an order) */}
        {activeOrder && (
          <section className="flex items-center justify-between rounded-2xl border border-[#D97706]/30 bg-[#FFF7ED] px-4 py-3">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#B45309]">
                Your Order {activeOrder.token}
              </div>
              <div className="text-sm font-semibold text-[#1E140E]">{activeOrder.status}</div>
            </div>
            <span className="rounded-full bg-[#D97706] px-3 py-1 text-[11px] font-bold text-white">
              Tracking
            </span>
          </section>
        )}

        {/* Bento Row: Mode Switcher + Breaktime Combo Ticket */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="rounded-3xl border border-[#1E140E]/10 bg-[#F3ECE1]/80 p-4 sm:col-span-5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#1E140E]/55">
              01 · Fulfillment
            </div>
            <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-2xl bg-[#1E140E]/8 p-1">
              <button
                type="button"
                onClick={() => onOrderTypeChange('DINE_IN')}
                className={`rounded-xl py-2 text-xs font-semibold transition ${
                  orderType === 'DINE_IN'
                    ? 'bg-white text-[#1E140E] shadow-sm'
                    : 'text-[#1E140E]/65 hover:text-[#1E140E]'
                }`}
              >
                Dine-In
              </button>
              <button
                type="button"
                onClick={() => onOrderTypeChange('TAKEAWAY')}
                className={`rounded-xl py-2 text-xs font-semibold transition ${
                  orderType === 'TAKEAWAY'
                    ? 'bg-[#1B120C] text-white shadow-sm'
                    : 'text-[#1E140E]/65 hover:text-[#1E140E]'
                }`}
              >
                Takeaway
              </button>
            </div>
            <p className="mt-2.5 text-[11px] text-[#1E140E]/60">
              {orderType === 'DINE_IN'
                ? 'Zero parcel fee · Served at counter.'
                : 'Eco-kraft cup & bag fee calculated at checkout.'}
            </p>
          </div>

          {featuredCombo && (
            <div className="relative flex flex-col justify-between overflow-hidden rounded-3xl bg-[#1B120C] p-4 text-[#FAF6F0] sm:col-span-7">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#F59E0B]">
                  {featuredCombo.eyebrow}
                </div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <h2 className="font-serif text-2xl leading-tight text-white">
                    {featuredCombo.title}
                  </h2>
                  <span className="font-mono text-sm font-semibold text-[#FBBF24]">
                    {featuredCombo.priceLabel}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[#FAF6F0]/65">{featuredCombo.subtitle}</p>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-dashed border-white/15 pt-3">
                <span className="text-[11px] text-[#FAF6F0]/60">1-tap pairing</span>
                <button
                  type="button"
                  onClick={featuredCombo.onAddCombo}
                  className="rounded-full bg-[#E59A24] px-4 py-1.5 text-xs font-bold text-[#1B120C] transition hover:bg-[#F59E0B] active:scale-[0.98]"
                >
                  Add Combo ↗
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Menu Section Header + Search + Category Pills */}
        <section className="space-y-3 pt-1">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#1E140E]/50">
                02 · From Our Counter
              </div>
              <h1 className="font-serif text-3xl tracking-tight text-[#1E140E]">
                Something good, brewing.
              </h1>
            </div>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chai, puff, maska…"
              className="w-full rounded-full border border-[#1E140E]/15 bg-white px-4 py-2 text-xs text-[#1E140E] placeholder:text-[#1E140E]/40 focus:border-[#D97706] focus:outline-none sm:w-56"
            />
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1">
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-[#1B120C] text-white'
                      : 'border border-[#1E140E]/12 bg-white text-[#1E140E]/75 hover:border-[#1E140E]/30'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          {/* 2-Column Editorial Bento Grid */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            {filteredItems.map((item) => {
              const qty = cartQtyMap.get(item.id) ?? 0;
              const label = getItemTitle(item);
              const unitPrice = getItemPrice(item);
              const isFeatured = getItemFeatured(item);

              return (
                <article
                  key={item.id}
                  className="group flex flex-col overflow-hidden rounded-3xl border border-[#1E140E]/10 bg-white transition hover:border-[#1E140E]/25"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F2EAE0]">
                    {item.image_url ? (
                      <img
                        src={item.image_url}
                        alt={label}
                        loading="lazy"
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#F4ECE1] to-[#E7D8C5] text-3xl">
                        {item.emoji || '🍵'}
                      </div>
                    )}
                    {isFeatured && (
                      <span className="absolute left-2.5 top-2.5 rounded-full bg-[#1B120C]/90 px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-[#FBBF24] backdrop-blur-sm">
                        House Favourite
                      </span>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-3.5">
                    <div>
                      <h3 className="text-sm font-bold leading-snug text-[#1E140E]">
                        {label}
                      </h3>
                      {item.description && (
                        <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[#1E140E]/60">
                          {item.description}
                        </p>
                      )}
                    </div>

                    <div className="mt-3.5 flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-bold tabular-nums text-[#1E140E]">
                        ₹{unitPrice}
                      </span>

                      {qty === 0 ? (
                        <button
                          type="button"
                          onClick={() => onAdd(item)}
                          className="rounded-full border border-[#D97706]/50 bg-[#FFF7ED] px-3 py-1 text-[11px] font-bold text-[#B45309] transition hover:bg-[#D97706] hover:text-white active:scale-95"
                        >
                          + Add
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-2 rounded-full bg-[#1B120C] px-2 py-0.5 text-white">
                          <button
                            type="button"
                            onClick={() => onDecrement(item.id)}
                            className="px-1 text-xs font-bold"
                            aria-label={`Remove one ${label}`}
                          >
                            −
                          </button>
                          <span className="font-mono text-xs font-bold tabular-nums">{qty}</span>
                          <button
                            type="button"
                            onClick={() => onAdd(item)}
                            className="px-1 text-xs font-bold text-[#FBBF24]"
                            aria-label={`Add one ${label}`}
                          >
                            +
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </main>

      {/* Floating Glass Checkout Dock */}
      {totalCount > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-40 mx-auto max-w-2xl px-4">
          <button
            type="button"
            onClick={onOpenCheckout}
            className="flex w-full items-center justify-between rounded-2xl border border-white/15 bg-[#1B120C]/95 px-5 py-3.5 text-white shadow-2xl backdrop-blur-md transition active:scale-[0.99]"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-[#E59A24] px-2 font-mono text-xs font-extrabold text-[#1B120C]">
                {totalCount}
              </span>
              <div className="text-left">
                <div className="text-xs font-bold">View Order &amp; Pay</div>
                <div className="text-[10px] text-white/65">
                  {orderType === 'DINE_IN' ? 'Dine-In' : `Takeaway · incl. ₹${packTotal} pack`} + 5% GST
                </div>
              </div>
            </div>
            <span className="font-mono text-sm font-extrabold tabular-nums text-[#FBBF24]">
              ₹{grandTotal} →
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
