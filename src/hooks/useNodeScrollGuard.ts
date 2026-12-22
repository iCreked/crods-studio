import { useEffect, type RefObject } from 'react';

/**
 * Separates inner node scrolling from infinite canvas zoom:
 * - Unselected node: prevents inner list scrolling and lets wheel bubble to canvas zoom.
 * - Selected node: blocks wheel from reaching canvas zoom so native inner scrolling works.
 */
export function useNodeScrollGuard(
  ref: RefObject<HTMLElement | null>,
  isNodeSelected: boolean,
  depsKey?: string | boolean
): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (isNodeSelected) {
        e.stopPropagation();
      } else {
        if (e.cancelable) e.preventDefault();
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [ref, isNodeSelected, depsKey]);
}
