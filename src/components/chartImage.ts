// [impl->req~dat-620~1]
import type { ChartRenderer } from '../model/graphWorkbook'

const W = 960
const ROW = 36
const LEFT = 360
const RIGHT = 80
const TOP = 56
const MAX_ROWS = 40

const cut = (ctx: CanvasRenderingContext2D, text: string, width: number) => {
  if (ctx.measureText(text).width <= width) return text
  let s = text
  while (s.length > 1 && ctx.measureText(`${s}…`).width > width) s = s.slice(0, -1)
  return `${s}…`
}

/** Horizontal bar chart as PNG on a white background; null if the canvas is not available. */
export const renderBarChart: ChartRenderer = async ({ title, labels, values }) => {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const n = Math.min(labels.length, MAX_ROWS)
  const dpr = 3
  const h = TOP + n * ROW + 16
  canvas.width = W * dpr
  canvas.height = h * dpr
  ctx.scale(dpr, dpr)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, h)
  ctx.fillStyle = '#111111'
  ctx.font = 'bold 20px sans-serif'
  ctx.fillText(cut(ctx, title, W - 40), 20, 34)
  const shown = values.slice(0, n)
  const lo = Math.min(0, ...shown)
  const hi = Math.max(0, ...shown) || 1
  const span = hi - lo || 1
  const plot = W - LEFT - RIGHT
  const zero = LEFT + ((0 - lo) / span) * plot
  ctx.font = '16px sans-serif'
  shown.forEach((v, i) => {
    const y = TOP + i * ROW
    const x = LEFT + ((v - lo) / span) * plot
    ctx.fillStyle = '#111111'
    ctx.textAlign = 'right'
    ctx.fillText(cut(ctx, labels[i], LEFT - 24), LEFT - 12, y + 22)
    ctx.fillStyle = '#4472c4'
    ctx.fillRect(Math.min(zero, x), y + 6, Math.abs(x - zero), ROW - 12)
    ctx.fillStyle = '#111111'
    ctx.textAlign = 'left'
    ctx.fillText(String(v), Math.max(zero, x) + 8, y + 22)
  })
  ctx.textAlign = 'left'
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  return blob ? { png: new Uint8Array(await blob.arrayBuffer()), width: W, height: h } : null
}
