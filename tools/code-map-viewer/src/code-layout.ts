import dagre from '@dagrejs/dagre';
import { createSemanticZoomModel, type SemanticLayoutOptions, type SemanticLayoutResult } from '@xyflow/react';
import { cardHeight } from './map-model';
import type { CodeMap, MapNode } from './types';

export function codeRole(node: MapNode): string {
  if (node.kind === 'group') return '기능 영역';
  if (node.kind !== 'type')
    return (
      (
        {
          module: '모듈',
          function: '함수',
          operation: '연산',
          decision: '조건',
          loop: '반복',
          value: '값',
          boundary: '외부 경계',
        } as Record<string, string>
      )[node.kind] ?? node.kind
    );
  const source = node.evidence.map((item) => item.excerpt ?? '').join('\n');
  const declaration = source
    .split('\n')
    .find((line) =>
      /^\s*(?:(?:public|internal|private|protected|partial|sealed|abstract|unsafe|readonly|static)\s+)*(?:class|interface|struct|record|enum)\s+/.test(
        line
      )
    );
  if (!declaration) return '타입';
  if (/\binterface\s/.test(declaration)) return '인터페이스';
  if (/\bclass\s/.test(declaration)) return /\babstract\s/.test(declaration) ? '추상 클래스' : '클래스';
  if (/\bstruct\s/.test(declaration)) return '구조체';
  if (/\benum\s/.test(declaration)) return '열거형';
  return '레코드';
}

type Link = { source: string; target: string; weight: number; ids: string[]; inheritance: boolean };
/** Layout constraints are distinct from original edges: UML points to the base,
 * while rank constraints put the base above its derived implementation. */
export function makeCodeLayout(map: CodeMap) {
  const lookup = new Map(map.nodes.map((node) => [node.id, node]));
  const paths = new Map<string, string[]>();
  const path = (id: string) => {
    const cached = paths.get(id);
    if (cached) return cached;
    const value: string[] = [],
      seen = new Set<string>();
    let current: string | undefined = id;
    while (current) {
      if (seen.has(current)) throw new Error('순환하는 포함 계층입니다.');
      seen.add(current);
      value.unshift(current);
      const node = lookup.get(current);
      if (!node) throw new Error('포함 계층의 상위 노드가 없습니다.');
      current = node.parentId ?? undefined;
    }
    paths.set(id, value);
    return value;
  };
  const scopes = new Map<string | null, Link[]>();
  const weights: Record<string, number> = { inheritance: 10000, call: 100, control: 50, ownership: 10, data: 1 };
  for (const edge of map.edges) {
    if (!weights[edge.kind] || edge.confidence !== 'verified') continue;
    const sourcePath = path(edge.source),
      targetPath = path(edge.target);
    let common = 0;
    while (common < sourcePath.length && common < targetPath.length && sourcePath[common] === targetPath[common])
      common++;
    if (common === sourcePath.length || common === targetPath.length) continue;
    const parent = common ? sourcePath[common - 1] : null,
      inheritance = edge.kind === 'inheritance';
    const links = scopes.get(parent) ?? [];
    links.push({
      source: inheritance ? targetPath[common] : sourcePath[common],
      target: inheritance ? sourcePath[common] : targetPath[common],
      weight: weights[edge.kind],
      ids: [edge.id],
      inheritance,
    });
    scopes.set(parent, links);
  }
  const feedbackIds = new Set<string>();
  const arrange: NonNullable<SemanticLayoutOptions['arrange']> = (nodes, context) => {
    const graph = new dagre.graphlib.Graph();
    graph.setGraph({ rankdir: 'TB', ranksep: Math.max(48, context.gap), nodesep: context.gap, marginx: 0, marginy: 0 });
    graph.setDefaultEdgeLabel(() => ({}));
    const roleOrder = (id: string) => {
      const role = codeRole(lookup.get(id)!);
      return role === '인터페이스' ? 0 : role === '추상 클래스' ? 1 : 2;
    };
    const ordered = [...nodes].sort((a, b) => roleOrder(a.id) - roleOrder(b.id));
    for (const node of ordered)
      graph.setNode(node.id, {
        width: node.width ?? context.defaultWidth,
        height: node.height ?? context.defaultHeight,
      });
    const reachable = (from: string, to: string) => {
      const stack = [from],
        visited = new Set<string>();
      while (stack.length) {
        const id = stack.pop()!;
        if (id === to) return true;
        if (visited.has(id)) continue;
        visited.add(id);
        stack.push(...(graph.successors(id) ?? []));
      }
      return false;
    };
    for (const link of [...(scopes.get(context.parentId) ?? [])].sort((a, b) => b.weight - a.weight)) {
      if (reachable(link.target, link.source)) {
        link.ids.forEach((id) => feedbackIds.add(id));
        continue;
      }
      const previous = graph.edge(link.source, link.target);
      graph.setEdge(link.source, link.target, { weight: (previous?.weight ?? 0) + link.weight, minlen: 1 });
    }
    const components = dagre.graphlib.alg.components(graph);
    const blocks = components.map((ids) => {
      const block = new dagre.graphlib.Graph();
      block.setGraph(graph.graph());
      block.setDefaultEdgeLabel(() => ({}));
      for (const id of ids) block.setNode(id, { ...graph.node(id) });
      for (const edge of graph.edges())
        if (block.hasNode(edge.v) && block.hasNode(edge.w)) block.setEdge(edge.v, edge.w, { ...graph.edge(edge) });
      dagre.layout(block);
      const positions = new Map(
        ids.map((id) => {
          const node = block.node(id);
          return [
            id,
            { x: node.x - node.width / 2, y: node.y - node.height / 2, width: node.width, height: node.height },
          ] as const;
        })
      );
      // Normalize floating point noise from Dagre before generic geometry validation.
      const minX = Math.min(...[...positions.values()].map((box) => box.x)),
        minY = Math.min(...[...positions.values()].map((box) => box.y));
      for (const [id, box] of positions) positions.set(id, { ...box, x: box.x - minX, y: box.y - minY });
      return {
        positions,
        width: Math.max(...[...positions.values()].map((box) => box.x + box.width)),
        height: Math.max(...[...positions.values()].map((box) => box.y + box.height)),
      };
    });
    const columns = Math.min(context.columns, blocks.length),
      rows = Math.ceil(blocks.length / columns);
    const widths = Array.from({ length: columns }, (_, col) =>
      Math.max(...blocks.filter((_, i) => i % columns === col).map((block) => block.width))
    );
    const heights = Array.from({ length: rows }, (_, row) =>
      Math.max(...blocks.slice(row * columns, (row + 1) * columns).map((block) => block.height))
    );
    const result: SemanticLayoutResult = {
      positions: new Map(),
      width: widths.reduce((a, b) => a + b, 0) + context.gap * (columns - 1),
      height: heights.reduce((a, b) => a + b, 0) + context.gap * (rows - 1),
    };
    const positions = new Map<string, { x: number; y: number; width: number; height: number }>();
    blocks.forEach((block, index) => {
      const x = widths.slice(0, index % columns).reduce((a, b) => a + b + context.gap, 0),
        y = heights.slice(0, Math.floor(index / columns)).reduce((a, b) => a + b + context.gap, 0);
      for (const [id, box] of block.positions) positions.set(id, { ...box, x: box.x + x, y: box.y + y });
    });
    return { ...result, positions };
  };
  return { arrange, feedbackIds };
}

