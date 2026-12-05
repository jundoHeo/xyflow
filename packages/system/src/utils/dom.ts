import type { Transform, XYPosition, SnapGrid, Dimensions, Position, HandleBounds } from '../types';
import { isMouseEvent } from './events';
import { snapPosition, pointToRendererPoint } from './general';

export type GetPointerPositionParams = {
  transform: Transform;
  snapGrid?: SnapGrid;
  snapToGrid?: boolean;
  containerBounds: DOMRect | null;
};

export function getPointerPosition(
  event: MouseEvent | TouchEvent,
  { snapGrid = [0, 0], snapToGrid = false, transform, containerBounds }: GetPointerPositionParams
): XYPosition & { xSnapped: number; ySnapped: number } {
  const { x, y } = getEventPosition(event);
  const pointerPos = pointToRendererPoint(
    { x: x - (containerBounds?.left ?? 0), y: y - (containerBounds?.top ?? 0) },
    transform
  );
  const { x: xSnapped, y: ySnapped } = snapToGrid ? snapPosition(pointerPos, snapGrid) : pointerPos;

  // we need the snapped position in order to be able to skip unnecessary drag events
  return {
    xSnapped,
    ySnapped,
    ...pointerPos,
  };
}

const hasSemanticContent = (node: HTMLDivElement): boolean =>
  Array.from(node.children).some((child) => child.hasAttribute('data-semantic-zoom-content'));

export const getDimensions = (node: HTMLDivElement): Dimensions => {
  // Semantic nodes declare world dimensions explicitly. offsetWidth/Height round
  // to integer CSS pixels, losing deep nodes whose world rectangles are < 1px.
  if (hasSemanticContent(node)) {
    const width = Number.parseFloat(node.style.width);
    const height = Number.parseFloat(node.style.height);
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
      return { width, height };
    }
  }
  return { width: node.offsetWidth, height: node.offsetHeight };
};

export const getHostForElement = (element: HTMLElement | EventTarget | null): Document | ShadowRoot =>
  ((element as Partial<HTMLElement> | null)?.getRootNode?.() as Document | ShadowRoot) || window?.document;

const inputTags = ['INPUT', 'SELECT', 'TEXTAREA'];

export function isInputDOMNode(event: KeyboardEvent): boolean {
  // using composed path for handling shadow dom
  const target = (event.composedPath?.()?.[0] || event.target) as Element | null;
  if (target?.nodeType !== 1 /* Node.ELEMENT_NODE */) return false;

  const isInput = inputTags.includes(target.nodeName) || target.hasAttribute('contenteditable');
  // when an input field is focused we don't want to trigger deletion or movement of nodes
  return isInput || !!target.closest('.nokey');
}

export const getEventPosition = (event: MouseEvent | TouchEvent, bounds?: DOMRect) => {
  const isMouse = isMouseEvent(event);
  const evtX = isMouse ? event.clientX : event.touches?.[0].clientX;
  const evtY = isMouse ? event.clientY : event.touches?.[0].clientY;

  return {
    x: evtX - (bounds?.left ?? 0),
    y: evtY - (bounds?.top ?? 0),
  };
};

/*
 * The handle bounds are calculated relative to the node element.
 * We store them in the internals object of the node in order to avoid
 * unnecessary recalculations.
 */
export const getHandleBounds = (
  type: 'source' | 'target',
  nodeElement: HTMLDivElement,
  nodeBounds: DOMRect,
  zoom: number,
  nodeId: string
): HandleBounds[] | null => {
  const handles = nodeElement.querySelectorAll(`.${type}`);

  if (!handles || !handles.length) {
    return null;
  }

  return Array.from(handles).map((handle): HandleBounds => {
    const handleBounds = handle.getBoundingClientRect();
    const dimensions = hasSemanticContent(nodeElement)
      ? { width: handleBounds.width / zoom, height: handleBounds.height / zoom }
      : getDimensions(handle as HTMLDivElement);

    return {
      id: handle.getAttribute('data-handleid'),
      type,
      nodeId,
      position: handle.getAttribute('data-handlepos') as unknown as Position,
      x: (handleBounds.left - nodeBounds.left) / zoom,
      y: (handleBounds.top - nodeBounds.top) / zoom,
      ...dimensions,
    };
  });
};
