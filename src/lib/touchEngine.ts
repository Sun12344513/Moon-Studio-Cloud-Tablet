import type { DeviceSpec, FutureOsConfig, PerformanceMode, ScalingMode, StreamModeProfile } from './types.ts';

export const GALAXY_TAB_S7_PLUS: DeviceSpec = {
  id: 'samsung-galaxy-tab-s7-plus-android-13',
  model: 'Samsung Galaxy Tab S7+',
  manufacturer: 'Samsung',
  osName: 'Android',
  androidVersion: '13',
  apiLevel: 33,
  architecture: 'arm64-v8a / x86_64 cloud bridge',
  displayWidth: 2800,
  displayHeight: 1752,
  dpi: 266,
  aspectRatioLabel: '16:10 (2800 × 1752)',
  multiTouchMaxPointers: 10,
  status: 'available',
  notes: 'Primary and only currently provisioned cloud tablet environment.',
};

export const FUTURE_OS_CONFIGS: FutureOsConfig[] = [
  {
    id: 'android-14-tablet',
    name: 'Android 14 Tablet Preview',
    deviceProfile: 'Samsung Galaxy Tab S9 Ultra',
    version: 'Android 14 (API 34)',
    status: 'coming_soon',
    reason: 'Image provisioning scheduled for next cluster release.',
  },
  {
    id: 'android-12l-foldable',
    name: 'Android 12L Large Screen',
    deviceProfile: 'Galaxy Z Fold Profile',
    version: 'Android 12L (API 32)',
    status: 'unavailable',
    reason: 'Not allocated on current host cluster.',
  },
  {
    id: 'aosp-13-tv',
    name: 'Android TV 13 Runtime',
    deviceProfile: 'AOSP TV x86_64',
    version: 'Android 13 TV',
    status: 'unavailable',
    reason: 'Unsupported input profile for tablet touch workspace.',
  },
];

export const PERFORMANCE_MODE_PROFILES: Record<PerformanceMode, StreamModeProfile> = {
  balanced: {
    mode: 'balanced',
    label: 'Balanced',
    description: 'Adaptive bitrate and 60 fps cap for steady office and productivity work.',
    targetBitrateKbps: 6000,
    targetFps: 60,
    resolutionScale: 0.75,
    encoderPreference: 'H.264 / VP8 Adaptive',
  },
  smooth: {
    mode: 'smooth',
    label: 'Smooth',
    description: 'Prioritizes minimal frame pacing jitter and rapid touch-to-photon response.',
    targetBitrateKbps: 8000,
    targetFps: 60,
    resolutionScale: 0.75,
    encoderPreference: 'Low-Latency Zero-B-Frame',
  },
  low_bandwidth: {
    mode: 'low_bandwidth',
    label: 'Low Bandwidth',
    description: 'Reduces stream resolution and caps bitrate for constrained connections.',
    targetBitrateKbps: 2000,
    targetFps: 30,
    resolutionScale: 0.5,
    encoderPreference: 'Constrained Bitrate VP8',
  },
  high_quality: {
    mode: 'high_quality',
    label: 'High Quality',
    description: 'Full native 2800 × 1752 tablet clarity with high bitrate budget.',
    targetBitrateKbps: 14000,
    targetFps: 60,
    resolutionScale: 1.0,
    encoderPreference: 'High-Profile H.264 / VP9',
  },
};

export interface SurfaceRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface AndroidPoint {
  x: number;
  y: number;
  normalizedX: number;
  normalizedY: number;
}

export interface ActivePointer {
  pointerId: number;
  pointerType: string;
  androidX: number;
  androidY: number;
  normalizedX: number;
  normalizedY: number;
  downAt: number;
  lastMovedAt: number;
}

export interface TouchEventPayload {
  type: 'down' | 'move' | 'up' | 'cancel' | 'cancel_all';
  pointerId: number;
  x: number;
  y: number;
  normalizedX: number;
  normalizedY: number;
  activePointersCount: number;
  timestamp: number;
  gesture?: 'single_tap' | 'double_tap' | 'long_press' | 'pinch' | 'multi_touch';
  pinchScale?: number;
}

