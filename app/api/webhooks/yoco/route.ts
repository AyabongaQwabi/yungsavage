import { NextResponse } from 'next/server'
import { getOrder, markPaid, verifyYocoWebhook, YOCO_APP } from '@/lib/orders'
import { notifyOwner } from '@/lib/whatsapp'

type YocoEvent = {
  type?: string
  payload?: { amount?: number; currency?: string; metadata?: { source?: string; orderId?: string } }
}

export async function POST(request: Request) {
  const raw = await request.text()
  if (!verifyYocoWebhook(raw, request.headers)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  const event = JSON.parse(raw) as YocoEvent
  const { amount, currency, metadata } = event.payload ?? {}
  if (event.type !== 'payment.succeeded' || metadata?.source !== YOCO_APP) {
    return NextResponse.json({ ok: true, ignored: true })
  }

  const order = await getOrder(metadata.orderId)
  if (order && order.status !== 'paid') {
    if (amount !== Math.round(order.totalAmount * 100) || currency !== 'ZAR') {
      console.error('Yoco amount does not match the order', order.orderId)
    } else {
      await markPaid(order.orderId)
      await notifyOwner(`Yung Savage store: paid R${order.totalAmount}\n${order.items.join(', ')}`, `savage:${order.orderId}`)
    }
  }
  return NextResponse.json({ ok: true })
}
