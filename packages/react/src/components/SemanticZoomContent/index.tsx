import { forwardRef, type HTMLAttributes } from 'react';

export type SemanticZoomContentProps = HTMLAttributes<HTMLDivElement> & {
  /** Canonical content-to-world scale from a SemanticBox. */
  scale: number;
  width: number;
  height: number;
};

/**
 * Fits any node UI into fixed semantic geometry. The React Flow node itself must
 * use the world width/height, while its content keeps canonical dimensions.
 * Use this as the root of a custom node, or as data.label on a built-in default
 * node, so its marker is a direct child of NodeWrapper for fractional measurement.
 * With built-in nodes, position the content absolutely and scale the wrapper
 * border, radius and handles for the viewport (using transforms for borders
 * below one CSS pixel, since browsers clamp fractional border widths).
 * Handles inside the content are measured by React Flow in their actual scaled
 * positions. The component supplies no visual theme or application controls.
 */
export const SemanticZoomContent = forwardRef<HTMLDivElement, SemanticZoomContentProps>(function SemanticZoomContent(
  { scale, width, height, style, children, ...props },
  ref
) {
  return (
    <div
      {...props}
      ref={ref}
      data-semantic-zoom-content="true"
      style={{ ...style, width, height, transform: `scale(${scale})`, transformOrigin: '0 0' }}
    >
      {children}
    </div>
  );
});
