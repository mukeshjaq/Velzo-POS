'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export default function AdminPortal() {
  const supabase = createClient();
  const [tenant, setTenant] = useState<any>(null);

  async function load() {
    const { data } = await supabase.from('tenants').select('*').eq('slug', '0mini-chai').single();
    setTenant(data);
  }

  useEffect(() => { load(); }, []);

  async function setPlan(plan_code: 'basic' | 'mid' | 'top_end', daily_scan_limit: number | null) {
    await supabase.from('tenants').update({ plan_code, daily_scan_limit }).eq('id', tenant.id);
    load();
  }

  if (!tenant) return <div className="p-6">Loading Admin Portal...</div>;

  return (
    <main className="mx-auto max-w-2xl p-6 space-y-4">
      <h1 className="text-2xl font-bold">Admin Portal — Subscription &amp; Entitlements</h1>
      <div className="rounded-xl border p-4 space-y-2">
        <div className="font-semibold">{tenant.name} ({tenant.slug})</div>
        <div className="text-sm">Active Plan: <strong>{tenant.plan_code}</strong> | Daily Limit: <strong>{tenant.daily_scan_limit ?? 'Unlimited'}</strong></div>
        <div className="flex flex-wrap gap-2 pt-2">
          <button onClick={() => setPlan('basic', 200)} className="rounded border px-3 py-2 text-sm">Basic (200/day, Velzo Bill)</button>
          <button onClick={() => setPlan('mid', 300)} className="rounded border px-3 py-2 text-sm">Mid (300/day, Co-Branded)</button>
          <button onClick={() => setPlan('top_end', null)} className="rounded bg-black px-3 py-2 text-sm text-white">Top-End (Unlimited + White-Label)</button>
        </div>
      </div>
    </main>
  );
}
