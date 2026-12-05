import { useEffect, useMemo, useState } from 'react';

type Rect = { x: number; y: number; width: number; height: number };
type Viewport = { x: number; y: number; zoom: number };
type MapNode = { id: string; label: string };
type Relation = { source: string; target: string; count: number };
type Side = 'left' | 'right' | 'top' | 'bottom';
type Target = { id: string; label: string; incoming: number; outgoing: number; side: Side; along: number };
type Marker = { id: string; side: Side; x: number; y: number; width: number; targets: Target[] };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Neighbors connected to a node in view, grouped without losing hidden targets. */
export function getOffscreenMarkers(
  nodes: readonly MapNode[],
  edges: readonly Relation[],
  boxes: ReadonlyMap<string, Rect>,
  viewport: Viewport,
  width: number,
  height: number
): Marker[] {
  if (width < 160 || height < 144) return [];
  const labels = new Map(nodes.map((node) => [node.id, node.label]));
  const screen = new Map<string, Rect>();
  const onScreen = new Set<string>();
  for (const node of nodes) {
    const box = boxes.get(node.id);
    if (!box) continue;
    const rect = {
      x: box.x * viewport.zoom + viewport.x,
      y: box.y * viewport.zoom + viewport.y,
      width: box.width * viewport.zoom,
      height: box.height * viewport.zoom,
    };
    screen.set(node.id, rect);
    if (rect.x < width && rect.x + rect.width > 0 && rect.y < height && rect.y + rect.height > 0) onScreen.add(node.id);
  }
  const targets = new Map<string, Target>();
  const add = (id: string, anchorId: string, direction: 'incoming' | 'outgoing', count: number) => {
    const remote = screen.get(id),
      anchor = screen.get(anchorId);
    if (!remote || !anchor) return;
    const ax = clamp((Math.max(0, anchor.x) + Math.min(width, anchor.x + anchor.width)) / 2, 1, width - 1);
    const ay = clamp((Math.max(0, anchor.y) + Math.min(height, anchor.y + anchor.height)) / 2, 1, height - 1);
    const dx = remote.x + remote.width / 2 - ax,
      dy = remote.y + remote.height / 2 - ay;
    const hits: { t: number; side: Side }[] = [];
    if (dx < 0) hits.push({ t: -ax / dx, side: 'left' });
    else if (dx > 0) hits.push({ t: (width - ax) / dx, side: 'right' });
    if (dy < 0) hits.push({ t: -ay / dy, side: 'top' });
    else if (dy > 0) hits.push({ t: (height - ay) / dy, side: 'bottom' });
    const hit = hits.filter((hit) => hit.t >= 0 && hit.t <= 1).sort((a, b) => a.t - b.t)[0];
    if (!hit) return;
    const previous = targets.get(id);
    if (previous) {
      previous[direction] += count;
      return;
    }
    targets.set(id, {
      id,
      label: labels.get(id) ?? id,
      incoming: direction === 'incoming' ? count : 0,
      outgoing: direction === 'outgoing' ? count : 0,
      side: hit.side,
      along: hit.side === 'left' || hit.side === 'right' ? ay + dy * hit.t : ax + dx * hit.t,
    });
  };
  for (const edge of edges) {
    const source = onScreen.has(edge.source),
      target = onScreen.has(edge.target);
    if (source && !target) add(edge.target, edge.source, 'outgoing', edge.count);
    else if (target && !source) add(edge.source, edge.target, 'incoming', edge.count);
  }
  const result: Marker[] = [];
  const chipWidth = Math.min(120, (width - 40) / 3),
    chipHeight = 28,
    gap = 7;
  for (const side of ['left', 'right', 'top', 'bottom'] as const) {
    const items = [...targets.values()]
      .filter((target) => target.side === side)
      .sort((a, b) => a.along - b.along || a.id.localeCompare(b.id));
    if (!items.length) continue;
    const vertical = side === 'left' || side === 'right';
    const minimum = vertical ? 8 : chipWidth + 16,
      maximum = vertical ? Math.max(8, height - 112 - chipHeight) : width - 2 * chipWidth - 16;
    const extent = vertical ? chipHeight : chipWidth;
    const capacity = Math.max(1, Math.min(4, Math.floor((maximum - minimum + extent + gap) / (extent + gap))));
    const groups: Target[][] = items.slice(0, capacity).map((item) => [item]);
    if (items.length > capacity) groups[groups.length - 1].push(...items.slice(capacity));
    const positions = groups.map((group) => clamp(group[0].along - extent / 2, minimum, maximum));
    for (let i = 1; i < positions.length; i++) positions[i] = Math.max(positions[i], positions[i - 1] + extent + gap);
    for (let i = positions.length - 1; i >= 0; i--)
      positions[i] = Math.min(positions[i], maximum - (positions.length - 1 - i) * (extent + gap));
    groups.forEach((group, index) =>
      result.push({
        id: side + ':' + index,
        side,
        width: chipWidth,
        targets: group,
        x: vertical ? (side === 'left' ? 8 : width - 8 - chipWidth) : positions[index],
        y: vertical ? positions[index] : side === 'top' ? 8 : Math.max(44, height - 108 - chipHeight),
      })
    );
  }
  return result;
}

