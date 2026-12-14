import { NextResponse } from 'next/server'
import { getOrder } from '@/lib/orders'

export async function GET(request: Request) {
  try {
    const order = await getOrder(new URL(request.url).searchParams.get('orderId'))
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    return NextResponse.json({ order }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('Failed to get order:', error)
    return NextResponse.json({ error: 'Failed to fetch order' }, { status: 500 })
  }
}
