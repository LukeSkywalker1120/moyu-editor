import { t } from './i18n'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force'
import { Maximize, Minus, Network, Plus } from 'lucide-react'
import './graph.css'

type FileNode = { path: string; kind: string }
type Props = {
  nodes: FileNode[]
  edges: { source: string; target: string }[]
  activePath: string
  onOpen: (path: string) => void
}
type Point = FileNode & {
  x: number
  y: number
  label: string
  neighbors: Set<Point>
}
type Link = { source: Point; target: Point }

const kinds: Record<string, [string, string]> = {
  markdown: ['#6355d9', 'Markdown'],
  pdf: ['#df786a', 'PDF'],
  image: ['#359c8b', t('Image', '图片')],
  text: ['#6587b8', t('Text', '文本')],
}

function layout(nodes: FileNode[], edges: Props['edges'], linkedOnly: boolean) {
  const byPath = new Map<string, Point>()
  nodes.forEach((file, i) => {
    const name = file.path
      .split('/')
      .pop()!
      .replace(/\.(md|markdown)$/i, '')
    const letters = Array.from(name)
    const radius = 58 * Math.sqrt(i)
    byPath.set(file.path, {
      ...file,
      label: letters.length > 13 ? letters.slice(0, 12).join('') + '…' : name,
      neighbors: new Set(),
      x: Math.cos(i * 2.4) * radius,
      y: Math.sin(i * 2.4) * radius,
    })
  })
  const links: Link[] = []
  for (const edge of edges) {
    const source = byPath.get(edge.source)
    const target = byPath.get(edge.target)
    if (!source || !target || source === target || source.neighbors.has(target)) continue
    source.neighbors.add(target)
    target.neighbors.add(source)
    links.push({ source, target })
  }
  const points = Array.from(byPath.values()).filter((p) => !linkedOnly || p.neighbors.size)
  // Settle once. Moving a node by hand shouldn't keep the rest of the graph drifting.
  forceSimulation(points)
    .stop()
    .alphaDecay(0.075)
    .force('links', forceLink<Point, Link>(links).distance(174).strength(0.65))
    .force('charge', forceManyBody().strength(-1250))
    .force('x', forceX().strength(0.045))
    .force('y', forceY().strength(0.07))
    .force('collision', forceCollide(68))
    .tick(points.length > 1000 ? 12 : 58)
  return { points, links }
}

