import type { Rect, Viewport } from '../types';

/** Canonical, unscaled dimensions describe the content of a semantic node. */
export type SemanticNode<Data = unknown> = {
  id: string;
  parentId?: string | null;
  width?: number;
  height?: number;
  data?: Data;
};

/** Arbitrary application metadata remains available through projected members. */
export type SemanticEdge<Data = unknown> = {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  kind?: string;
  confidence?: string;
  label?: string;
  condition?: string;
  dataName?: string;
  data?: Data;
};

export type SemanticLayoutContext = {
  parentId: string | null;
  gap: number;
  columns: number;
  defaultWidth: number;
  defaultHeight: number;
};

export type SemanticLayoutResult = {
  positions: ReadonlyMap<string, Rect>;
  width: number;
  height: number;
};

export type SemanticLayoutOptions = {
  /** Optional sibling layout, e.g. a relationship-aware Dagre/ELK adapter.
   * Called once per scope during model construction, never during projection.
   * Return nonnegative canonical coordinates and unchanged node dimensions.
   */
  arrange?: (nodes: readonly SemanticNode[], context: SemanticLayoutContext) => SemanticLayoutResult;
  nodeWidth?: number;
  nodeHeight?: number;
  headerHeight?: number;
  padding?: number;
  gap?: number;
  rootGap?: number;
  columns?: number;
};

export type SemanticBox = Rect & {
  /** Content-to-world scale; independent of viewport and expansion state. */
  scale: number;
  depth: number;
  contentWidth: number;
  contentHeight: number;
};

export type SemanticZoomModel<N extends SemanticNode = SemanticNode, E extends SemanticEdge = SemanticEdge> = {
  nodes: readonly N[];
  edges: readonly E[];
  nodeLookup: ReadonlyMap<string, N>;
  children: ReadonlyMap<string | null, readonly N[]>;
  boxes: ReadonlyMap<string, SemanticBox>;
  roots: readonly N[];
  bounds: Rect;
  options: Required<Omit<SemanticLayoutOptions, 'arrange'>> & Pick<SemanticLayoutOptions, 'arrange'>;
};

export type SemanticZoomOptions = {
  /** A container opens when its longest screen dimension reaches this value. */
  expandThreshold?: number;
  /** Must be smaller than expandThreshold to provide hysteresis. */
  collapseThreshold?: number;
  viewportSize?: { width: number; height: number };
  overscan?: number;
};

export type SemanticProjectedEdge<E extends SemanticEdge = SemanticEdge> = {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  kind?: string;
  confidence?: string;
  memberIds: string[];
  members: E[];
  count: number;
  conditions: string[];
  dataNames: string[];
};

export type SemanticProjection<N extends SemanticNode = SemanticNode, E extends SemanticEdge = SemanticEdge> = {
  nodes: N[];
  edges: SemanticProjectedEdge<E>[];
  expandedIds: ReadonlySet<string>;
  visibleIds: ReadonlySet<string>;
  /** Hidden originals map to their nearest visible ancestor, without losing their ID. */
  representatives: ReadonlyMap<string, string>;
};

export type SemanticViewport = Viewport;
