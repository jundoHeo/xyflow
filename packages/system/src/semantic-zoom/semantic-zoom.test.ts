import { describe, expect, it } from 'vitest';
import {
  createSemanticZoomModel,
  getSemanticZoomRange,
  getSemanticEdgeMetrics,
  projectSemanticZoom,
  resolveSemanticZoom,
} from '.';
import type { SemanticEdge, SemanticNode } from './types';

const nodes: SemanticNode[] = [
  { id: 'a11', parentId: 'a1' },
  { id: 'a1', parentId: 'a' },
  { id: 'a2', parentId: 'a' },
  { id: 'a' },
  { id: 'b1', parentId: 'b' },
  { id: 'b' },
];
const edges: SemanticEdge[] = [
  {
    id: 'e1',
    source: 'a11',
    target: 'b1',
    sourceHandle: 'pixels',
    kind: 'data',
    confidence: 'verified',
    dataName: 'frame',
  },
  { id: 'e2', source: 'a2', target: 'b1', kind: 'data', confidence: 'verified', dataName: 'buffer' },
  { id: 'e3', source: 'a2', target: 'b1', kind: 'data', confidence: 'inferred', dataName: 'candidate' },
  { id: 'e4', source: 'a11', target: 'a2', kind: 'control', condition: 'ready' },
  { id: 'e5', source: 'a11', target: 'a11', kind: 'call' },
  { id: 'e6', source: 'b', target: 'a', kind: 'reference' },
];

describe('semantic hierarchy and immutable geometry', () => {
  it('orders parents before descendants even when input order is arbitrary', () => {
    const model = createSemanticZoomModel(nodes, edges);
    const ids = model.nodes.map((node) => node.id);
    expect(ids.indexOf('a')).toBeLessThan(ids.indexOf('a1'));
    expect(ids.indexOf('a1')).toBeLessThan(ids.indexOf('a11'));
  });

  it('fits child content into parents while retaining canonical dimensions', () => {
    const model = createSemanticZoomModel(nodes, edges);
    for (const node of nodes.filter((node) => node.parentId)) {
      const box = model.boxes.get(node.id)!;
      const parent = model.boxes.get(node.parentId!)!;
      expect(box.x).toBeGreaterThanOrEqual(parent.x);
      expect(box.y).toBeGreaterThan(parent.y);
      expect(box.x + box.width).toBeLessThanOrEqual(parent.x + parent.width + 1e-8);
      expect(box.y + box.height).toBeLessThanOrEqual(parent.y + parent.height + 1e-8);
      expect(box.width / box.scale).toBeCloseTo(box.contentWidth);
    }
  });

  it('never changes input data or layout during projection and zoom cycles', () => {
    const inputNodes = nodes.map((node) => Object.freeze({ ...node }));
    const inputEdges = edges.map((edge) => Object.freeze({ ...edge }));
    const model = createSemanticZoomModel(Object.freeze(inputNodes), Object.freeze(inputEdges));
    const before = JSON.stringify([...model.boxes]);
    for (let index = 0; index < 20; index++) {
      projectSemanticZoom(model, new Set(index % 2 ? model.nodeLookup.keys() : []));
      resolveSemanticZoom(model, { x: 0, y: 0, zoom: index + 1 });
    }
    expect(JSON.stringify([...model.boxes])).toBe(before);
    expect(inputNodes).toEqual(nodes);
    expect(inputEdges).toEqual(edges);
  });

  it.each([
    [[{ id: 'x', parentId: 'missing' }], [], /missing parent/],
    [
      [
        { id: 'x', parentId: 'y' },
        { id: 'y', parentId: 'x' },
      ],
      [],
      /cyclic hierarchy/,
    ],
    [[{ id: 'x' }, { id: 'x' }], [], /duplicate/],
    [[{ id: 'x', width: Infinity }], [], /finite/],
    [[{ id: 'x' }], [{ id: 'e', source: 'x', target: 'missing' }], /missing endpoint/],
  ] as const)('rejects malformed input %#', (invalidNodes, invalidEdges, message) => {
    expect(() => createSemanticZoomModel<SemanticNode, SemanticEdge>(invalidNodes, invalidEdges)).toThrow(message);
  });
});

