import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  Position,
  MarkerType,
  Handle,
  useSemanticZoom,
  useReactFlow,
  useUpdateNodeInternals,
  useViewportStore,
  SemanticZoomContent,
  type Node,
  type Edge,
  type OnNodesChange,
} from '@xyflow/react';
import initialData from '../example/map.json';
import { parseMap, sourceLabel } from './map-model';
import {
  type CodeMap,
  type Evidence,
  type MapNode,
  type ProjectedEdge,
  type Relation,
  relationNames,
  confidenceNames,
  kindNames,
} from './types';
import { OffscreenConnections } from './offscreen-connections';
import { buildCodeModel as createMapModel, codeRole } from './code-layout';
import './style.css';

type DisplayNode = Node<{ label: React.ReactNode; originalId: string }>;
type DisplayEdge = Edge<Record<string, unknown> & { item: ProjectedEdge }>;
function EvidenceList({ items }: { items: Evidence[] }) {
  return (
    <div className="evidence-list">
      {items.map((item, index) => (
        <details key={`${item.path}:${item.startLine}:${index}`} open={index === 0 && !!item.excerpt}>
          <summary>
            {item.path} : {item.startLine}
            {item.endLine !== item.startLine ? `–${item.endLine}` : ''}
          </summary>
          {item.excerpt ? (
            <>
              <pre>
                {item.excerpt.split('\n').map((line, i) => (
                  <span className="source-line" key={i}>
                    <span className="line-number">{(item.excerptStartLine ?? item.startLine) + i}</span>
                    <code>{line || ' '}</code>
                  </span>
                ))}
              </pre>
              {item.excerptTruncated && <small>근거 범위의 앞부분만 표시합니다.</small>}
            </>
          ) : (
            <p>이 맵에는 코드 발췌가 없습니다.</p>
          )}
        </details>
      ))}
    </div>
  );
}

