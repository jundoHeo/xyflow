import type { Rect } from '../types';
import type { SemanticBox, SemanticEdge, SemanticLayoutOptions, SemanticNode, SemanticZoomModel } from './types';

function positive(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Semantic zoom: ${label} must be finite and positive.`);
  }
  return value;
}

function pack<N extends SemanticNode>(
  nodes: readonly N[],
  gap: number,
  columns: number,
  defaults: { width: number; height: number }
) {
  const count = Math.min(columns, nodes.length);
  if (!count) return { positions: new Map<string, Rect>(), width: 0, height: 0 };
  const widths = Array<number>(count).fill(0);
  const heights = Array<number>(Math.ceil(nodes.length / count)).fill(0);
  nodes.forEach((node, index) => {
    widths[index % count] = Math.max(widths[index % count], node.width ?? defaults.width);
    heights[Math.floor(index / count)] = Math.max(heights[Math.floor(index / count)], node.height ?? defaults.height);
  });
  const xs = [0];
  const ys = [0];
  widths.forEach((width, index) => xs.push(xs[index] + width + gap));
  heights.forEach((height, index) => ys.push(ys[index] + height + gap));
  const positions = new Map<string, Rect>();
  nodes.forEach((node, index) => {
    positions.set(node.id, {
      x: xs[index % count],
      y: ys[Math.floor(index / count)],
      width: node.width ?? defaults.width,
      height: node.height ?? defaults.height,
    });
  });
  return {
    positions,
    width: widths.reduce((sum, width) => sum + width, 0) + gap * (count - 1),
    height: heights.reduce((sum, height) => sum + height, 0) + gap * (heights.length - 1),
  };
}

/**
 * Builds fixed nested geometry once. Expansion never changes any world rectangle,
 * so semantic transitions preserve the point beneath the pointer automatically.
 * The original nodes/edges are never modified.
 */
export function createSemanticZoomModel<N extends SemanticNode, E extends SemanticEdge>(
  nodes: readonly N[],
  edges: readonly E[],
  layout: SemanticLayoutOptions = {}
): SemanticZoomModel<N, E> {
  const { arrange, ...numericLayout } = layout;
  const numericOptions = {
    nodeWidth: 320,
    nodeHeight: 240,
    headerHeight: 40,
    padding: 14,
    gap: 24,
    rootGap: 90,
    columns: 3,
    ...numericLayout,
  };
  Object.entries(numericOptions).forEach(([key, value]) => positive(value, key));
  const options = { ...numericOptions, arrange };
  if (!Number.isInteger(options.columns)) throw new Error('Semantic zoom: columns must be an integer.');
  const arrangeScope = (siblings: readonly N[], parentId: string | null, gap: number, columns: number) => {
    if (!arrange || !siblings.length) {
      return pack(siblings, gap, columns, { width: options.nodeWidth, height: options.nodeHeight });
    }
    const result = arrange(siblings, {
      parentId,
      gap,
      columns,
      defaultWidth: options.nodeWidth,
      defaultHeight: options.nodeHeight,
    });
    positive(result.width, 'arranged width');
    positive(result.height, 'arranged height');
    if (result.positions.size !== siblings.length)
      throw new Error('Semantic zoom: arranged nodes must match the scope.');
    for (const sibling of siblings) {
      const rect = result.positions.get(sibling.id);
      if (
        !rect ||
        ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) ||
        rect.x < 0 ||
        rect.y < 0 ||
        rect.width !== (sibling.width ?? options.nodeWidth) ||
        rect.height !== (sibling.height ?? options.nodeHeight) ||
        rect.x + rect.width > result.width + 1e-8 ||
        rect.y + rect.height > result.height + 1e-8
      ) {
        throw new Error(`Semantic zoom: invalid arranged geometry at ${sibling.id}`);
      }
    }
    return result;
  };
  const nodeLookup = new Map<string, N>();
  const children = new Map<string | null, N[]>();
  for (const node of nodes) {
    if (typeof node.id !== 'string' || !node.id || nodeLookup.has(node.id))
      throw new Error(`Semantic zoom: duplicate or empty node ID: ${node.id}`);
    positive(node.width ?? options.nodeWidth, `width of ${node.id}`);
    positive(node.height ?? options.nodeHeight, `height of ${node.id}`);
    nodeLookup.set(node.id, node);
    const parent = node.parentId ?? null;
    const siblings = children.get(parent) ?? [];
    siblings.push(node);
    children.set(parent, siblings);
  }
  for (const node of nodes) {
    if (node.parentId != null && !nodeLookup.has(node.parentId)) {
      throw new Error(`Semantic zoom: missing parent ${node.parentId} of ${node.id}`);
    }
  }
  const edgeIds = new Set<string>();
  for (const edge of edges) {
    if (typeof edge.id !== 'string' || !edge.id || edgeIds.has(edge.id))
      throw new Error(`Semantic zoom: duplicate or empty edge ID: ${edge.id}`);
    if (!nodeLookup.has(edge.source) || !nodeLookup.has(edge.target)) {
      throw new Error(`Semantic zoom: missing endpoint of ${edge.id}`);
    }
    edgeIds.add(edge.id);
  }
  const roots = children.get(null) ?? [];
  const rootLayout = arrangeScope(roots, null, options.rootGap, options.columns);
  const boxes = new Map<string, SemanticBox>();
  const ordered: N[] = [];
  const pending = [...roots]
    .reverse()
    .map((node) => ({ node, rect: rootLayout.positions.get(node.id)!, scale: 1, depth: 0 }));
  while (pending.length) {
    const { node, rect, scale, depth } = pending.pop()!;
    if (boxes.has(node.id)) throw new Error('Semantic zoom: cyclic hierarchy.');
    const box: SemanticBox = {
      ...rect,
      scale,
      depth,
      contentWidth: node.width ?? options.nodeWidth,
      contentHeight: node.height ?? options.nodeHeight,
    };
    if (
      ![box.x, box.y, box.width, box.height, box.scale].every(Number.isFinite) ||
      box.width <= 0 ||
      box.height <= 0 ||
      scale <= 0 ||
      box.x + box.width === box.x ||
      box.y + box.height === box.y
    ) {
      throw new Error(`Semantic zoom: hierarchy exceeds finite coordinate precision at ${node.id}`);
    }
    boxes.set(node.id, box);
    ordered.push(node);
    const kids = children.get(node.id) ?? [];
    if (!kids.length) continue;
    const innerWidth = box.contentWidth - options.padding * 2;
    const innerHeight = box.contentHeight - options.headerHeight - options.padding * 2;
    positive(innerWidth, `inner width of ${node.id}`);
    positive(innerHeight, `inner height of ${node.id}`);
    const grid = arrangeScope(kids, node.id, options.gap, Math.min(options.columns, Math.ceil(Math.sqrt(kids.length))));
    const childScale = Math.min(innerWidth / grid.width, innerHeight / grid.height) * scale;
    const offsetX = box.x + (box.width - grid.width * childScale) / 2;
    const offsetY = box.y + options.headerHeight * scale + options.padding * scale;
    for (const child of [...kids].reverse()) {
      const childRect = grid.positions.get(child.id)!;
      pending.push({
        node: child,
        scale: childScale,
        depth: depth + 1,
        rect: {
          x: offsetX + childRect.x * childScale,
          y: offsetY + childRect.y * childScale,
          width: childRect.width * childScale,
          height: childRect.height * childScale,
        },
      });
    }
  }
  // In a single-parent graph, every acyclic component must be reachable from a root.
  if (ordered.length !== nodes.length) throw new Error('Semantic zoom: cyclic hierarchy.');
  return {
    nodes: ordered,
    edges: [...edges],
    nodeLookup,
    children,
    boxes,
    roots,
    options,
    bounds: { x: 0, y: 0, width: rootLayout.width || 1, height: rootLayout.height || 1 },
  };
}

/** A finite range sufficient to show the entire model and readable deepest nodes. */
export function getSemanticZoomRange(
  model: SemanticZoomModel,
  viewportSize: { width: number; height: number },
  padding = 60
): { minZoom: number; maxZoom: number } {
  const width = Math.max(1, viewportSize.width - padding * 2);
  const height = Math.max(1, viewportSize.height - padding * 2);
  const overview = Math.min(width / model.bounds.width, height / model.bounds.height);
  let maxZoom = Math.max(4, overview);
  for (const box of model.boxes.values()) {
    maxZoom = Math.max(maxZoom, Math.min(width / box.width, height / box.height));
  }
  return {
    minZoom: positive(Math.min(0.5, overview / 2), 'derived minimum zoom'),
    maxZoom: positive(maxZoom * 1.5, 'derived maximum zoom'),
  };
}
