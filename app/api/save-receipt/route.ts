import { NextResponse } from 'next/server'
import { put } from '@vercel/blob'
import { MERCH } from '@/lib/album'
import { getOrder } from '@/lib/orders'

const PHYSICAL_ITEMS = ['bundle-deluxe', 'merch-tee', 'ticket-live']

/** Records who to contact about a paid order's tee or ticket. */
export async function POST(request: Request) {
  try {
    const { email, orderId } = (await request.json()) as { email?: string; orderId?: string }
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return NextResponse.json({ error: 'Enter a valid email' }, { status: 400 })
    }

    // What was bought comes from the paid order, never from the request.
    const order = await getOrder(orderId)
    if (order?.status !== 'paid') {
      return NextResponse.json({ error: 'Order is not paid' }, { status: 403 })
    }

    if (order.items.some((id) => PHYSICAL_ITEMS.includes(id))) {
      const receipt = {
        orderId: order.orderId,
        email,
        timestamp: new Date().toISOString(),
        quantities: order.quantities,
        merch: MERCH.filter((m) => order.items.includes(m.id)),
      }
      // The random suffix keeps the address unguessable: it holds a buyer's email.
      await put(`receipts/${order.orderId}.json`, JSON.stringify(receipt, null, 2), {
        access: 'public',
        contentType: 'application/json',
        addRandomSuffix: true,
      })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Failed to save receipt:', error)
    return NextResponse.json({ error: 'Failed to save receipt' }, { status: 500 })
  }
}