function GraphWorkspace({ map, onLoad }: { map: CodeMap; onLoad: (data: CodeMap) => void }) {
  const flow = useReactFlow<DisplayNode, DisplayEdge>();
  const updateNodeInternals = useUpdateNodeInternals();
  const graphRef = useRef<HTMLDivElement>(null),
    inputRef = useRef<HTMLInputElement>(null);
  const canvasWidth = useViewportStore((state) => state.width),
    canvasHeight = useViewportStore((state) => state.height);
  const [detailsOpen, setDetailsOpen] = useState(() => window.innerWidth > 1000),
    [showOffscreen, setShowOffscreen] = useState(true);
  const [selected, setSelected] = useState<{ kind: 'node' | 'edge'; id: string } | null>(null);
  const [viewMode, setViewMode] = useState<'code' | 'inheritance'>('code');
  const [filters, setFilters] = useState<Set<Relation>>(new Set(['data', 'control', 'inheritance']));
  const [query, setQuery] = useState(''),
    [error, setError] = useState('');
  const [auto, setAuto] = useState(true),
    [animate, setAnimate] = useState(true),
    [interactive, setInteractive] = useState(true);
  const [offsets, setOffsets] = useState<ReadonlyMap<string, { x: number; y: number }>>(() => new Map());
  const nodesById = useMemo(() => new Map(map.nodes.map((n) => [n.id, n])), [map]);
  const edgesById = useMemo(() => new Map(map.edges.map((e) => [e.id, e])), [map]);
  const baseModel = useMemo(() => createMapModel(map, viewMode), [map, viewMode]);
  const model = useMemo(() => {
    if (!offsets.size) return baseModel;
    const boxes = new Map(baseModel.boxes);
    for (const node of baseModel.nodes) {
      const box = baseModel.boxes.get(node.id)!,
        offset = offsets.get(node.id) ?? { x: 0, y: 0 };
      const originalParent = node.parentId ? baseModel.boxes.get(node.parentId) : undefined;
      const movedParent = node.parentId ? boxes.get(node.parentId) : undefined;
      boxes.set(node.id, {
        ...box,
        x: box.x + offset.x + (movedParent && originalParent ? movedParent.x - originalParent.x : 0),
        y: box.y + offset.y + (movedParent && originalParent ? movedParent.y - originalParent.y : 0),
      });
    }
    const roots = baseModel.roots.map((node) => boxes.get(node.id)!);
    const x = roots.length ? Math.min(...roots.map((box) => box.x)) : 0,
      y = roots.length ? Math.min(...roots.map((box) => box.y)) : 0;
    return {
      ...baseModel,
      boxes,
      bounds: {
        x,
        y,
        width: roots.length ? Math.max(...roots.map((box) => box.x + box.width)) - x : 1,
        height: roots.length ? Math.max(...roots.map((box) => box.y + box.height)) - y : 1,
      },
    };
  }, [baseModel, offsets]);
  const edgeFilter = useCallback((edge: (typeof model.edges)[number]) => filters.has(edge.kind as Relation), [filters]);
  const expandThreshold = Math.min(
    640,
    Math.max(90, Math.min(Math.max(1, canvasWidth - 48), Math.max(1, canvasHeight - 116)) * 0.85)
  );
  const semantic = useSemanticZoom(model, {
    enabled: auto,
    edgeFilter,
    expandThreshold,
    collapseThreshold: expandThreshold * 0.75,
  });
  const viewport = semantic.viewport,
    expanded = semantic.expandedIds;
  const visible = useMemo(
    () => ({
      nodes: semantic.nodes.map((node) => node.data!.item),
      edges: semantic.edges.map(
        (edge) =>
          ({
            ...edge,
            kind: edge.kind as Relation,
            confidence: edge.confidence as ProjectedEdge['confidence'],
            label:
              edge.count === 1
                ? (edge.members[0].label ?? '')
                : `${relationNames[edge.kind as Relation]} ${edge.count}`,
            sourcePort: edge.sourceHandle ?? 'out',
            targetPort: edge.targetHandle ?? 'in',
            labels: edge.members.map((member) => member.label ?? ''),
            aggregated:
              edge.count > 1 || edge.source !== edge.members[0].source || edge.target !== edge.members[0].target,
          }) as ProjectedEdge
      ),
    }),
    [semantic.nodes, semantic.edges]
  );
  const roots = useMemo(() => model.roots.map((node) => node.data!.item), [model]);
  const selectedNode = selected?.kind === 'node' ? nodesById.get(selected.id) : undefined;
  const selectedOriginalEdge = selected?.kind === 'edge' ? edgesById.get(selected.id) : undefined;
  const selectedEdge =
    selected?.kind === 'edge'
      ? (visible.edges.find((edge) => edge.memberIds.includes(selected.id)) ??
        (selectedOriginalEdge
          ? ({
              ...selectedOriginalEdge,
              labels: [selectedOriginalEdge.label],
              aggregated: false,
              memberIds: [selectedOriginalEdge.id],
              count: 1,
              conditions: selectedOriginalEdge.condition ? [selectedOriginalEdge.condition] : [],
              dataNames: selectedOriginalEdge.data ? [selectedOriginalEdge.data.name] : [],
            } as ProjectedEdge)
          : undefined))
      : undefined;
  const selectedRepresentative = selected?.kind === 'node' ? semantic.representatives.get(selected.id) : undefined;

  const fitBox = useCallback(
    (box: { x: number; y: number; width: number; height: number }, open = false) => {
      const host = graphRef.current;
      if (!host || !host.clientWidth) return Promise.resolve(false);
      const padding = 24,
        bottom = 100;
      const width = Math.max(1, host.clientWidth - padding * 2),
        height = Math.max(1, host.clientHeight - bottom - padding * 2);
      let zoom = Math.min(width / box.width, height / box.height);
      zoom = Math.max(semantic.zoomRange.minZoom, Math.min(semantic.zoomRange.maxZoom, zoom));
      return flow.setViewport(
        {
          x: padding + (width - box.width * zoom) / 2 - box.x * zoom,
          y: padding + (height - box.height * zoom) / 2 - box.y * zoom,
          zoom,
        },
        { duration: 220 }
      );
    },
    [flow, semantic.zoomRange.minZoom, semantic.zoomRange.maxZoom]
  );
  const overview = useCallback(() => {
    setSelected(null);
    setQuery('');
    setAuto(true);
    void fitBox(model.bounds);
  }, [fitBox, model]);
  const focus = useCallback(
    (id: string, openSelf = true) => {
      const box = model.boxes.get(id);
      if (!box) return;
      setAuto(true);
      setSelected({ kind: 'node', id });
      setQuery('');
      void fitBox(box, openSelf && !!model.children.get(id)?.length);
    },
    [fitBox, model]
  );
  const collapse = useCallback(
    (id: string) => {
      const box = model.boxes.get(id);
      if (!box) return;
      const host = graphRef.current;
      if (!host) return;
      const zoom = (expandThreshold * 0.68) / Math.max(box.width, box.height);
      setAuto(true);
      void flow.setViewport(
        {
          x: host.clientWidth / 2 - (box.x + box.width / 2) * zoom,
          y: host.clientHeight / 2 - (box.y + box.height / 2) * zoom,
          zoom,
        },
        { duration: 220 }
      );
    },
    [model, flow, expandThreshold]
  );
  const previousSize = useRef({ width: 0, height: 0 });
  useEffect(() => {
    if (!canvasWidth || !canvasHeight) return;
    if (previousSize.current.width === canvasWidth && previousSize.current.height === canvasHeight) return;
    previousSize.current = { width: canvasWidth, height: canvasHeight };
    const box = selected?.kind === 'node' ? model.boxes.get(selected.id) : undefined;
    const frame = requestAnimationFrame(() => void fitBox(box ?? model.bounds));
    return () => cancelAnimationFrame(frame);
  }, [canvasWidth, canvasHeight, selected, model, fitBox]);
  const previousModel = useRef(baseModel);
  useEffect(() => {
    if (previousModel.current === baseModel) return;
    previousModel.current = baseModel;
    void fitBox(baseModel.bounds);
  }, [baseModel, fitBox]);
  const changeView = (mode: 'code' | 'inheritance') => {
    setViewMode(mode);
    setSelected(null);
    setQuery('');
    setOffsets(new Map());
    setAuto(true);
    setFilters(new Set(mode === 'inheritance' ? ['inheritance'] : ['data', 'control', 'inheritance']));
  };
  const rfNodes = useMemo<DisplayNode[]>(
    () =>
      visible.nodes.map((item) => {
        const box = model.boxes.get(item.id)!;
        const parent = item.parentId ? model.boxes.get(item.parentId) : undefined;
        const open = expanded.has(item.id),
          size = 12 / (box.scale * viewport.zoom);
        return {
          id: item.id,
          type: 'default',
          className: 'semantic-node',
          position: { x: box.x - (parent?.x ?? 0), y: box.y - (parent?.y ?? 0) },
          parentId: item.parentId ?? undefined,
          width: box.width,
          height: box.height,
          initialWidth: box.width,
          initialHeight: box.height,
          data: {
            originalId: item.id,
            label: (
              <SemanticZoomContent
                scale={box.scale}
                width={box.contentWidth}
                height={box.contentHeight}
                data-semantic-node-id={item.id}
                data-expanded={open}
                data-semantic-depth={box.depth}
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  display: 'flex',
                  alignItems: open ? 'flex-start' : 'center',
                  justifyContent: open ? 'flex-start' : 'center',
                  padding: open ? '10px 14px' : '10px',
                  fontSize: size,
                  textAlign: open ? 'left' : 'center',
                  overflow: 'hidden',
                  pointerEvents: 'none',
                }}
              >
                <Handle
                  type="source"
                  id="flow-out"
                  position={Position.Bottom}
                  isConnectable={false}
                  style={{ transform: `translate(-50%,50%) scale(${1 / (box.scale * viewport.zoom)})` }}
                />
                <Handle
                  type="target"
                  id="flow-in"
                  position={Position.Top}
                  isConnectable={false}
                  style={{ transform: `translate(-50%,-50%) scale(${1 / (box.scale * viewport.zoom)})` }}
                />
                <Handle
                  type="source"
                  id="inheritance-out"
                  position={Position.Top}
                  isConnectable={false}
                  style={{ transform: `translate(-50%,-50%) scale(${1 / (box.scale * viewport.zoom)})` }}
                />
                <Handle
                  type="target"
                  id="inheritance-in"
                  position={Position.Bottom}
                  isConnectable={false}
                  style={{ transform: `translate(-50%,50%) scale(${1 / (box.scale * viewport.zoom)})` }}
                />
                <span style={{ maxWidth: '100%', overflowWrap: 'anywhere', lineHeight: 1.4 }}>
                  {['group', 'module', 'type', 'function'].includes(item.kind) && (
                    <small className="code-role">{codeRole(item)}</small>
                  )}
                  {item.label}
                </span>
              </SemanticZoomContent>
            ),
          },
          connectable: false,
          deletable: false,
          selected: selectedRepresentative === item.id,
          sourcePosition: Position.Bottom,
          targetPosition: Position.Top,
          zIndex: box.depth * 10,
          style: {
            width: box.width,
            height: box.height,
            padding: 0,
            borderWidth: 0,
            borderRadius: 8 / viewport.zoom,
            boxShadow: 'none',
            '--semantic-screen-scale': 1 / viewport.zoom,
            '--semantic-screen-width': `${box.width * viewport.zoom}px`,
            '--semantic-screen-height': `${box.height * viewport.zoom}px`,
          } as React.CSSProperties,
        };
      }),
    [visible.nodes, model, expanded, selectedRepresentative, viewport.zoom, viewMode]
  );
  const onNodesChange = useCallback<OnNodesChange<DisplayNode>>(
    (changes) => {
      const updated = changes.applyTo(rfNodes);
      const moves = updated.filter(
        (node, index) =>
          node.position.x !== rfNodes[index]?.position.x || node.position.y !== rfNodes[index]?.position.y
      );
      if (!moves.length) return;
      setOffsets((previous) => {
        const next = new Map(previous);
        for (const node of moves) {
          const box = baseModel.boxes.get(node.id)!;
          const parent = node.parentId ? baseModel.boxes.get(node.parentId) : undefined;
          let { x, y } = node.position;
          if (parent) {
            const pad = baseModel.options.padding * parent.scale;
            x = Math.max(pad, Math.min(parent.width - pad - box.width, x));
            y = Math.max(
              (baseModel.options.headerHeight + baseModel.options.padding) * parent.scale,
              Math.min(parent.height - pad - box.height, y)
            );
          }
          next.set(node.id, { x: x - (box.x - (parent?.x ?? 0)), y: y - (box.y - (parent?.y ?? 0)) });
        }
        return next;
      });
    },
    [rfNodes, baseModel]
  );
  const resetLayout = useCallback(() => {
    setOffsets(new Map());
    void fitBox(baseModel.bounds);
  }, [baseModel, fitBox]);
  useLayoutEffect(() => {
    updateNodeInternals(visible.nodes.map((node) => node.id));
  }, [visible.nodes, viewport.zoom, updateNodeInternals]);
  const rfEdges = useMemo<DisplayEdge[]>(
    () =>
      visible.edges.map((item) => {
        const source = model.boxes.get(item.source)!,
          target = model.boxes.get(item.target)!;
        // Bound dash count on relations whose far endpoint is millions of screen pixels away.
        const distance = Math.hypot(
          target.x + target.width / 2 - source.x - source.width / 2,
          target.y + target.height / 2 - source.y - source.height / 2
        );
        const dash = Math.max(5 / viewport.zoom, distance / 1000);
        const centered = (box: typeof source) => {
          const x = (box.x + box.width / 2) * viewport.zoom + viewport.x,
            y = (box.y + box.height / 2) * viewport.zoom + viewport.y;
          return x >= 0 && x <= canvasWidth && y >= 0 && y <= canvasHeight;
        };
        const showLabel = item.kind !== 'inheritance' && centered(source) && centered(target);
        return {
          id: item.id,
          source: item.source,
          target: item.target,
          type: item.kind === 'inheritance' || item.kind === 'control' ? 'smoothstep' : 'default',
          sourceHandle: item.kind === 'inheritance' ? 'inheritance-out' : 'flow-out',
          targetHandle: item.kind === 'inheritance' ? 'inheritance-in' : 'flow-in',
          data: { item },
          animated: animate && ['data', 'call', 'control'].includes(item.kind),
          label: showLabel
            ? `${item.confidence === 'inferred' ? '[추정] ' : item.confidence === 'unresolved' ? '[미해결] ' : ''}${item.count > 1 ? `${relationNames[item.kind]} ${item.count}` : item.label}`
            : undefined,
          style: {
            strokeWidth: semantic.edgeMetrics.strokeWidth,
            stroke: item.kind === 'inheritance' ? '#c6a7f5' : undefined,
            strokeDasharray: animate && ['data', 'call', 'control'].includes(item.kind) ? `${dash}` : undefined,
            animationDuration: `${0.5 * viewport.zoom}s`,
          },
          labelScale: 1 / viewport.zoom,
          labelStyle: { fontSize: 12 },
          labelBgPadding: [4, 2],
          labelBgBorderRadius: 2,
          interactionWidth: semantic.edgeMetrics.interactionWidth,
          pathOptions:
            item.kind === 'inheritance' || item.kind === 'control'
              ? { offset: semantic.edgeMetrics.stepOffset, borderRadius: semantic.edgeMetrics.cornerRadius }
              : { curvature: semantic.edgeMetrics.bezierCurvature },
          markerEnd:
            item.kind === 'inheritance'
              ? 'code-inheritance'
              : {
                  type: MarkerType.ArrowClosed,
                  markerUnits: 'userSpaceOnUse',
                  width: semantic.edgeMetrics.markerSize,
                  height: semantic.edgeMetrics.markerSize,
                },
          selected: selected?.kind === 'edge' && item.memberIds.includes(selected.id),
          reconnectable: false,
          deletable: false,
        };
      }),
    [
      visible.edges,
      model,
      selected,
      semantic.edgeMetrics,
      animate,
      viewport.zoom,
      viewport.x,
      viewport.y,
      canvasWidth,
      canvasHeight,
    ]
  );
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    const rank = (node: MapNode) => {
      const label = node.label.toLowerCase(),
        symbol = (node.symbol || '').toLowerCase();
      const method = label.split('(')[0].split('.').at(-1);
      return label === needle || method === needle
        ? 0
        : label.startsWith(needle)
          ? 1
          : label.includes(needle)
            ? 2
            : symbol.includes(needle)
              ? 3
              : node.summary.toLowerCase().includes(needle)
                ? 4
                : 99;
    };
    return model.nodes
      .map((node) => node.data!.item)
      .map((node, index) => ({ node, index, rank: rank(node) }))
      .filter((item) => item.rank < 99)
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
      .slice(0, 10)
      .map((item) => item.node);
  }, [query, model]);
  const loadFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      if (file.size > 30 * 1024 * 1024) throw new Error('30MB 이하의 맵 파일을 선택해 주세요.');
      onLoad(parseMap(JSON.parse(await file.text())));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '맵 로드 오류');
    }
    event.target.value = '';
  };

  return (
    <main className="workspace">
      <section className="graph-area" aria-label="코드 흐름 맵" data-semantic-expanded={expanded.size}>
        <header className="tools-panel" aria-label="맵 도구">
          <div className="tool-row">
            <label>
              보기{' '}
              <select
                aria-label="맵 보기"
                value={viewMode}
                onChange={(event) => changeView(event.target.value as 'code' | 'inheritance')}
              >
                <option value="code">코드 계층</option>
                <option value="inheritance">상속 구조</option>
              </select>
            </label>
            <input
              aria-label="심벌 또는 기능 검색"
              placeholder="클래스·함수 검색"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <button onClick={() => inputRef.current?.click()}>맵 파일 열기</button>
            <button onClick={overview}>전체 보기</button>
            <button onClick={resetLayout} disabled={!offsets.size}>
              배치 초기화
            </button>
            <button aria-expanded={detailsOpen} onClick={() => setDetailsOpen((value) => !value)}>
              {detailsOpen ? '상세 닫기' : '상세 열기'}
            </button>
          </div>
          {!!query && (
            <div className="search-results">
              {matches.length ? (
                matches.map((node) => (
                  <button key={node.id} onClick={() => focus(node.id, !!model.children.get(node.id)?.length)}>
                    {node.label}
                  </button>
                ))
              ) : (
                <p>일치하는 심벌이 없습니다.</p>
              )}
            </div>
          )}
          <div className="filter-row">
            {(Object.keys(relationNames) as Relation[]).map((kind) => (
              <label key={kind}>
                <input
                  type="checkbox"
                  checked={filters.has(kind)}
                  onChange={() =>
                    setFilters((previous) => {
                      const next = new Set(previous);
                      if (next.has(kind)) next.delete(kind);
                      else next.add(kind);
                      return next;
                    })
                  }
                />
                {relationNames[kind]} {map.edges.filter((edge) => edge.kind === kind).length}
              </label>
            ))}
          </div>
          <label>
            <input type="checkbox" checked={auto} onChange={(event) => setAuto(event.target.checked)} />
            확대하면 내부 표시 · 축소하면 요약
          </label>
          <label title="정적 코드 관계의 방향 표시이며 실제 실행 상태는 아닙니다.">
            <input type="checkbox" checked={animate} onChange={(event) => setAnimate(event.target.checked)} />
            흐름 애니메이션
          </label>
          <label>
            <input
              type="checkbox"
              checked={showOffscreen}
              onChange={(event) => setShowOffscreen(event.target.checked)}
            />
            화면 밖 연결
          </label>
          <span
            className="layout-key"
            title="배치가 호출의 시간 순서를 뜻하지는 않습니다. 되돌아오는 데이터와 콜백은 원래 방향의 연결선으로 표시합니다."
          >
            {viewMode === 'inheritance'
              ? '확인된 상속·구현 관계 · 빈 삼각형은 기반 타입 방향'
              : '위: 계약·기반 타입 / 아래: 구현·하위 호출 · 박스 안: 포함 계층'}
          </span>
          <output className="status-readout">
            {visible.nodes.length}개 박스 · {visible.edges.length}개 연결 · {Math.round(viewport.zoom * 100)}%
          </output>
          {error && (
            <p role="alert">
              {error}
              <button onClick={() => setError('')}>닫기</button>
            </p>
          )}
          <input ref={inputRef} type="file" accept=".json,application/json" hidden onChange={loadFile} />
        </header>
        <div className="canvas-frame" ref={graphRef}>
          <ReactFlow<DisplayNode, DisplayEdge>
            nodes={rfNodes}
            edges={rfEdges}
            forceColorMode="dark"
            nodesDraggable={interactive}
            nodesConnectable={false}
            onNodesChange={onNodesChange}
            onNodeDragStart={(_, node) => setSelected({ kind: 'node', id: node.id })}
            edgesReconnectable={false}
            deleteKeyCode={null}
            elevateNodesOnSelect={false}
            onlyRenderVisibleElements
            elementsSelectable={interactive}
            panOnDrag
            zoomOnScroll
            zoomOnPinch
            zoomOnDoubleClick={false}
            minZoom={semantic.zoomRange.minZoom}
            maxZoom={semantic.zoomRange.maxZoom}
            onNodeClick={(_, node) => setSelected({ kind: 'node', id: node.data.originalId })}
            onNodeDoubleClick={(_, node) => focus(node.data.originalId)}
            onEdgeClick={(_, edge) => setSelected({ kind: 'edge', id: edge.data!.item.memberIds[0] })}
            onPaneClick={() => setSelected(null)}
          >
            <svg className="diagram-defs" aria-hidden="true">
              <defs>
                <marker
                  id="code-inheritance"
                  markerWidth={semantic.edgeMetrics.markerSize}
                  markerHeight={semantic.edgeMetrics.markerSize}
                  viewBox="0 0 12 12"
                  refX="11"
                  refY="6"
                  orient="auto"
                  markerUnits="userSpaceOnUse"
                >
                  <path
                    d="M1 1 L11 6 L1 11 Z"
                    fill="var(--xy-background-color-default)"
                    stroke="#c6a7f5"
                    strokeWidth="1"
                  />
                </marker>
              </defs>
            </svg>
            <Background />
            <Controls orientation="horizontal" onFitView={overview} onInteractiveChange={setInteractive} />
            <MiniMap
              pannable
              zoomable
              style={{ width: canvasWidth < 480 ? 100 : 132, height: canvasWidth < 480 ? 64 : 88 }}
            />
          </ReactFlow>
          {showOffscreen && (
            <OffscreenConnections
              nodes={visible.nodes}
              edges={visible.edges}
              boxes={model.boxes}
              viewport={viewport}
              width={canvasWidth}
              height={canvasHeight}
              onNavigate={(id) => focus(id, false)}
            />
          )}
        </div>
      </section>
      <aside className={`detail-panel${detailsOpen ? ' open' : ''}`} aria-label="선택 상세">
        <div className="detail-heading">
          <h1>코드 흐름 맵</h1>
          <button onClick={() => setDetailsOpen(false)} aria-label="선택 상세 닫기">
            닫기
          </button>
        </div>
        <p>박스 드래그 · 더블클릭으로 내부 보기 · 휠로 확대</p>
        {selectedNode ? (
          <>
            <h2>{selectedNode.label}</h2>
            <p>{selectedNode.summary}</p>
            <p>
              {kindNames[selectedNode.kind]} · {confidenceNames[selectedNode.confidence]}
            </p>
            {selectedNode.reason && <p>{selectedNode.reason}</p>}
            {selectedNode.symbol && <pre>{selectedNode.symbol}</pre>}
            {!!model.children.get(selectedNode.id)?.length && (
              <div className="tool-row">
                <button onClick={() => focus(selectedNode.id)}>펼쳐서 보기</button>
                {expanded.has(selectedNode.id) && <button onClick={() => collapse(selectedNode.id)}>접기</button>}
              </div>
            )}
            {!!selectedNode.inputs?.length && (
              <>
                <h3>입력</h3>
                <ul>
                  {selectedNode.inputs.map((item, i) => (
                    <li key={i}>
                      <code>{item.name}</code> {item.type} {item.description}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {!!selectedNode.outputs?.length && (
              <>
                <h3>출력</h3>
                <ul>
                  {selectedNode.outputs.map((item, i) => (
                    <li key={i}>
                      <code>{item.name}</code> {item.type} {item.description}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {!!selectedNode.stateReads?.length && (
              <>
                <h3>읽는 상태</h3>
                <p>{selectedNode.stateReads.join(' · ')}</p>
              </>
            )}
            {!!selectedNode.stateWrites?.length && (
              <>
                <h3>변경하는 상태</h3>
                <p>{selectedNode.stateWrites.join(' · ')}</p>
              </>
            )}
            <h3>코드 근거</h3>
            <EvidenceList items={selectedNode.evidence} />
            <h3>연결된 관계</h3>
            {map.edges
              .filter((edge) => edge.source === selectedNode.id || edge.target === selectedNode.id)
              .map((edge) => (
                <p key={edge.id}>
                  {relationNames[edge.kind]}: {edge.label}
                  <br />
                  <small>{sourceLabel(edge, map)}</small>
                </p>
              ))}
          </>
        ) : selectedEdge ? (
          <>
            <h2>{selectedEdge.label}</h2>
            <p>
              {nodesById.get(selectedEdge.source)?.label} → {nodesById.get(selectedEdge.target)?.label}
            </p>
            <p>
              {relationNames[selectedEdge.kind]} · {confidenceNames[selectedEdge.confidence]}
            </p>
            <h3>원본 관계와 코드 근거</h3>
            {selectedEdge.memberIds.map((id) => {
              const edge = edgesById.get(id)!;
              return (
                <section key={id}>
                  <h4>{edge.label}</h4>
                  <p>{sourceLabel(edge, map)}</p>
                  {edge.condition && (
                    <p>
                      조건: <code>{edge.condition}</code>
                    </p>
                  )}
                  {edge.data && (
                    <p>
                      전달 데이터: <code>{edge.data.name}</code>
                      {edge.data.type && (
                        <>
                          {' '}
                          · <code>{edge.data.type}</code>
                        </>
                      )}
                    </p>
                  )}
                  {edge.reason && <p>{edge.reason}</p>}
                  <EvidenceList items={edge.evidence} />
                </section>
              );
            })}
          </>
        ) : (
          <>
            <h2>{map.title}</h2>
            <p>
              박스를 끌어 배치를 정리하고, 선택하면 코드 근거를 확인하세요. 더블클릭하거나 휠로 확대하면 내부 구조가
              드러납니다.
            </p>
            <p>
              <small>움직이는 점선은 코드 관계의 방향을 표시합니다. 실제 실행 상태를 나타내지는 않습니다.</small>
            </p>
            <p>
              원본 {map.nodes.length}개 박스 · {map.edges.length}개 관계 · {map.sources.length}개 파일
            </p>
            <h3>{viewMode === 'inheritance' ? '타입 바로 보기' : '영역 바로 보기'}</h3>
            <div className="area-list">
              {viewMode === 'inheritance' && !roots.length && <p>확인된 상속 관계가 없습니다.</p>}
              {roots.map((node) => (
                <button key={node.id} onClick={() => focus(node.id)}>
                  {node.label}
                </button>
              ))}
            </div>
          </>
        )}
        <details className="scope-detail">
          <summary>분석 범위·확인 한계</summary>
          <p>
            정적 코드 분석입니다.{map.snapshot.dirty ? ' 작업 중인 변경을 포함합니다.' : ''} 실제 실행 기록이 아닙니다.
          </p>
          <h3>진입점</h3>
          <ul>
            {map.scope.entrypoints.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
          <h3>포함 범위</h3>
          <ul>
            {map.scope.included.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
          <h3>제외 범위</h3>
          <ul>
            {map.scope.excluded.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
          <h3>확인 한계</h3>
          <ul>
            {map.scope.limitations.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
          {map.unknowns.map((item) => (
            <section key={item.id}>
              <p>{item.reason}</p>
              <EvidenceList items={item.evidence} />
            </section>
          ))}
          <p>
            기준 커밋: <code>{map.snapshot.revision ?? '없음'}</code>
          </p>
          <p>분석 시각: {map.snapshot.analyzedAt}</p>
        </details>
        <p>
          <small>로컬 파일 · React Flow MIT 라이선스</small>
        </p>
      </aside>
    </main>
  );
}

function App() {
  const [map, setMap] = useState<CodeMap | null>(null),
    [error, setError] = useState(''),
    [version, setVersion] = useState(0);
  const loadMap = useCallback((next: CodeMap) => {
    createMapModel(next);
    setMap(next);
    setVersion((value) => value + 1);
  }, []);
  useEffect(() => {
    try {
      if (initialData) loadMap(parseMap(initialData));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '맵 로드 오류');
    }
  }, [loadMap]);
  if (!map)
    return (
      <main className="empty-state">
        <h1>코드 흐름 맵 열기</h1>
        {error && <p role="alert">{error}</p>}
        <input
          type="file"
          accept=".json,application/json"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            try {
              loadMap(parseMap(JSON.parse(await file.text())));
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : '파일 로드 오류');
            }
          }}
        />
      </main>
    );
  return (
    <ReactFlowProvider key={version}>
      <GraphWorkspace map={map} onLoad={loadMap} />
    </ReactFlowProvider>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
