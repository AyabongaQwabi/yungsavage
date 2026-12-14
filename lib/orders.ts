import { createHmac, timingSafeEqual } from 'crypto'
import { list, put } from '@vercel/blob'
import { ALBUM, MERCH, TRACKS } from './album'

/** Marks our events on a Yoco account that other sites also use. */
export const YOCO_APP = 'delusion-invasion'

export type Order = {
  orderId: string
  status: 'pending_payment' | 'paid'
  timestamp: string
  items: string[]
  quantities: Record<string, number>
  totalAmount: number
}

/** Prices and names come from the catalogue. The browser only says which item and how many. */
export function priceCart(cart: unknown) {
  if (!Array.isArray(cart) || cart.length === 0 || cart.length > 50) return null
  const lines: { id: string; name: string; price: number; qty: number }[] = []
  for (const entry of cart) {
    const { id, qty } = (entry ?? {}) as { id?: unknown; qty?: unknown }
    if (typeof id !== 'string' || !Number.isInteger(qty) || (qty as number) < 1 || (qty as number) > 10) return null
    const track = TRACKS.find((t) => `single-${t.id}` === id)
    const product = MERCH.find((m) => m.id === id)
    if (!track && !product) return null
    lines.push({ id, qty: qty as number, name: track ? track.title : product!.name, price: track ? track.price : product!.price })
  }
  return { lines, total: lines.reduce((sum, l) => sum + l.price * l.qty, 0) }
}

/** The file a paid order may download: `album` or a track id. Null if the order didn't buy it. */
export function downloadFor(order: Order, file: string) {
  if (order.status !== 'paid') return null
  if (file === 'album') {
    return order.items.some((id) => id === 'album-digital' || id === 'bundle-deluxe')
      ? { name: 'invasion-full-album.zip', type: 'application/zip', title: `${ALBUM.title} Full Album.zip` }
      : null
  }
  const track = TRACKS.find((t) => t.id === file)
  return track && order.items.includes(`single-${track.id}`)
    ? { name: `${track.id}.mp3`, type: 'audio/mpeg', title: `${track.title}.mp3` }
    : null
}

/**
 * Yoco signs `id.timestamp.body` with HMAC-SHA256 and sends `v1,<base64>` (space separated).
 * False without a secret: an unsigned event must never release a download.
 */
export function verifyYocoWebhook(raw: string, headers: Headers, secret = process.env.YOCO_WEBHOOK_SECRET) {
  const id = headers.get('webhook-id')
  const timestamp = headers.get('webhook-timestamp')
  const signatures = headers.get('webhook-signature')
  if (!secret || !id || !timestamp || !signatures) return false
  if (!(Math.abs(Date.now() / 1000 - Number(timestamp)) <= 180)) return false
  const expected = Buffer.from(
    createHmac('sha256', Buffer.from(secret.replace(/^whsec_/, ''), 'base64'))
      .update(`${id}.${timestamp}.${raw}`)
      .digest('base64'),
  )
  return signatures.split(' ').some((part) => {
    const [version, value] = part.split(',')
    const given = Buffer.from(value || '')
    return version === 'v1' && given.length === expected.length && timingSafeEqual(given, expected)
  })
}

export const isOrderId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)

const blobAt = async (pathname: string) =>
  (await list({ prefix: pathname, limit: 1 })).blobs.find((b) => b.pathname === pathname)

const putJson = (pathname: string, value: unknown) =>
  put(pathname, JSON.stringify(value, null, 2), {
    access: 'public',
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite: true,
  })

export const saveOrder = (order: Order) => putJson(`orders/${order.orderId}.json`, order)

// Payment is a separate marker file: an overwritten order could be served stale from the cache.
export const markPaid = (orderId: string) => putJson(`paid/${orderId}.json`, { orderId, paidAt: new Date().toISOString() })

export async function getOrder(orderId: unknown): Promise<Order | null> {
  if (!isOrderId(orderId)) return null
  const blob = await blobAt(`orders/${orderId}.json`)
  if (!blob) return null
  const res = await fetch(blob.url, { cache: 'no-store' })
  if (!res.ok) return null
  const order = (await res.json()) as Order
  // Orders saved before payments were verified carry no quantities and were never confirmed.
  return { ...order, status: (await blobAt(`paid/${orderId}.json`)) ? 'paid' : 'pending_payment' }
}