/**
 * Computes exact display dimensions inside a browser container while strictly
 * preserving the Android tablet's native aspect ratio (never distorting).
 */
export function computeAspectFittedRect(
  containerWidth: number,
  containerHeight: number,
  deviceWidth: number,
  deviceHeight: number,
  scalingMode: ScalingMode
): { width: number; height: number; scale: number } {
  if (containerWidth <= 0 || containerHeight <= 0 || deviceWidth <= 0 || deviceHeight <= 0) {
    return { width: 0, height: 0, scale: 1 };
  }

  if (scalingMode === 'original') {
    return {
      width: deviceWidth,
      height: deviceHeight,
      scale: 1,
    };
  }

  const deviceAspect = deviceWidth / deviceHeight;
  const containerAspect = containerWidth / containerHeight;

  let width: number;
  let height: number;

  if (containerAspect > deviceAspect) {
    height = containerHeight;
    width = Math.round(height * deviceAspect);
  } else {
    width = containerWidth;
    height = Math.round(width / deviceAspect);
  }

  const scale = width / deviceWidth;
  return { width, height, scale };
}

/**
 * Translates browser client coordinates to exact Android display pixel coordinates.
 */
export function mapClientPointToAndroid(
  clientX: number,
  clientY: number,
  surfaceRect: SurfaceRect,
  deviceWidth: number,
  deviceHeight: number
): AndroidPoint {
  if (surfaceRect.width <= 0 || surfaceRect.height <= 0) {
    return { x: 0, y: 0, normalizedX: 0, normalizedY: 0 };
  }

  const relX = (clientX - surfaceRect.left) / surfaceRect.width;
  const relY = (clientY - surfaceRect.top) / surfaceRect.height;

  const normalizedX = Math.min(1, Math.max(0, relX));
  const normalizedY = Math.min(1, Math.max(0, relY));

  return {
    x: Math.round(normalizedX * deviceWidth),
    y: Math.round(normalizedY * deviceHeight),
    normalizedX,
    normalizedY,
  };
}

export function computePinchDistance(a: AndroidPoint, b: AndroidPoint): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Stateful multi-touch pointer tracker with emergency release and stuck-pointer prevention.
 */
export class TouchPointerTracker {
  private pointers = new Map<number, ActivePointer>();
  private inputPaused = false;
  private initialPinchDistance: number | null = null;
  private lastTapTimestamp = 0;
  private lastTapPoint: AndroidPoint | null = null;
  private maxPointers: number;

  constructor(maxPointers = 10) {
    this.maxPointers = maxPointers;
  }

  isPaused(): boolean {
    return this.inputPaused;
  }

  getActivePointers(): ActivePointer[] {
    return Array.from(this.pointers.values());
  }

  getActiveCount(): number {
    return this.pointers.size;
  }

  stopInput(): TouchEventPayload[] {
    this.inputPaused = true;
    return this.cancelAllTouches();
  }

  resumeInput(): void {
    this.inputPaused = false;
  }

  resetController(): TouchEventPayload[] {
    const cancelled = this.cancelAllTouches();
    this.inputPaused = false;
    this.initialPinchDistance = null;
    this.lastTapTimestamp = 0;
    this.lastTapPoint = null;
    return cancelled;
  }

  cancelAllTouches(): TouchEventPayload[] {
    const now = Date.now();
    const events: TouchEventPayload[] = [];
    for (const ptr of this.pointers.values()) {
      events.push({
        type: 'cancel',
        pointerId: ptr.pointerId,
        x: ptr.androidX,
        y: ptr.androidY,
        normalizedX: ptr.normalizedX,
        normalizedY: ptr.normalizedY,
        activePointersCount: 0,
        timestamp: now,
      });
    }
    this.pointers.clear();
    this.initialPinchDistance = null;
    events.push({
      type: 'cancel_all',
      pointerId: -1,
      x: 0,
      y: 0,
      normalizedX: 0,
      normalizedY: 0,
      activePointersCount: 0,
      timestamp: now,
    });
    return events;
  }

