import { memo, useState, useEffect, useRef } from 'react';
import cc from 'classcat';
import type { Rect } from '@xyflow/system';

import type { EdgeTextProps } from '../../types';
import { EdgeLabelRenderer } from '../EdgeLabelRenderer';

const defaultLabelBgPadding: [number, number] = [2, 4];

function EdgeTextComponent({
  x,
  y,
  label,
  labelStyle,
  labelScale,
  labelShowBg = true,
  labelBgStyle,
  labelBgPadding = defaultLabelBgPadding,
  labelBgBorderRadius = 2,
  children,
  className,
  ...rest
}: EdgeTextProps) {
  const [edgeTextBbox, setEdgeTextBbox] = useState<Rect>({ x: 1, y: 0, width: 0, height: 0 });
  const scale = typeof labelScale === 'number' && Number.isFinite(labelScale) && labelScale > 0 ? labelScale : 1;
  const edgeTextClasses = cc(['react-flow__edge-textwrapper', className]);
  const edgeTextRef = useRef<SVGTextElement | null>(null);

  useEffect(() => {
    if (edgeTextRef.current) {
      const textBbox = edgeTextRef.current.getBBox();

      setEdgeTextBbox({
        x: textBbox.x,
        y: textBbox.y,
        width: textBbox.width,
        height: textBbox.height,
      });
    }
  }, [label, labelStyle, labelScale]);

  if (!label) {
    return null;
  }

  // Deep SVG transforms can corrupt glyph bounds even with inverse scaling.
  // The official HTML label layer keeps text shaping in canonical pixels.
  if (labelScale !== undefined) {
    return (
      <EdgeLabelRenderer>
        <div
          className={edgeTextClasses}
          role={rest.role}
          aria-label={rest['aria-label']}
          style={{
            position: 'absolute',
            zIndex: 1000,
            width: 'max-content',
            whiteSpace: 'nowrap',
            transform: `translate(${x}px, ${y}px) scale(${scale}) translate(-50%, -50%)`,
            transformOrigin: '0 0',
            pointerEvents: labelStyle?.pointerEvents ?? 'none',
          }}
        >
          <div
            className={labelShowBg ? 'react-flow__edge-textbg' : undefined}
            style={{
              ...labelBgStyle,
              fontSize: labelStyle?.fontSize ?? 12,
              lineHeight: 1.2,
              padding: labelShowBg ? `${labelBgPadding[1]}px ${labelBgPadding[0]}px` : 0,
              borderRadius: labelBgBorderRadius,
              backgroundColor: labelShowBg
                ? labelBgStyle?.fill === 'none'
                  ? 'transparent'
                  : (labelBgStyle?.fill ??
                    'var(--xy-edge-label-background-color, var(--xy-edge-label-background-color-default))')
                : undefined,
            }}
          >
            <span
              className="react-flow__edge-text"
              style={{
                ...labelStyle,
                fontSize: labelStyle?.fontSize ?? 12,
                color:
                  labelStyle?.color ??
                  labelStyle?.fill ??
                  'var(--xy-edge-label-color, var(--xy-edge-label-color-default))',
              }}
            >
              {label}
            </span>
            {children}
          </div>
        </div>
      </EdgeLabelRenderer>
    );
  }

  return (
    <g
      transform={`translate(${x - (edgeTextBbox.width * scale) / 2} ${y - (edgeTextBbox.height * scale) / 2}) scale(${scale})`}
      className={edgeTextClasses}
      visibility={edgeTextBbox.width ? 'visible' : 'hidden'}
      {...rest}
    >
      {labelShowBg && (
        <rect
          width={edgeTextBbox.width + 2 * labelBgPadding[0]}
          x={-labelBgPadding[0]}
          y={-labelBgPadding[1]}
          height={edgeTextBbox.height + 2 * labelBgPadding[1]}
          className="react-flow__edge-textbg"
          style={labelBgStyle}
          rx={labelBgBorderRadius}
          ry={labelBgBorderRadius}
        />
      )}
      <text
        className="react-flow__edge-text"
        y={edgeTextBbox.height / 2}
        dy="0.3em"
        ref={edgeTextRef}
        style={labelStyle}
      >
        {label}
      </text>
      {children}
    </g>
  );
}

EdgeTextComponent.displayName = 'EdgeText';

/**
 * You can use the `<EdgeText />` component as a helper component to display text
 * within your custom edges.
 *
 * @public
 *
 * @example
 * ```jsx
 * import { EdgeText } from '@xyflow/react';
 *
 * export function CustomEdgeLabel({ label }) {
 *   return (
 *     <EdgeText
 *       x={100}
 *       y={100}
 *       label={label}
 *       labelStyle={{ fill: 'white' }}
 *       labelShowBg
 *       labelBgStyle={{ fill: 'red' }}
 *       labelBgPadding={[2, 4]}
 *       labelBgBorderRadius={2}
 *     />
 *   );
 * }
 *```
 */
export const EdgeText = memo(EdgeTextComponent);