export default function Graph({ nodes, edges, activePath, onOpen }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const controls = useRef<{ zoom: (factor: number) => void; fit: () => void } | null>(null)
  const open = useRef(onOpen)
  useLayoutEffect(() => {
    open.current = onOpen
  }, [onOpen])
  const [linkedOnly, setLinkedOnly] = useState(false)
  const [detail, setDetail] = useState('')
  const [percent, setPercent] = useState(100)
  const { points, links } = useMemo(() => layout(nodes, edges, linkedOnly), [nodes, edges, linkedOnly])
  const types = useMemo(() => new Set(points.map((p) => p.kind)), [points])

  useLayoutEffect(() => {
    const canvas = canvasRef.current!
    const ctx = canvas.getContext('2d')!
    let width = 0,
      height = 0,
      tx = 0,
      ty = 0,
      scale = 1
    let autoFit = true
    let focus: Point | undefined
    const labelWidths = new Map<Point, number>()
    let drag: { id: number; x: number; y: number; moved: boolean; point?: Point } | undefined
    const x = (p: Point) => tx + p.x * scale
    const y = (p: Point) => ty + p.y * scale
    const radius = (p: Point) =>
      (7 + Math.min(10, Math.sqrt(p.neighbors.size) * 2.5)) * Math.min(1.45, Math.sqrt(scale))

    function draw() {
      ctx.clearRect(0, 0, width, height)
      labelWidths.clear()
      for (const { source, target } of links) {
        const highlighted = focus === source || focus === target
        ctx.strokeStyle = highlighted ? '#9386e8' : focus ? '#e9e8f1' : '#c6c5d9'
        ctx.lineWidth = highlighted ? 1.6 : 1.15
        ctx.beginPath()
        ctx.moveTo(x(source), y(source))
        ctx.lineTo(x(target), y(target))
        ctx.stroke()
      }
      ctx.textAlign = 'center'
      ctx.lineJoin = 'round'
      function node(p: Point) {
        const px = x(p),
          py = y(p),
          r = radius(p)
        if (px < -100 || px > width + 100 || py < -60 || py > height + 24) return
        const active = p.path === activePath || p === focus
        const nearby = focus?.neighbors.has(p)
        ctx.globalAlpha = focus && p !== focus && !nearby ? 0.28 : 1
        const color = (kinds[p.kind] ?? kinds.text)[0]
        if (active) {
          ctx.fillStyle = color + '24'
          ctx.beginPath()
          ctx.arc(px, py, r + 7, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.beginPath()
        ctx.arc(px, py, r, 0, Math.PI * 2)
        ctx.fillStyle = color
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = 2
        ctx.fill()
        ctx.stroke()
        if (active || nearby || scale >= 0.45 || points.length <= 25) {
          ctx.font = (active ? '600' : '500') + ' 13px system-ui, sans-serif'
          labelWidths.set(p, ctx.measureText(p.label).width)
          ctx.strokeStyle = '#fcfcfe'
          ctx.lineWidth = 5
          ctx.strokeText(p.label, px, py + r + 21)
          ctx.fillStyle = active ? '#262735' : '#555768'
          ctx.fillText(p.label, px, py + r + 21)
        }
        ctx.globalAlpha = 1
      }
      points.forEach((p) => {
        if (p !== focus) node(p)
      })
      if (focus) node(focus)
    }

    function fit() {
      if (!points.length) return
      autoFit = true
      let left = Infinity,
        right = -Infinity,
        top = Infinity,
        bottom = -Infinity
      for (const p of points) {
        left = Math.min(left, p.x)
        right = Math.max(right, p.x)
        top = Math.min(top, p.y)
        bottom = Math.max(bottom, p.y)
      }
      scale = Math.min(
        1.5,
        Math.max(40, width - 204) / (right - left),
        Math.max(40, height - 152) / (bottom - top),
      )
      tx = (width - (left + right) * scale) / 2
      ty = (height - (top + bottom) * scale) / 2 - 20
      setPercent(Math.round(scale * 100))
    }
    function zoom(factor: number, px = width / 2, py = height / 2) {
      autoFit = false
      const next = Math.min(4, Math.max(0.005, scale * factor))
      tx = px - ((px - tx) * next) / scale
      ty = py - ((py - ty) * next) / scale
      scale = next
      setPercent(Math.round(scale * 100))
      draw()
    }
    controls.current = {
      fit: () => {
        fit()
        draw()
      },
      zoom,
    }
    const observer = new ResizeObserver(() => {
      const w = canvas.clientWidth,
        h = canvas.clientHeight
      if (!w || !h) return
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      tx += (w - width) / 2
      ty += (h - height) / 2
      width = w
      height = h
      if (autoFit) fit()
      draw()
    })
    observer.observe(canvas)

    function select(p?: Point) {
      focus = p
      canvas.style.cursor = p ? 'pointer' : 'grab'
      setDetail(
        p
          ? p.path +
              ' · ' +
              p.neighbors.size +
              t(p.neighbors.size === 1 ? ' linked file' : ' linked files', ' 个关联文件')
          : '',
      )
      draw()
    }
    function hit(e: PointerEvent) {
      const dot = points.find(
        (p) => Math.hypot(x(p) - e.offsetX, y(p) - e.offsetY) < Math.max(radius(p) + 4, 10),
      )
      if (dot) return dot
      for (const [p, width] of labelWidths) {
        if (Math.abs(x(p) - e.offsetX) <= width / 2 && Math.abs(y(p) + radius(p) + 16 - e.offsetY) <= 9)
          return p
      }
    }
    const events = new AbortController()
    const options = { signal: events.signal }
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        zoom(Math.exp(-e.deltaY * 0.002), e.offsetX, e.offsetY)
      },
      { ...options, passive: false },
    )
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0 || drag) return
        canvas.setPointerCapture(e.pointerId)
        const point = hit(e)
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, point }
        select(point)
        canvas.style.cursor = 'grabbing'
      },
      options,
    )
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (!drag) {
          const point = hit(e)
          if (focus !== point) select(point)
          return
        }
        if (e.pointerId !== drag.id) return
        const dx = e.clientX - drag.x,
          dy = e.clientY - drag.y
        if (!drag.moved && Math.hypot(dx, dy) < 4) return
        drag.moved = true
        autoFit = false
        if (drag.point) {
          drag.point.x += dx / scale
          drag.point.y += dy / scale
        } else {
          tx += dx
          ty += dy
        }
        drag.x = e.clientX
        drag.y = e.clientY
        draw()
      },
      options,
    )
    canvas.addEventListener(
      'pointerup',
      (e) => {
        if (!drag || drag.id !== e.pointerId) return
        if (!drag.moved && drag.point) open.current(drag.point.path)
        drag = undefined
        select(hit(e))
      },
      options,
    )
    canvas.addEventListener(
      'lostpointercapture',
      () => {
        if (drag) {
          drag = undefined
          select()
        }
      },
      options,
    )
    canvas.addEventListener(
      'pointerleave',
      () => {
        if (!drag) select()
      },
      options,
    )
    canvas.addEventListener(
      'keydown',
      (e) => {
        if (!points.length || e.metaKey || e.ctrlKey || e.altKey) return
        if (e.key === 'Enter' && focus) open.current(focus.path)
        else if (e.key === 'Escape') select()
        else if (e.key.startsWith('Arrow')) {
          const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1
          const i = focus ? points.indexOf(focus) : -step
          const p = points[(i + step + points.length) % points.length]
          if (x(p) < 64 || x(p) > width - 64 || y(p) < 30 || y(p) > height - 40) {
            autoFit = false
            tx = width / 2 - p.x * scale
            ty = height / 2 - p.y * scale
          }
          select(p)
        } else return
        e.preventDefault()
      },
      options,
    )
    select()
    return () => {
      observer.disconnect()
      events.abort()
      controls.current = null
    }
  }, [points, links, activePath])

  return (
    <section className="moyu-graph" aria-label={t('Graph view', '关系图谱')}>
      <header>
        <Network size={16} />
        <strong>{t('Graph view', '关系图谱')}</strong>
        <span>
          {points.length}
          {t(points.length === 1 ? ' file' : ' files', ' 个文件')} · {links.length}
          {t(links.length === 1 ? ' link' : ' links', ' 条连接')}
        </span>
        <label>
          <input type="checkbox" checked={linkedOnly} onChange={(e) => setLinkedOnly(e.target.checked)} />
          {t('Linked files only', '仅显示关联文件')}
        </label>
      </header>
      <div className="graph-stage">
        <canvas
          ref={canvasRef}
          tabIndex={0}
          aria-label={t(
            'File graph. Use the arrow keys to select a file and Enter to open it.',
            '文件关系图。按方向键选择文件，按回车键打开。',
          )}
        />
        {!points.length && (
          <div className="graph-empty">
            {linkedOnly
              ? t('Type [[file name]] in a note to create a link.', '在笔记中输入 [[文件名]] 建立连接')
              : t('Open a folder to see how your files are linked.', '打开文件夹，查看文件之间的连接')}
          </div>
        )}
        {points.length > 0 && (
          <div className="graph-zoom">
            <button title={t('Zoom out', '缩小')} onClick={() => controls.current?.zoom(0.8)}>
              <Minus size={15} />
            </button>
            <span>{percent}%</span>
            <button title={t('Zoom in', '放大')} onClick={() => controls.current?.zoom(1.25)}>
              <Plus size={15} />
            </button>
            <button title={t('Fit to window', '适应窗口')} onClick={() => controls.current?.fit()}>
              <Maximize size={15} />
            </button>
          </div>
        )}
      </div>
      <footer aria-live="polite">
        {detail ? (
          <span>{detail}</span>
        ) : (
          Object.entries(kinds).map(
            ([key, [color, name]]) =>
              types.has(key) && (
                <span key={key}>
                  <i style={{ background: color }} />
                  {name}
                </span>
              ),
          )
        )}
      </footer>
    </section>
  )
}
