import { createReadStream } from 'fs'
import { stat } from 'fs/promises'
import path from 'path'
import { Readable } from 'stream'
import { NextResponse } from 'next/server'
import { downloadFor, getOrder } from '@/lib/orders'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const order = await getOrder(searchParams.get('orderId'))
  const file = order && downloadFor(order, searchParams.get('file') ?? '')
  if (!file) return NextResponse.json({ error: 'Download not authorised' }, { status: 403 })

  // `file.name` comes from the catalogue, never from the request.
  const filePath = path.join(process.cwd(), 'private', 'audio', file.name)
  const { size } = await stat(filePath)
  // Streamed, so large files are not held to the response size limit.
  return new Response(Readable.toWeb(createReadStream(filePath)) as ReadableStream, {
    headers: {
      'Content-Type': file.type,
      'Content-Length': String(size),
      'Content-Disposition': `attachment; filename="${file.title.replace(/[^\w .()-]/g, '_')}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
