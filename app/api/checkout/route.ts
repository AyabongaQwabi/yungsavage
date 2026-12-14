import { NextResponse } from 'next/server'
import { priceCart, saveOrder, YOCO_APP } from '@/lib/orders'

/**
 * Creates a Yoco hosted checkout.
 * Docs: https://developer.yoco.com/online/api-reference/checkout
 * Requires YOCO_SECRET_KEY and, so that payments can be confirmed, YOCO_WEBHOOK_SECRET.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { items?: unknown } | null
  const cart = priceCart(body?.items)

  if (!cart) {
    return NextResponse.json({ error: 'Cart is empty or has an unknown item' }, { status: 400 })
  }

  const { lines: items, total: totalRand } = cart
  const amountInCents = Math.round(totalRand * 100)

  const secretKey = process.env.YOCO_SECRET_KEY

  // Without a configured key we cannot create a real Yoco checkout.
  if (!secretKey || !process.env.YOCO_WEBHOOK_SECRET) {
    return NextResponse.json(
      {
        error: 'not_configured',
        message:
          'Yoco is not connected yet. Add your YOCO_SECRET_KEY to enable live checkout.',
      },
      { status: 503 },
    )
  }

  const origin =
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') ?? request.headers.get('origin') ?? 'http://localhost:3000'

  try {
    const orderId = crypto.randomUUID()

    await saveOrder({
      orderId,
      status: 'pending_payment',
      timestamp: new Date().toISOString(),
      items: items.map((i) => i.id),
      quantities: Object.fromEntries(items.map((i) => [i.id, i.qty])),
      totalAmount: totalRand,
    })

    const res = await fetch('https://payments.yoco.com/api/checkouts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secretKey}`,
      },
      body: JSON.stringify({
        amount: amountInCents,
        currency: 'ZAR',
        successUrl: `${origin}/success?orderId=${orderId}`,
        cancelUrl: `${origin}/?checkout=cancelled`,
        failureUrl: `${origin}/?checkout=failed`,
        metadata: {
          orderId,
          source: YOCO_APP,
          items: items
            .map((i) => `${i.name} x${i.qty}`)
            .join(', ')
            .slice(0, 255),
        },
      }),
    })

    if (!res.ok) {
      console.error('Yoco checkout failed', res.status, await res.text())
      return NextResponse.json(
        { error: 'yoco_error', message: 'Could not start checkout. Please try again.' },
        { status: 502 },
      )
    }

    const data = (await res.json()) as { redirectUrl?: string }
    return NextResponse.json({ redirectUrl: data.redirectUrl })
  } catch (err) {
    console.error('Checkout failed', err)
    return NextResponse.json(
      { error: 'request_failed', message: 'Could not start checkout. Please try again.' },
      { status: 500 },
    )
  }
}
