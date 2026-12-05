import type {
  SemanticEdge,
  SemanticNode,
  SemanticProjection,
  SemanticProjectedEdge,
  SemanticViewport,
  SemanticZoomModel,
  SemanticZoomOptions,
} from './types';

/** World-space metrics that keep edges, hit targets and labels readable at any supported zoom. */
export function getSemanticEdgeMetrics(zoom: number) {
  if (!Number.isFinite(zoom) || zoom <= 0) throw new Error('Semantic zoom: invalid edge zoom.');
  return {
    strokeWidth: 1.5 / zoom,
    fontSize: 12 / zoom,
    interactionWidth: 20 / zoom,
    markerSize: 16 / zoom,
    labelPadding: [4 / zoom, 2 / zoom] as [number, number],
    labelRadius: 2 / zoom,
    stepOffset: 20 / zoom,
    cornerRadius: 5 / zoom,
    bezierCurvature: 0.25 / Math.sqrt(zoom),
  };
}

/** Selects levels by local screen size, with independent open/close thresholds. */
export function resolveSemanticZoom(
  model: SemanticZoomModel,
  viewport: SemanticViewport,
  previous: ReadonlySet<string> = new Set(),
  options: SemanticZoomOptions = {}
): Set<string> {
  const expand = options.expandThreshold ?? 640;
  const collapse = options.collapseThreshold ?? 480;
  if (!Number.isFinite(expand) || !Number.isFinite(collapse) || collapse <= 0 || collapse >= expand) {
    throw new Error('Semantic zoom: require 0 < collapseThreshold < expandThreshold.');
  }
  if (![viewport.x, viewport.y, viewport.zoom].every(Number.isFinite) || viewport.zoom <= 0) {
    throw new Error('Semantic zoom: invalid viewport.');
  }
  const expanded = new Set<string>();
  const overscan = options.overscan ?? 80;
  for (const node of model.nodes) {
    if (node.parentId != null && !expanded.has(node.parentId)) continue;
    if (!model.children.get(node.id)?.length) continue;
    const box = model.boxes.get(node.id)!;
    const size = Math.max(box.width, box.height) * viewport.zoom;
    const x = box.x * viewport.zoom + viewport.x;
    const y = box.y * viewport.zoom + viewport.y;
    const view = options.viewportSize;
    const intersects =
      !view ||
      (x < view.width + overscan &&
        y < view.height + overscan &&
        x + box.width * viewport.zoom > -overscan &&
        y + box.height * viewport.zoom > -overscan);
    if (size >= (previous.has(node.id) ? collapse : expand) && (intersects || previous.has(node.id))) {
      expanded.add(node.id);
    }
  }
  return expanded;
}

/**
 * Projects hidden endpoints to visible ancestors. Synthetic edges retain all
 * original members, while distinct relationship kinds/confidences never merge.
 */
export function projectSemanticZoom<N extends SemanticNode, E extends SemanticEdge>(
  model: SemanticZoomModel<N, E>,
  requestedExpanded: ReadonlySet<string>,
  filter?: (edge: E) => boolean
): SemanticProjection<N, E> {
  const nodes: N[] = [];
  const visibleIds = new Set<string>();
  const expandedIds = new Set<string>();
  const representatives = new Map<string, string>();
  for (const node of model.nodes) {
    const parentVisible = node.parentId == null || expandedIds.has(node.parentId);
    if (parentVisible) {
      nodes.push(node);
      visibleIds.add(node.id);
      representatives.set(node.id, node.id);
      if (requestedExpanded.has(node.id) && model.children.get(node.id)?.length) expandedIds.add(node.id);
    } else {
      representatives.set(node.id, representatives.get(node.parentId!)!);
    }
  }
  const grouped = new Map<string, SemanticProjectedEdge<E>>();
  for (const edge of model.edges) {
    if (filter && !filter(edge)) continue;
    const source = representatives.get(edge.source)!;
    const target = representatives.get(edge.target)!;
    // Preserve true self-calls only when their original node is visible.
    if (source === target && (edge.source !== edge.target || source !== edge.source)) continue;
    const sourceHandle = source === edge.source ? edge.sourceHandle : undefined;
    const targetHandle = target === edge.target ? edge.targetHandle : undefined;
    const key = JSON.stringify([
      source,
      target,
      edge.kind ?? null,
      edge.confidence ?? null,
      sourceHandle ?? null,
      targetHandle ?? null,
    ]);
    let projected = grouped.get(key);
    if (!projected) {
      projected = {
        id: `semantic:${key}`,
        source,
        target,
        sourceHandle,
        targetHandle,
        kind: edge.kind,
        confidence: edge.confidence,
        memberIds: [],
        members: [],
        count: 0,
        conditions: [],
        dataNames: [],
      };
      grouped.set(key, projected);
    }
    projected.memberIds.push(edge.id);
    projected.members.push(edge);
    projected.count++;
    if (edge.condition && !projected.conditions.includes(edge.condition)) projected.conditions.push(edge.condition);
    if (edge.dataName && !projected.dataNames.includes(edge.dataName)) projected.dataNames.push(edge.dataName);
  }
  return { nodes, edges: [...grouped.values()], expandedIds, visibleIds, representatives };
}
