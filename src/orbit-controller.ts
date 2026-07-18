import { applyLocalDragRotation } from './quaternion';
import { clamp, LIMITS, type ViewerState } from './types';

interface PointerPosition {
  x: number;
  y: number;
}

export class OrbitController {
  private readonly pointers = new Map<number, PointerPosition>();
  private pinchDistance: number | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly state: ViewerState,
    private readonly onChange: () => void,
  ) {
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerup', this.handlePointerEnd);
    canvas.addEventListener('pointercancel', this.handlePointerEnd);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  destroy(): void {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerEnd);
    this.canvas.removeEventListener('pointercancel', this.handlePointerEnd);
    this.canvas.removeEventListener('wheel', this.handleWheel);
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    this.canvas.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.updatePinchDistance();
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    const previous = this.pointers.get(event.pointerId);
    if (!previous) return;

    const current = { x: event.clientX, y: event.clientY };

    if (this.pointers.size === 1) {
      const deltaX = current.x - previous.x;
      const deltaY = current.y - previous.y;
      this.state.cameraOrientation = applyLocalDragRotation(
        this.state.cameraOrientation,
        deltaX,
        deltaY,
        0.006,
      );
      this.pointers.set(event.pointerId, current);
      this.onChange();
      return;
    }

    this.pointers.set(event.pointerId, current);
    if (this.pointers.size === 2) {
      const nextDistance = this.getPinchDistance();
      if (this.pinchDistance !== null && nextDistance > 0) {
        this.state.distance = clamp(
          this.state.distance * (this.pinchDistance / nextDistance),
          LIMITS.distance.min,
          LIMITS.distance.max,
        );
        this.onChange();
      }
      this.pinchDistance = nextDistance;
    }
  };

  private readonly handlePointerEnd = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    if (this.canvas.hasPointerCapture(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }
    this.updatePinchDistance();
  };

  private readonly handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const zoomFactor = Math.exp(event.deltaY * 0.001);
    const nextDistance = clamp(
      this.state.distance * zoomFactor,
      LIMITS.distance.min,
      LIMITS.distance.max,
    );

    if (nextDistance !== this.state.distance) {
      this.state.distance = nextDistance;
      this.onChange();
    }
  };

  private updatePinchDistance(): void {
    this.pinchDistance = this.pointers.size === 2 ? this.getPinchDistance() : null;
  }

  private getPinchDistance(): number {
    const [first, second] = Array.from(this.pointers.values());
    if (!first || !second) return 0;
    return Math.hypot(second.x - first.x, second.y - first.y);
  }

}
