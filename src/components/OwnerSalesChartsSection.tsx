'use client';

import React, { useMemo, useState } from 'react';

export interface SalesOrderRecord {
  id: string;
  order_type?: string | null;
  total_inr?: number | string | null;
  total_amount?: number | string | null;
  created_at: string;
  items?: Array<{
    title?: string;
    name?: string;
    qty?: number;
    quantity?: number;
  }> | null;
}

type SalesPeriod = 'daily' | 'weekly' | 'monthly';

interface OwnerSalesChartsSectionProps {
  orders: SalesOrderRecord[];
}

export default function OwnerSalesChartsSection({ orders }: OwnerSalesChartsSectionProps) {
  const [period, setPeriod] = useState<SalesPeriod>('daily');

  const analytics = useMemo(() => {
    const days = period === 'daily' ? 1 : period === 'weekly' ? 7 : 30;
    const cutoff = Date.now() - days * 86_400_000;

    const scoped = orders.filter((order) => {
      const ts = new Date(order.created_at).getTime();
      return Number.isFinite(ts) ? ts >= cutoff : true;
    });

    const counts: Record<string, number> = {};
    let dineRev = 0;
    let takeRev = 0;

    for (const order of scoped) {
      const amount = Number(order.total_inr ?? order.total_amount ?? 0) || 0;
      const isTakeaway = String(order.order_type || '').toUpperCase().includes('TAKE');

      if (isTakeaway) {
        takeRev += amount;
      } else {
        dineRev += amount;
      }

      const items = Array.isArray(order.items) ? order.items : [];
      for (const item of items) {
        const label = String(item.title || item.name || 'Menu Item');
        const qty = Number(item.qty ?? item.quantity ?? 1) || 1;
        counts[label] = (counts[label] || 0) + qty;
      }
    }

    const topItems = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);

    const maxQty = topItems[0]?.[1] || 1;
    const grandTotal = dineRev + takeRev;
    const dinePct = grandTotal > 0 ? Math.round((dineRev / grandTotal) * 100) : 0;
    const takePct = grandTotal > 0 ? 100 - dinePct : 0;

    return { topItems, maxQty, dineRev, takeRev, dinePct, takePct };
  }, [orders, period]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 border border-slate-800 rounded-2xl p-4">
        <div>
          <h2 className="font-extrabold text-base text-slate-100">Beverage &amp; Revenue Breakdown</h2>
          <p className="text-xs text-slate-400">Live from Supabase orders for this outlet</p>
        </div>
        <div className="flex gap-2">
          {(['daily', 'weekly', 'monthly'] as SalesPeriod[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setPeriod(key)}
              className={`px-3 py-1 rounded-lg text-xs font-bold capitalize transition ${
                period === key
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
          <h3 className="font-bold text-sm text-amber-400">
            Top Selling Beverages &amp; Snacks (Units Sold)
          </h3>
          {analytics.topItems.length === 0 ? (
            <p className="text-xs text-slate-400">No orders recorded in this period yet.</p>
          ) : (
            <div className="space-y-3">
              {analytics.topItems.map(([name, qty]) => (
                <div key={name}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-100 font-medium">{name}</span>
                    <span className="font-bold text-amber-300">{qty} sold</span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-500 rounded-full"
                      style={{ width: `${Math.max(6, Math.round((qty / analytics.maxQty) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
          <h3 className="font-bold text-sm text-emerald-400">
            Dine-In vs Takeaway Revenue Split
          </h3>
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex justify-between items-center">
              <span className="text-xs font-bold text-emerald-400">
                Dine-In Sales ({analytics.dinePct}%)
              </span>
              <span className="text-base font-black text-white">
                ₹{analytics.dineRev.toLocaleString('en-IN')}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex justify-between items-center">
              <span className="text-xs font-bold text-indigo-400">
                Takeaway Parcel Sales ({analytics.takePct}%)
              </span>
              <span className="text-base font-black text-white">
                ₹{analytics.takeRev.toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
