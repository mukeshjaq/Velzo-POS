import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerSupabase } from '@/lib/supabase/server';

const Schema = z.object({
  orderId: z.string().uuid(),
  nextStatus: z.enum(['STARTED_PREPARING', 'READY_TO_TAKE', 'COMPLETED']),
  checkPrepStarted: z.boolean().optional(),
  checkReadyVerified: z.boolean().optional(),
  checkHandedOver: z.boolean().optional(),
});

const ORDER_CHAIN = ['ACCEPTED', 'STARTED_PREPARING', 'READY_TO_TAKE', 'COMPLETED'] as const;

export async function POST(req: Request) {
  const body = Schema.safeParse(await req.json());
  if (!body.success) return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });

  const supabase = await createServerSupabase();
  const { data: order, error } = await supabase
    .from('orders')
    .select('*')
    .eq('id', body.data.orderId)
    .single();

  if (error || !order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  const currIdx = ORDER_CHAIN.indexOf(order.status);
  const nextIdx = ORDER_CHAIN.indexOf(body.data.nextStatus);
  if (nextIdx !== currIdx + 1) {
    return NextResponse.json(
      { error: `Cannot jump from ${order.status} to ${body.data.nextStatus}` },
      { status: 409 }
    );
  }

  const { data: earlier } = await supabase
    .from('orders')
    .select('id')
    .eq('tenant_id', order.tenant_id)
    .neq('status', 'COMPLETED')
    .lt('created_at', order.created_at)
    .limit(1);

  if (earlier && earlier.length > 0) {
    return NextResponse.json(
      { error: 'Complete the earlier order in the queue first.' },
      { status: 423 }
    );
  }

  if (body.data.nextStatus === 'COMPLETED' && !body.data.checkHandedOver) {
    return NextResponse.json({ error: 'Verify handover checklist before completing.' }, { status: 400 });
  }

  const { data: updated, error: updErr } = await supabase
    .from('orders')
    .update({
      status: body.data.nextStatus,
      check_prep_started: body.data.checkPrepStarted ?? order.check_prep_started,
      check_ready_verified: body.data.checkReadyVerified ?? order.check_ready_verified,
      check_handed_over: body.data.checkHandedOver ?? order.check_handed_over,
    })
    .eq('id', order.id)
    .select()
    .single();

  if (updErr) return NextResponse.json({ error: updErr.message }, { status: 500 });
  return NextResponse.json({ order: updated });
}