describe('semantic relation projection', () => {
  const model = createSemanticZoomModel(nodes, edges);

  it('aggregates visible ancestors without merging direction, kind or confidence', () => {
    const collapsed = projectSemanticZoom(model, new Set());
    expect(collapsed.nodes.map((node) => node.id)).toEqual(['a', 'b']);
    const verified = collapsed.edges.find((edge) => edge.kind === 'data' && edge.confidence === 'verified')!;
    expect(verified).toMatchObject({
      source: 'a',
      target: 'b',
      count: 2,
      memberIds: ['e1', 'e2'],
      dataNames: ['frame', 'buffer'],
    });
    expect(collapsed.edges.find((edge) => edge.confidence === 'inferred')?.count).toBe(1);
    expect(collapsed.edges.find((edge) => edge.kind === 'reference')).toMatchObject({ source: 'b', target: 'a' });
    expect(collapsed.edges.some((edge) => edge.source === edge.target)).toBe(false);
  });

  it('discards hidden child handles and restores original handles when visible', () => {
    const collapsed = projectSemanticZoom(model, new Set());
    expect(collapsed.edges.find((edge) => edge.memberIds.includes('e1'))?.sourceHandle).toBeUndefined();
    const expanded = projectSemanticZoom(model, new Set(model.nodeLookup.keys()));
    expect(expanded.edges.find((edge) => edge.memberIds.includes('e1'))?.sourceHandle).toBe('pixels');
  });

  it('restores every original relation, condition and genuine self-call', () => {
    const expanded = projectSemanticZoom(model, new Set(model.nodeLookup.keys()));
    expect(expanded.edges.flatMap((edge) => edge.memberIds).sort()).toEqual(edges.map((edge) => edge.id).sort());
    expect(expanded.edges.find((edge) => edge.memberIds.includes('e4'))?.conditions).toEqual(['ready']);
    expect(expanded.edges.find((edge) => edge.memberIds.includes('e5'))).toMatchObject({
      source: 'a11',
      target: 'a11',
    });
    for (const edge of expanded.edges) {
      expect(expanded.visibleIds.has(edge.source)).toBe(true);
      expect(expanded.visibleIds.has(edge.target)).toBe(true);
    }
  });

  it('filters before aggregation and keeps hidden selection identities resolvable', () => {
    const projected = projectSemanticZoom(model, new Set(['a']), (edge) => edge.confidence === 'verified');
    expect(projected.edges.flatMap((edge) => edge.memberIds).sort()).toEqual(['e1', 'e2']);
    expect(projected.representatives.get('a11')).toBe('a1');
    expect(projected.representatives.get('b1')).toBe('b');
    expect(projected.expandedIds.has('a1')).toBe(false);
  });

  it('produces identical results after repeated collapse/expand round trips', () => {
    const opened = new Set(model.nodeLookup.keys());
    const expected = JSON.stringify(projectSemanticZoom(model, opened).edges);
    for (let index = 0; index < 25; index++) {
      projectSemanticZoom(model, new Set());
      expect(JSON.stringify(projectSemanticZoom(model, opened).edges)).toBe(expected);
    }
  });
});

