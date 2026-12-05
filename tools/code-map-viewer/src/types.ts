export type Confidence = 'verified' | 'inferred' | 'unresolved';
export type Relation = 'data' | 'call' | 'reference' | 'control' | 'inheritance' | 'ownership';
export type Evidence = {
  path: string;
  startLine: number;
  endLine: number;
  excerpt?: string;
  excerptStartLine?: number;
  excerptTruncated?: boolean;
};
export type MapNode = {
  id: string;
  kind: string;
  label: string;
  summary: string;
  parentId: string | null;
  detailLevel: number;
  confidence: Confidence;
  reason?: string;
  evidence: Evidence[];
  symbol?: string;
  inputs?: { name: string; type?: string; description?: string }[];
  outputs?: { name: string; type?: string; description?: string }[];
  stateReads?: string[];
  stateWrites?: string[];
  ports?: { id: string; direction: 'in' | 'out'; label: string }[];
  layout?: { x: number; y: number; width: number; height: number };
};
export type MapEdge = {
  id: string;
  source: string;
  target: string;
  kind: Relation;
  label: string;
  confidence: Confidence;
  reason?: string;
  evidence: Evidence[];
  data?: { name: string; type?: string };
  condition?: string;
  sourcePort?: string;
  targetPort?: string;
};
export type CodeMap = {
  schemaVersion: 1;
  title: string;
  snapshot: { revision: string | null; dirty: boolean; analyzedAt: string };
  scope: { entrypoints: string[]; included: string[]; excluded: string[]; limitations: string[] };
  sources: { path: string; sha256: string }[];
  nodes: MapNode[];
  edges: MapEdge[];
  unknowns: { id: string; reason: string; evidence: Evidence[]; nodeIds?: string[]; edgeIds?: string[] }[];
};
export type ProjectedEdge = {
  id: string;
  source: string;
  target: string;
  kind: Relation;
  confidence: Confidence;
  sourcePort: string | null;
  targetPort: string | null;
  memberIds: string[];
  labels: string[];
  conditions: string[];
  dataNames: string[];
  aggregated: boolean;
  count: number;
  label: string;
};
export const relationNames: Record<Relation, string> = {
  data: '데이터',
  call: '호출',
  reference: '참조',
  control: '제어',
  inheritance: '상속',
  ownership: '소유',
};
export const confidenceNames: Record<Confidence, string> = {
  verified: '코드 근거 확인',
  inferred: '문맥상 추정',
  unresolved: '미해결',
};
export const kindNames: Record<string, string> = {
  group: '기능',
  module: '모듈',
  type: '타입',
  function: '함수',
  operation: '연산',
  decision: '조건',
  loop: '반복',
  value: '값',
  boundary: '외부 경계',
};
