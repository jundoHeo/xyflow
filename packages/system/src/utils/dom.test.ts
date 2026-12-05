import { describe, expect, it } from 'vitest';
import { getDimensions, getHandleBounds } from './dom';

describe('opt-in semantic content dimensions', () => {
  it('preserves fractional world dimensions that DOM offsets round to zero', () => {
    const node = {
      children: [{ hasAttribute: () => true }],
      style: { width: '0.125px', height: '0.0625px' },
      offsetWidth: 0,
      offsetHeight: 0,
    } as unknown as HTMLDivElement;
    expect(getDimensions(node)).toEqual({ width: 0.125, height: 0.0625 });
  });

  it('supports built-in default nodes with a handle before semantic label content', () => {
    const node = {
      children: [{ hasAttribute: () => false }, { hasAttribute: () => true }],
      style: { width: '0.125px', height: '0.0625px' },
      offsetWidth: 0,
      offsetHeight: 0,
    } as unknown as HTMLDivElement;
    expect(getDimensions(node)).toEqual({ width: 0.125, height: 0.0625 });
  });

  it('keeps ordinary nodes on the existing offset measurement path', () => {
    const node = {
      children: [],
      style: { width: '10.5px', height: '21.5px' },
      offsetWidth: 11,
      offsetHeight: 22,
    } as unknown as HTMLDivElement;
    expect(getDimensions(node)).toEqual({ width: 11, height: 22 });
  });

  it('measures scaled handle size and position in the same world coordinate space', () => {
    const handle = {
      getBoundingClientRect: () => ({ left: 180, top: 280, width: 22, height: 22 }),
      getAttribute: (name: string) => (name === 'data-handleid' ? 'out' : 'right'),
      offsetWidth: 11,
      offsetHeight: 11,
    };
    const node = {
      children: [{ hasAttribute: () => true }],
      querySelectorAll: () => [handle],
    } as unknown as HTMLDivElement;
    expect(getHandleBounds('source', node, { left: 100, top: 200 } as DOMRect, 100, 'deep')?.[0]).toMatchObject({
      id: 'out',
      x: 0.8,
      y: 0.8,
      width: 0.22,
      height: 0.22,
    });
  });
});