export function buildCodeModel(map: CodeMap, mode: 'code' | 'inheritance' = 'code') {
  let scope = map;
  if (mode === 'inheritance') {
    const participating = new Set(
      map.edges
        .filter((edge) => edge.kind === 'inheritance' && edge.confidence === 'verified')
        .flatMap((edge) => [edge.source, edge.target])
    );
    const included = new Set(participating);
    let changed = true;
    while (changed) {
      changed = false;
      for (const node of map.nodes)
        if (node.parentId && included.has(node.parentId) && !included.has(node.id)) {
          included.add(node.id);
          changed = true;
        }
    }
    const nodes = map.nodes
      .filter((node) => included.has(node.id))
      .map((node) => ({ ...node, parentId: node.parentId && included.has(node.parentId) ? node.parentId : null }));
    scope = {
      ...map,
      nodes,
      edges: map.edges.filter((edge) => included.has(edge.source) && included.has(edge.target)),
    };
  }
  const layout = makeCodeLayout(
      mode === 'inheritance' ? { ...scope, edges: scope.edges.filter((edge) => edge.kind === 'inheritance') } : scope
    ),
    parents = new Set(scope.nodes.map((node) => node.parentId).filter(Boolean));
  return createSemanticZoomModel(
    scope.nodes.map((item) => ({
      id: item.id,
      parentId: item.parentId,
      width: 320,
      height:
        item.kind === 'function' && parents.has(item.id)
          ? 640
          : ['operation', 'decision', 'loop', 'value'].includes(item.kind)
            ? 160
            : Math.max(260, cardHeight(item, map) + 32),
      data: { item },
    })),
    scope.edges.map((item) => ({
      id: item.id,
      source: item.source,
      target: item.target,
      sourceHandle: item.sourcePort ?? 'out',
      targetHandle: item.targetPort ?? 'in',
      kind: item.kind,
      confidence: item.confidence,
      label: item.label,
      condition: item.condition,
      dataName: item.data?.name,
      data: { item },
    })),
    {
      headerHeight: 48,
      padding: 14,
      rootGap: 90,
      columns: 3,
      arrange:
        mode === 'inheritance'
          ? (nodes, context) =>
              layout.arrange(nodes, { ...context, columns: context.parentId === null ? 1 : context.columns })
          : layout.arrange,
    }
  );
}