  pointerDown(
    pointerId: number,
    pointerType: string,
    point: AndroidPoint,
    now = Date.now()
  ): TouchEventPayload | null {
    if (this.inputPaused) return null;
    if (this.pointers.size >= this.maxPointers && !this.pointers.has(pointerId)) {
      return null;
    }

    let gesture: TouchEventPayload['gesture'] = 'single_tap';
    if (
      this.pointers.size === 0 &&
      this.lastTapPoint &&
      now - this.lastTapTimestamp <= 320 &&
      Math.hypot(point.x - this.lastTapPoint.x, point.y - this.lastTapPoint.y) <= 80
    ) {
      gesture = 'double_tap';
    }

    this.pointers.set(pointerId, {
      pointerId,
      pointerType,
      androidX: point.x,
      androidY: point.y,
      normalizedX: point.normalizedX,
      normalizedY: point.normalizedY,
      downAt: now,
      lastMovedAt: now,
    });

    if (this.pointers.size === 2) {
      const [first, second] = Array.from(this.pointers.values());
      this.initialPinchDistance = computePinchDistance(
        { x: first.androidX, y: first.androidY, normalizedX: first.normalizedX, normalizedY: first.normalizedY },
        { x: second.androidX, y: second.androidY, normalizedX: second.normalizedX, normalizedY: second.normalizedY }
      );
      gesture = 'multi_touch';
    } else if (this.pointers.size > 2) {
      gesture = 'multi_touch';
    }

    this.lastTapTimestamp = now;
    this.lastTapPoint = point;

    return {
      type: 'down',
      pointerId,
      x: point.x,
      y: point.y,
      normalizedX: point.normalizedX,
      normalizedY: point.normalizedY,
      activePointersCount: this.pointers.size,
      timestamp: now,
      gesture,
    };
  }

  pointerMove(
    pointerId: number,
    point: AndroidPoint,
    now = Date.now()
  ): TouchEventPayload | null {
    if (this.inputPaused) return null;
    const existing = this.pointers.get(pointerId);
    if (!existing) return null;

    existing.androidX = point.x;
    existing.androidY = point.y;
    existing.normalizedX = point.normalizedX;
    existing.normalizedY = point.normalizedY;
    existing.lastMovedAt = now;

    let gesture: TouchEventPayload['gesture'] | undefined;
    let pinchScale: number | undefined;

    if (this.pointers.size === 2 && this.initialPinchDistance && this.initialPinchDistance > 10) {
      const [first, second] = Array.from(this.pointers.values());
      const dist = computePinchDistance(
        { x: first.androidX, y: first.androidY, normalizedX: first.normalizedX, normalizedY: first.normalizedY },
        { x: second.androidX, y: second.androidY, normalizedX: second.normalizedX, normalizedY: second.normalizedY }
      );
      pinchScale = Number((dist / this.initialPinchDistance).toFixed(3));
      gesture = 'pinch';
    } else if (now - existing.downAt >= 500) {
      gesture = 'long_press';
    }

    return {
      type: 'move',
      pointerId,
      x: point.x,
      y: point.y,
      normalizedX: point.normalizedX,
      normalizedY: point.normalizedY,
      activePointersCount: this.pointers.size,
      timestamp: now,
      gesture,
      pinchScale,
    };
  }

  pointerUp(
    pointerId: number,
    point: AndroidPoint,
    cancel = false,
    now = Date.now()
  ): TouchEventPayload | null {
    const existing = this.pointers.get(pointerId);
    if (!existing) return null;

    this.pointers.delete(pointerId);
    if (this.pointers.size < 2) {
      this.initialPinchDistance = null;
    }

    return {
      type: cancel ? 'cancel' : 'up',
      pointerId,
      x: point.x,
      y: point.y,
      normalizedX: point.normalizedX,
      normalizedY: point.normalizedY,
      activePointersCount: this.pointers.size,
      timestamp: now,
    };
  }
}
