'use client';

import React, { useMemo, useState } from 'react';

export interface LedgerOrderRecord {
  id: string;
  order_code?: string | null;
  short_token?: string | null;
  order_type?: string | null;
  created_at: string;
  subtotal?: number | string | null;
  packaging_fee?: number | string | null;
  gst?: number | string | null;
  total_inr?: number | string | null;
  total_amount?: number | string | null;
  payment_method?: string | null;
  razorpay_payment_id?: string | null;
  items?: Array<{
    title?: string;
    name?: string;
    qty?: number;
    quantity?: number;
  }> | null;
}

interface OwnerBillLedgerSectionProps {
  orders: LedgerOrderRecord[];
  shopName: string;
}

function escapeCsv(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export default function OwnerBillLedgerSection({ orders, shopName }: OwnerBillLedgerSectionProps) {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const filteredOrders = useMemo(() => {
    const cutoff90Days = Date.now() - 90 * 86_400_000;

    return orders
      .filter((order) => {
        const ts = new Date(order.created_at).getTime();
        if (Number.isFinite(ts) && ts < cutoff90Days) return false;

        const dateISO = Number.isFinite(ts)
          ? new Date(ts).toISOString().slice(0, 10)
          : '';

        if (fromDate && dateISO && dateISO < fromDate) return false;
        if (toDate && dateISO && dateISO > toDate) return false;
        return true;
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [orders, fromDate, toDate]);

  const handleExportCsv = () => {
    const headers = [
      'Order ID',
      'Type',
      'Date',
      'Time',
      'Items',
      'Pack Fee',
      'GST',
      'Total',
      'Payment Method',
      'Razorpay ID',
    ];

    const rows = filteredOrders.map((order) => {
      const dt = new Date(order.created_at);
      const valid = Number.isFinite(dt.getTime());
      const dateISO = valid ? dt.toISOString().slice(0, 10) : '';
      const timeStr = valid
        ? dt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })
        : '';

      const itemsText = Array.isArray(order.items)
        ? order.items
            .map((i) => `${i.title || i.name || 'Item'} (${i.qty ?? i.quantity ?? 1})`)
            .join(', ')
        : '';

      const packFee = Number(order.packaging_fee ?? 0) || 0;
      const gst = Number(order.gst ?? 0) || 0;
      const total = Number(order.total_inr ?? order.total_amount ?? 0) || 0;
      const orderType = String(order.order_type || '').toUpperCase().includes('TAKE')
        ? 'TAKEAWAY'
        : 'DINE-IN';

      return [
        escapeCsv(order.order_code || order.short_token || order.id),
        escapeCsv(orderType),
        escapeCsv(dateISO),
        escapeCsv(timeStr),
        escapeCsv(itemsText),
        escapeCsv(packFee),
        escapeCsv(gst),
        escapeCsv(total),
        escapeCsv(order.payment_method || 'UPI'),
        escapeCsv(order.razorpay_payment_id || ''),
      ].join(',');
    });

    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeShop = shopName.replace(/[^a-z0-9]/gi, '_') || 'Velzo_Shop';
    link.href = url;
    link.download = `Velzo_${safeShop}_90Day_Statement.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-extrabold text-base text-slate-100">90-Day Duplicate Bill Ledger</h2>
          <p className="text-xs text-slate-400">
            Filter by date range and export CSV or Print GST Statement
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label="From date"
            className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-100"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="To date"
            className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-100"
          />
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition"
          >
            Download CSV Statement
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold transition"
          >
            Print GST Report
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-950 text-slate-400 uppercase">
            <tr>
              <th className="p-3">Order ID</th>
              <th className="p-3">Type</th>
              <th className="p-3">Date &amp; Time</th>
              <th className="p-3">Items</th>
              <th className="p-3">Pack Fee</th>
              <th className="p-3">Total (incl. GST)</th>
              <th className="p-3">Payment</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {filteredOrders.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-6 text-center text-slate-400">
                  No bills found for the selected date range.
                </td>
              </tr>
            ) : (
              filteredOrders.slice(0, 120).map((order) => {
                const dt = new Date(order.created_at);
                const valid = Number.isFinite(dt.getTime());
                const dateLabel = valid ? dt.toISOString().slice(0, 10) : '';
                const timeLabel = valid
                  ? dt.toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: true,
                    })
                  : '';

                const isTakeaway = String(order.order_type || '')
                  .toUpperCase()
                  .includes('TAKE');
                const packFee = Number(order.packaging_fee ?? 0) || 0;
                const total = Number(order.total_inr ?? order.total_amount ?? 0) || 0;
                const itemsSummary = Array.isArray(order.items)
                  ? order.items
                      .map(
                        (i) =>
                          `${i.title || i.name || 'Item'} (${i.qty ?? i.quantity ?? 1})`
                      )
                      .join(', ')
                  : '—';

                return (
                  <tr key={order.id} className="hover:bg-slate-800/40">
                    <td className="p-3 font-mono font-bold text-amber-300 whitespace-nowrap">
                      {order.order_code || order.short_token || order.id.slice(0, 8)}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          isTakeaway
                            ? 'bg-indigo-500/20 text-indigo-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {isTakeaway ? 'TAKEAWAY' : 'DINE-IN'}
                      </span>
                    </td>
                    <td className="p-3 text-slate-400 whitespace-nowrap">
                      {dateLabel} • {timeLabel}
                    </td>
                    <td className="p-3 text-slate-200">{itemsSummary}</td>
                    <td className="p-3 text-slate-400 font-mono whitespace-nowrap">
                      ₹{packFee}
                    </td>
                    <td className="p-3 font-extrabold text-white font-mono whitespace-nowrap">
                      ₹{total.toLocaleString('en-IN')}
                    </td>
                    <td className="p-3 text-slate-400 whitespace-nowrap">
                      {order.payment_method || 'UPI'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