describe('semantic viewport resolution', () => {
  const model = createSemanticZoomModel(nodes, edges);
  it('uses hysteresis rather than oscillating at one zoom threshold', () => {
    const opened = resolveSemanticZoom(model, { x: 0, y: 0, zoom: 2.1 });
    expect(opened.has('a')).toBe(true);
    expect(resolveSemanticZoom(model, { x: 0, y: 0, zoom: 1.6 }, opened).has('a')).toBe(true);
    expect(resolveSemanticZoom(model, { x: 0, y: 0, zoom: 1.6 }).has('a')).toBe(false);
    expect(resolveSemanticZoom(model, { x: 0, y: 0, zoom: 1.4 }, opened).has('a')).toBe(false);
  });

  it('does not eagerly expand offscreen regions', () => {
    const expanded = resolveSemanticZoom(model, { x: 0, y: 0, zoom: 3 }, new Set(), {
      viewportSize: { width: 500, height: 500 },
    });
    expect(expanded.has('a')).toBe(true);
    expect(expanded.has('b')).toBe(false);
  });

  it('derives a finite zoom range reaching twelve nested levels', () => {
    const deep = createSemanticZoomModel(
      Array.from({ length: 13 }, (_, index) => ({ id: `n${index}`, parentId: index ? `n${index - 1}` : null })),
      []
    );
    const view = { width: 1200, height: 900 };
    const range = getSemanticZoomRange(deep, view);
    expect(Number.isFinite(range.maxZoom)).toBe(true);
    expect(range.maxZoom).toBeGreaterThan(100);
    const leaf = deep.boxes.get('n12')!;
    const zoom = range.maxZoom;
    const expanded = resolveSemanticZoom(
      deep,
      {
        x: view.width / 2 - (leaf.x + leaf.width / 2) * zoom,
        y: view.height / 2 - (leaf.y + leaf.height / 2) * zoom,
        zoom,
      },
      new Set(),
      { viewportSize: view }
    );
    expect(projectSemanticZoom(deep, expanded).visibleIds.has('n12')).toBe(true);
    expect(leaf.width * zoom).toBeGreaterThan(320);
  });

  it('rejects invalid thresholds and non-finite viewports', () => {
    expect(() => resolveSemanticZoom(model, { x: 0, y: 0, zoom: 1 }, new Set(), { collapseThreshold: 700 })).toThrow(
      /threshold/i
    );
    expect(() => resolveSemanticZoom(model, { x: 0, y: 0, zoom: Infinity })).toThrow(/viewport/i);
  });

  it.each([0.05, 1, 100, 50000])('keeps edge strokes, labels, markers and hit targets constant at zoom %s', (zoom) => {
    const metrics = getSemanticEdgeMetrics(zoom);
    expect(metrics.strokeWidth * zoom).toBeCloseTo(1.5);
    expect(metrics.fontSize * zoom).toBeCloseTo(12);
    expect(metrics.interactionWidth * zoom).toBeCloseTo(20);
    expect(metrics.markerSize * zoom).toBeCloseTo(16);
  });
});

describe('external sibling layout adapters', () => {
  it('arranges every scope once and keeps the resulting geometry fixed during zoom', () => {
    const scopes: (string | null)[] = [];
    const model = createSemanticZoomModel(nodes, edges, {
      arrange: (siblings, context) => {
        scopes.push(context.parentId);
        const positions = new Map(
          siblings.map((node, index) => [
            node.id,
            {
              x: 0,
              y: index * (context.defaultHeight + context.gap),
              width: node.width ?? context.defaultWidth,
              height: node.height ?? context.defaultHeight,
            },
          ])
        );
        return {
          positions,
          width: context.defaultWidth,
          height: siblings.length * context.defaultHeight + (siblings.length - 1) * context.gap,
        };
      },
    });
    expect(scopes).toEqual([null, 'a', 'a1', 'b']);
    expect(model.boxes.get('b')!.y).toBeGreaterThan(model.boxes.get('a')!.y + model.boxes.get('a')!.height);
    const geometry = JSON.stringify([...model.boxes]);
    projectSemanticZoom(model, new Set(model.nodeLookup.keys()));
    resolveSemanticZoom(model, { x: 0, y: 0, zoom: 100 });
    expect(scopes).toHaveLength(4);
    expect(JSON.stringify([...model.boxes])).toBe(geometry);
  });

  it.each(['missing', 'negative', 'resized', 'overflow', 'nonfinite'])(
    'rejects invalid adapter geometry: %s',
    (invalid) => {
      expect(() =>
        createSemanticZoomModel([{ id: 'a' }], [], {
          arrange: () => ({
            width: 320,
            height: 240,
            positions: new Map(
              invalid === 'missing'
                ? []
                : [
                    [
                      'a',
                      {
                        x:
                          invalid === 'negative'
                            ? -1
                            : invalid === 'nonfinite'
                              ? Infinity
                              : invalid === 'overflow'
                                ? 1
                                : 0,
                        y: 0,
                        width: invalid === 'resized' ? 300 : 320,
                        height: 240,
                      },
                    ],
                  ]
            ),
          }),
        })
      ).toThrow(/arranged/);
    }
  );
});
