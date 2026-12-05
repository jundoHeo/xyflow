import { useEffect, useMemo, useState } from 'react';
import {
  getSemanticZoomRange,
  getSemanticEdgeMetrics,
  projectSemanticZoom,
  resolveSemanticZoom,
  type SemanticEdge,
  type SemanticNode,
  type SemanticZoomModel,
  type SemanticZoomOptions,
} from '@xyflow/system';
import { useViewport } from './useViewport';
import { useViewportStore } from './useReactFlowStore';

export type UseSemanticZoomOptions<E extends SemanticEdge = SemanticEdge> = SemanticZoomOptions & {
  /** Freeze the current level when disabled. Pan and ordinary zoom remain available. */
  enabled?: boolean;
  /** Optional controlled expansion, useful for applications with their own navigation state. */
  expandedIds?: ReadonlySet<string>;
  /** Applied to original relations before aggregation. */
  edgeFilter?: (edge: E) => boolean;
};

function sameIds(left: ReadonlySet<string>, right: ReadonlySet<string>) {
  return left.size === right.size && [...left].every((id) => right.has(id));
}

/**
 * Projects a canonical hierarchy into a viewport-dependent graph. Geometry is
 * unchanged by the projection: wheel/pinch/Controls keep their normal anchor.
 *
 * Boxes contain absolute world coordinates. With React Flow parentId, subtract
 * the parent's box.x/y to produce node.position; set style.width/height from the
 * world box. Render canonical content through SemanticZoomContent using the
 * box's contentWidth/contentHeight/scale. Keep the model memoized and enable
 * ReactFlow's onlyRenderVisibleElements to cull offscreen DOM.
 *
 * Apply edgeMetrics to strokes and interactionWidth. For deep labels use
 * edge.labelScale=1/viewport.zoom with ordinary font sizes and padding, rather
 * than shrinking SVG fontSize below one pixel. markerSize
 * expects markerUnits="userSpaceOnUse". Projected edge members contain the
 * original application metadata and evidence. Keep selection in original IDs;
 * representatives resolves selections hidden by a collapsed ancestor.
 *
 * Must be called below ReactFlowProvider. It never changes the original graph or
 * calls fitView/setViewport during semantic transitions.
 */
export function useSemanticZoom<N extends SemanticNode, E extends SemanticEdge>(
  model: SemanticZoomModel<N, E>,
  options: UseSemanticZoomOptions<E> = {}
) {
  const viewport = useViewport();
  const width = useViewportStore((state) => state.width);
  const height = useViewportStore((state) => state.height);
  const [history, setHistory] = useState<{ model: SemanticZoomModel<N, E>; ids: ReadonlySet<string> }>(() => ({
    model,
    ids: new Set(),
  }));
  const previous = useMemo(() => (history.model === model ? history.ids : new Set<string>()), [history, model]);
  const enabled = options.enabled ?? true;
  const { expandThreshold, collapseThreshold, overscan, expandedIds, edgeFilter } = options;
  const viewWidth = options.viewportSize?.width ?? width;
  const viewHeight = options.viewportSize?.height ?? height;
  const resolved = useMemo(() => {
    if (expandedIds) return expandedIds;
    if (!enabled) return previous;
    const next = resolveSemanticZoom(model, viewport, previous, {
      expandThreshold,
      collapseThreshold,
      overscan,
      viewportSize: viewWidth > 0 && viewHeight > 0 ? { width: viewWidth, height: viewHeight } : undefined,
    });
    return sameIds(previous, next) ? previous : next;
  }, [
    model,
    viewport.x,
    viewport.y,
    viewport.zoom,
    previous,
    enabled,
    expandedIds,
    expandThreshold,
    collapseThreshold,
    overscan,
    viewWidth,
    viewHeight,
  ]);

  useEffect(() => {
    if (history.model !== model || !sameIds(history.ids, resolved)) {
      setHistory({ model, ids: new Set(resolved) });
    }
  }, [model, history, resolved]);

  const projection = useMemo(() => projectSemanticZoom(model, resolved, edgeFilter), [model, resolved, edgeFilter]);
  const zoomRange = useMemo(
    () =>
      getSemanticZoomRange(model, {
        width: viewWidth || 1200,
        height: viewHeight || 900,
      }),
    [model, viewWidth, viewHeight]
  );
  const edgeMetrics = useMemo(() => getSemanticEdgeMetrics(viewport.zoom), [viewport.zoom]);
  return { ...projection, viewport, zoomRange, boxes: model.boxes, edgeMetrics };
}
