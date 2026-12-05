import type { CodeMap, MapNode, MapEdge } from './types';

const nodeKinds = new Set([
  'group',
  'module',
  'type',
  'function',
  'operation',
  'decision',
  'loop',
  'value',
  'boundary',
]);
const edgeKinds = new Set(['data', 'call', 'reference', 'control', 'inheritance', 'ownership']);
const confidences = new Set(['verified', 'inferred', 'unresolved']);
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function parseMap(value: unknown): CodeMap {
  const fail = (message: string): never => {
    throw new Error(message);
  };
  if (!object(value)) return fail('맵은 JSON 객체여야 합니다.');
  if (value.schemaVersion !== 1) return fail('지원하는 맵 버전은 schemaVersion 1입니다.');
  if (!text(value.title)) return fail('맵 제목이 없습니다.');
  if (
    !object(value.snapshot) ||
    !(value.snapshot.revision === null || text(value.snapshot.revision)) ||
    typeof value.snapshot.dirty !== 'boolean' ||
    !text(value.snapshot.analyzedAt) ||
    !Number.isFinite(Date.parse(value.snapshot.analyzedAt))
  )
    return fail('분석 스냅샷 정보가 올바르지 않습니다.');
  if (
    !object(value.scope) ||
    ['entrypoints', 'included', 'excluded', 'limitations'].some(
      (key) => !strings((value.scope as Record<string, unknown>)[key])
    )
  )
    return fail('분석 범위에는 entrypoints, included, excluded, limitations 배열이 필요합니다.');
  if (!Array.isArray(value.sources) || !value.sources.length) return fail('분석한 소스 목록이 없습니다.');
  const paths = new Set<string>();
  const validPath = (path: unknown): path is string =>
    text(path) &&
    !path.startsWith('/') &&
    !path.includes('\\') &&
    !path.includes(':') &&
    path.split('/').every((part) => part !== '.' && part !== '..' && !!part);
  for (const source of value.sources) {
    if (!object(source) || !validPath(source.path) || !text(source.sha256) || !/^[a-f0-9]{64}$/.test(source.sha256))
      return fail('소스 경로 또는 SHA-256 정보가 올바르지 않습니다.');
    if (paths.has(source.path)) return fail(`소스 경로 중복: ${source.path}`);
    paths.add(source.path);
  }
  const evidence = (items: unknown) => {
    if (!Array.isArray(items) || !items.length) return false;
    return items.every(
      (item) =>
        object(item) &&
        validPath(item.path) &&
        paths.has(item.path) &&
        Number.isInteger(item.startLine) &&
        Number.isInteger(item.endLine) &&
        Number(item.startLine) >= 1 &&
        Number(item.endLine) >= Number(item.startLine) &&
        (item.excerpt === undefined || typeof item.excerpt === 'string') &&
        (item.excerptStartLine === undefined ||
          (Number.isInteger(item.excerptStartLine) && Number(item.excerptStartLine) >= 1)) &&
        (item.excerptTruncated === undefined || typeof item.excerptTruncated === 'boolean')
    );
  };
  const confidence = (item: Record<string, unknown>) =>
    text(item.confidence) && confidences.has(item.confidence) && (item.confidence === 'verified' || text(item.reason));
  if (!Array.isArray(value.nodes) || !value.nodes.length) return fail('노드 목록이 비어 있습니다.');
  const nodes = new Map<string, MapNode>();
  for (const node of value.nodes) {
    if (
      !object(node) ||
      !text(node.id) ||
      !text(node.kind) ||
      !nodeKinds.has(node.kind) ||
      !text(node.label) ||
      !text(node.summary) ||
      !(node.parentId === null || text(node.parentId)) ||
      !Number.isInteger(node.detailLevel) ||
      Number(node.detailLevel) < 0 ||
      Number(node.detailLevel) > 4 ||
      !confidence(node) ||
      !evidence(node.evidence)
    )
      return fail('노드의 ID·유형·포함 관계·근거·확실성 정보가 올바르지 않습니다.');
    if (nodes.has(node.id)) return fail(`노드 ID 중복: ${node.id}`);
    if (
      node.layout !== undefined &&
      (!object(node.layout) ||
        !['x', 'y', 'width', 'height'].every((key) => finite((node.layout as Record<string, unknown>)[key])) ||
        Number(node.layout.width) <= 0 ||
        Number(node.layout.height) <= 0)
    )
      return fail(`잘못된 노드 배치: ${node.id}`);
    for (const key of ['inputs', 'outputs']) {
      const io = node[key];
      if (
        io !== undefined &&
        (!Array.isArray(io) ||
          !io.every(
            (item) => object(item) && text(item.name) && (item.type === undefined || typeof item.type === 'string')
          ))
      )
        return fail(`잘못된 입출력 목록: ${node.id}`);
    }
    for (const key of ['stateReads', 'stateWrites'])
      if (node[key] !== undefined && !strings(node[key])) return fail(`잘못된 상태 목록: ${node.id}`);
    if (
      node.ports !== undefined &&
      (!Array.isArray(node.ports) ||
        !node.ports.every(
          (port) => object(port) && text(port.id) && text(port.label) && ['in', 'out'].includes(String(port.direction))
        ))
    )
      return fail(`잘못된 포트 목록: ${node.id}`);
    if (
      Array.isArray(node.ports) &&
      new Set(node.ports.map((port) => (port as Record<string, unknown>).id)).size !== node.ports.length
    )
      return fail(`포트 ID 중복: ${node.id}`);
    nodes.set(node.id, node as unknown as MapNode);
  }
  const complete = new Set<string>();
  for (const node of nodes.values()) {
    if (
      node.parentId !== null &&
      (!nodes.has(node.parentId) || nodes.get(node.parentId)!.detailLevel > node.detailLevel)
    )
      return fail(`부모 노드 또는 상세 수준 오류: ${node.id}`);
    const visited = new Set<string>();
    let current: MapNode | undefined = node;
    while (current && !complete.has(current.id)) {
      if (visited.has(current.id)) return fail(`포함 계층이 순환합니다: ${node.id}`);
      visited.add(current.id);
      current = current.parentId === null ? undefined : nodes.get(current.parentId);
    }
    visited.forEach((id) => complete.add(id));
  }
  if (!Array.isArray(value.edges)) return fail('연결 목록은 배열이어야 합니다.');
  const edgeIds = new Set<string>();
  for (const edge of value.edges) {
    if (
      !object(edge) ||
      !text(edge.id) ||
      !text(edge.source) ||
      !text(edge.target) ||
      !nodes.has(edge.source) ||
      !nodes.has(edge.target) ||
      !text(edge.kind) ||
      !edgeKinds.has(edge.kind) ||
      !text(edge.label) ||
      !confidence(edge) ||
      !evidence(edge.evidence)
    )
      return fail('연결의 끝점·유형·근거가 올바르지 않습니다.');
    if (edgeIds.has(edge.id)) return fail(`연결 ID 중복: ${edge.id}`);
    edgeIds.add(edge.id);
    if (edge.kind === 'data' && (!object(edge.data) || !text(edge.data.name)))
      return fail(`전달 데이터 이름 누락: ${edge.id}`);
    if (edge.condition !== undefined && !text(edge.condition)) return fail(`잘못된 분기 조건: ${edge.id}`);
    for (const [key, direction, end] of [
      ['sourcePort', 'out', 'source'],
      ['targetPort', 'in', 'target'],
    ] as const) {
      if (
        edge[key] !== undefined &&
        (!text(edge[key]) ||
          !nodes.get(edge[end] as string)?.ports?.some((p) => p.id === edge[key] && p.direction === direction))
      )
        return fail(`연결 포트 오류: ${edge.id}`);
    }
  }
  if (!Array.isArray(value.unknowns)) return fail('미해결 항목 목록이 필요합니다.');
  const unknownIds = new Set<string>();
  for (const item of value.unknowns) {
    if (!object(item) || !text(item.id) || unknownIds.has(item.id) || !text(item.reason) || !evidence(item.evidence))
      return fail('미해결 항목의 ID·이유·근거 오류입니다.');
    unknownIds.add(item.id);
    if (item.nodeIds !== undefined && (!strings(item.nodeIds) || !item.nodeIds.every((id) => nodes.has(id))))
      return fail('미해결 항목이 없는 노드를 참조합니다.');
    if (item.edgeIds !== undefined && (!strings(item.edgeIds) || !item.edgeIds.every((id) => edgeIds.has(id))))
      return fail('미해결 항목이 없는 연결을 참조합니다.');
  }
  return value as unknown as CodeMap;
}

export function cardHeight(node: MapNode, map: CodeMap) {
  const io = !!node.inputs?.length || !!node.outputs?.length;
  const state = !!node.stateReads?.length || !!node.stateWrites?.length;
  const conditions = map.edges.some((edge) => edge.source === node.id && !!edge.condition);
  return 190 + (io ? 36 : 0) + (state ? 22 : 0) + (conditions ? 24 : 0) + (node.ports?.length || 0) * 22;
}

export function sourceLabel(edge: MapEdge, map: CodeMap) {
  return `${map.nodes.find((n) => n.id === edge.source)?.label || edge.source} → ${map.nodes.find((n) => n.id === edge.target)?.label || edge.target}`;
}