export function OffscreenConnections({
  nodes,
  edges,
  boxes,
  viewport,
  width,
  height,
  onNavigate,
}: {
  nodes: readonly MapNode[];
  edges: readonly Relation[];
  boxes: ReadonlyMap<string, Rect>;
  viewport: Viewport;
  width: number;
  height: number;
  onNavigate: (id: string) => void;
}) {
  const markers = useMemo(
    () => getOffscreenMarkers(nodes, edges, boxes, viewport, width, height),
    [nodes, edges, boxes, viewport.x, viewport.y, viewport.zoom, width, height]
  );
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    setOpen(null);
  }, [viewport.x, viewport.y, viewport.zoom, width, height, edges]);
  const menu = markers.find((marker) => marker.id === open);
  const symbols: Record<Side, string> = { left: '◀', right: '▶', top: '▲', bottom: '▼' };
  const sideNames: Record<Side, string> = { left: '왼쪽', right: '오른쪽', top: '위쪽', bottom: '아래쪽' };
  return (
    <div
      className="offscreen-layer"
      aria-label="화면 밖 연결 안내"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(null);
      }}
    >
      {markers.map((marker) => {
        const count = marker.targets.reduce((sum, target) => sum + target.incoming + target.outgoing, 0);
        const first = marker.targets[0],
          label = marker.targets.length > 1 ? `${first.label} 외 ${marker.targets.length - 1}개` : first.label;
        return (
          <button
            key={marker.id}
            className="offscreen-marker"
            data-side={marker.side}
            data-targets={JSON.stringify(marker.targets.map((target) => target.id))}
            style={{ left: marker.x, top: marker.y, width: marker.width }}
            aria-label={`${sideNames[marker.side]} 화면 밖 연결: ${label}, 연결 ${count}개`}
            title={marker.targets
              .map(
                (target) => `${target.label} · 들어오는 연결 ${target.incoming}개 / 나가는 연결 ${target.outgoing}개`
              )
              .join('\n')}
            aria-expanded={marker.targets.length > 1 ? open === marker.id : undefined}
            onClick={() => {
              if (marker.targets.length === 1) {
                setOpen(null);
                onNavigate(first.id);
              } else setOpen((value) => (value === marker.id ? null : marker.id));
            }}
          >
            <span aria-hidden="true">{symbols[marker.side]}</span>
            <span className="offscreen-label">{label}</span>
            <span className="offscreen-count">{count}</span>
          </button>
        );
      })}
      {menu && (
        <div
          className="offscreen-menu"
          role="menu"
          aria-label="화면 밖 컴포넌트 목록"
          style={{
            left: clamp(menu.x, 8, Math.max(8, width - 268)),
            top: clamp(menu.y + 32, 8, Math.max(8, height - 280)),
          }}
        >
          <div className="offscreen-menu-heading">
            화면 밖 연결
            <button aria-label="화면 밖 연결 목록 닫기" onClick={() => setOpen(null)}>
              닫기
            </button>
          </div>
          {menu.targets.map((target) => (
            <button
              key={target.id}
              role="menuitem"
              onClick={() => {
                setOpen(null);
                onNavigate(target.id);
              }}
            >
              {target.label} · {target.incoming + target.outgoing}개 연결
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
