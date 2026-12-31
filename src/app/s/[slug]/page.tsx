'use client';

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { createBrowserClient } from '@supabase/ssr';
import CustomerPortalTemplate, {
  type PlaceOrderInput,
  type PortalMenuItem,
  type PortalOrder,
  type PortalTenant,
} from '@/components/CustomerPortalTemplate';

export default function ShopCustomerPage() {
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
  const [tenant, setTenant] = useState<PortalTenant | null>(null);
  const [menu, setMenu] = useState<PortalMenuItem[]>([]);
  const [orders, setOrders] = useState<PortalOrder[]>([]);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const { data: shop } = await supabase
          .from('tenants')
          .select('id, slug, name, plan_code')
          .eq('slug', slug)
          .single();

        if (!shop || cancelled) return;
        setTenant(shop as PortalTenant);

        const [{ data: items }, { data: recentOrders }] = await Promise.all([
          supabase.from('menu_items').select('*').eq('tenant_id', shop.id).order('title'),
          supabase
            .from('orders')
            .select('*')
            .eq('tenant_id', shop.id)
            .order('created_at', { ascending: false })
            .limit(25),
        ]);

        if (cancelled) return;

        const mappedMenu: PortalMenuItem[] = (items || []).map((row: Record<string, unknown>) => ({
          id: String(row.id),
          tenant_id: String(row.tenant_id),
          name: String(row.title || 'Item'),
          price: Number(row.price_inr || 0),
          category: String(row.category || 'Menu'),
          description: '',
          emoji: '☕',
          is_available: true,
          is_popular: Boolean(row.is_special),
        }));

        setMenu(mappedMenu);
        setOrders((recentOrders || []) as PortalOrder[]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [slug, supabase]);

  useEffect(() => {
    if (!tenant?.id) return;
    const channel = supabase
      .channel(`portal-orders-${tenant.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: `tenant_id=eq.${tenant.id}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const next = payload.new as PortalOrder;
            setOrders((prev) => [next, ...prev]);
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as PortalOrder;
            setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
            if (activeOrderId === updated.id) {
              setToast(`Order update: ${updated.status.replace('_', ' ')}`);
            }
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [tenant?.id, activeOrderId, supabase]);

  const handlePlaceOrder = async (input: PlaceOrderInput): Promise<PortalOrder | null> => {
    if (!tenant) return null;
    const seq = String(orders.length + 1).padStart(2, '0');
    const now = new Date();
    const period = now.getHours() < 12 ? 'AM' : 'PM';
    const hh = String(now.getHours() % 12 || 12).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const orderCode =
      input.diningMode === 'takeaway'
        ? `TKW-${period} ${hh}${mm}@${seq}`
        : `${period} ${hh}${mm}#${seq}`;

    const { data, error } = await supabase
      .from('orders')
      .insert({
        tenant_id: tenant.id,
        status: 'ACCEPTED',
        customer_name: input.customerName,
        customer_phone: '',
        kitchen_note: input.kitchenNote,
        order_type: input.diningMode,
        order_code: orderCode,
        short_token: `#${seq}`,
        items: input.items,
        subtotal: input.subtotal,
        packaging_fee: input.packagingFee,
        gst: input.gst,
        total_amount: input.totalAmount,
        total_inr: input.totalAmount,
      })
      .select()
      .single();

    if (error || !data) {
      setToast(error?.message || 'Could not save order. Verify orders table columns and grants.');
      return null;
    }
    return data as PortalOrder;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fdf8f2] flex items-center justify-center text-[#231711] font-semibold">
        Loading shop portal...
      </div>
    );
  }

  if (!tenant) {
    return (
      <div className="min-h-screen bg-[#fdf8f2] flex items-center justify-center p-6 text-center">
        <div className="bg-white rounded-2xl border border-amber-200 p-6 max-w-sm w-full">
          <h1 className="font-extrabold text-lg text-[#231711]">Shop not found</h1>
          <p className="text-xs text-slate-500 mt-1">Check the QR slug: {slug}</p>
        </div>
      </div>
    );
  }

  return (
    <CustomerPortalTemplate
      tenant={tenant}
      menu={menu}
      orders={orders}
      activeOrderId={activeOrderId}
      onSelectActiveOrder={setActiveOrderId}
      onPlaceOrder={handlePlaceOrder}
      toastMessage={toast}
    />
  );
}
