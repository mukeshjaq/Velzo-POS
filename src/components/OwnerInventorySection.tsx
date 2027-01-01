'use client';

import React, { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface InventoryItem {
  id: string;
  tenant_id: string;
  name: string;
  stock: number;
  unit: string;
  min_alert: number;
}

interface OwnerInventorySectionProps {
  supabase: SupabaseClient;
  tenantId: string;
  onLowStockCountChange?: (count: number) => void;
}

export default function OwnerInventorySection({
  supabase,
  tenantId,
  onLowStockCountChange,
}: OwnerInventorySectionProps) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadInventory = async () => {
    const { data } = await supabase
      .from('inventory_items')
      .select('id, tenant_id, name, stock, unit, min_alert')
      .eq('tenant_id', tenantId)
      .order('name');

    const rows = (data || []) as InventoryItem[];
    setItems(rows);
    setLoading(false);

    if (onLowStockCountChange) {
      const lowCount = rows.filter((i) => Number(i.stock) <= Number(i.min_alert)).length;
      onLowStockCountChange(lowCount);
    }
  };

  useEffect(() => {
    if (!tenantId) return;
    void loadInventory();

    const channel = supabase
      .channel(`owner-inventory-${tenantId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'inventory_items',
          filter: `tenant_id=eq.${tenantId}`,
        },
        () => {
          void loadInventory();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [tenantId]);

  const handleRestock = async (item: InventoryItem) => {
    setUpdatingId(item.id);
    const nextStock = Number((Number(item.stock) + Number(item.min_alert || 1)).toFixed(1));

    const { error } = await supabase
      .from('inventory_items')
      .update({ stock: nextStock, updated_at: new Date().toISOString() })
      .eq('id', item.id)
      .eq('tenant_id', tenantId);

    if (!error) {
      setItems((prev) => {
        const updated = prev.map((row) =>
          row.id === item.id ? { ...row, stock: nextStock } : row
        );
        if (onLowStockCountChange) {
          onLowStockCountChange(
            updated.filter((i) => Number(i.stock) <= Number(i.min_alert)).length
          );
        }
        return updated;
      });
    }
    setUpdatingId(null);
  };

  if (loading) {
    return (
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-xs text-slate-400">
        Loading raw material stock...
      </section>
    );
  }

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-extrabold text-base text-slate-100">
          Raw Material Stock &amp; Auto-Reorder Reminders
        </h2>
        <span className="text-xs text-slate-400">
          {items.filter((i) => Number(i.stock) <= Number(i.min_alert)).length} low stock
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {items.map((item) => {
          const isLow = Number(item.stock) <= Number(item.min_alert);
          return (
            <div
              key={item.id}
              className={`p-3.5 rounded-xl border flex items-center justify-between ${
                isLow
                  ? 'bg-rose-950/30 border-rose-500/40'
                  : 'bg-slate-950 border-slate-800'
              }`}
            >
              <div>
                <div className="font-bold text-sm text-slate-100 flex items-center gap-2">
                  <span>{item.name}</span>
                  {isLow && (
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-rose-500 text-white">
                      REORDER NOW
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Available:{' '}
                  <b className="text-white">
                    {item.stock} {item.unit}
                  </b>{' '}
                  (Min alert: {item.min_alert} {item.unit})
                </p>
              </div>

              <button
                type="button"
                disabled={updatingId === item.id}
                onClick={() => void handleRestock(item)}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-amber-300 disabled:opacity-50"
              >
                {updatingId === item.id ? 'Updating...' : '+ Restock'}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
