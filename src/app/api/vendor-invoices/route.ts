import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerSupabase } from '@/lib/supabase/server';

const Schema = z.object({
  tenantId: z.string().uuid(),
  vendorName: z.string().min(2),
  vendorGstin: z.string().optional(),
  vendorPhone: z.string().min(8),
  vendorEmail: z.string().email(),
  amountInr: z.number().positive(),
});

export async function POST(req: Request) {
  const parsed = Schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Invalid vendor invoice data' }, { status: 400 });

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from('vendor_invoices')
    .insert({
      tenant_id: parsed.data.tenantId,
      vendor_name: parsed.data.vendorName,
      vendor_gstin: parsed.data.vendorGstin ?? null,
      vendor_phone: parsed.data.vendorPhone,
      vendor_email: parsed.data.vendorEmail,
      amount_inr: parsed.data.amountInr,
      channel_status: 'SENT_WA_AND_EMAIL_QUEUED',
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ invoice: data }, { status: 201 });
}
