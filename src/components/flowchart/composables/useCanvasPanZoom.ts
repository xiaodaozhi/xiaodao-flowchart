import { computed, ref, type Ref } from 'vue';
import type { CanvasViewport, FlowchartData } from '../types';
import { MIN_ZOOM, MAX_ZOOM } from '../types';
import { clamp } from '../utils/geometry';

const ZOOM_STEP = 1.08;
const EDGE_PAD = 100;

export function useCanvasPanZoom(graph: Ref<FlowchartData>) {
  const viewport = ref<CanvasViewport>({ panX: 0, panY: 0, zoom: 1 });

  const bounds = computed(() => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    function include(x: number, y: number) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    for (const n of graph.value.nodes) {
      include(n.x, n.y);
      include(n.x + n.width, n.y + n.height);
    }
    for (const l of graph.value.freeLines ?? []) {
      include(l.x1, l.y1);
      include(l.x2, l.y2);
    }
    return minX === Infinity ? null : { minX, minY, maxX, maxY };
  });

  function applyPanClamp(zoom: number, containerWidth: number, containerHeight: number) {
    if (!bounds.value) return;
    const { minX, minY, maxX, maxY } = bounds.value;
    const leftEdge = minX - EDGE_PAD;
    const rightEdge = maxX + EDGE_PAD;
    const topEdge = minY - EDGE_PAD;
    const bottomEdge = maxY + EDGE_PAD;

    const contentW = (rightEdge - leftEdge) * zoom;
    const contentH = (bottomEdge - topEdge) * zoom;

    if (contentW > containerWidth) {
      const screenLeft = leftEdge * zoom + viewport.value.panX;
      const screenRight = rightEdge * zoom + viewport.value.panX;
      if (screenLeft > 0) viewport.value.panX = -leftEdge * zoom;
      else if (screenRight < containerWidth) viewport.value.panX = containerWidth - rightEdge * zoom;
    }

    if (contentH > containerHeight) {
      const screenTop = topEdge * zoom + viewport.value.panY;
      const screenBottom = bottomEdge * zoom + viewport.value.panY;
      if (screenTop > 0) viewport.value.panY = -topEdge * zoom;
      else if (screenBottom < containerHeight) viewport.value.panY = containerHeight - bottomEdge * zoom;
    }
  }

  function screenToCanvas(screenX: number, screenY: number, containerRect: DOMRect) {
    const x = (screenX - containerRect.left - viewport.value.panX) / viewport.value.zoom;
    const y = (screenY - containerRect.top - viewport.value.panY) / viewport.value.zoom;
    return { x, y };
  }

  function handleWheel(event: WheelEvent, containerRect: DOMRect) {
    event.preventDefault();
    const delta = event.deltaY > 0 ? 1 / ZOOM_STEP : ZOOM_STEP;
    const newZoom = clamp(viewport.value.zoom * delta, MIN_ZOOM, MAX_ZOOM);
    const cursorX = event.clientX - containerRect.left;
    const cursorY = event.clientY - containerRect.top;
    const scale = newZoom / viewport.value.zoom;
    viewport.value.panX = cursorX - (cursorX - viewport.value.panX) * scale;
    viewport.value.panY = cursorY - (cursorY - viewport.value.panY) * scale;
    viewport.value.zoom = newZoom;

    applyPanClamp(newZoom, containerRect.width, containerRect.height);
  }

  function resetView(containerWidth: number, containerHeight: number, fit = false, rendered?: DOMRect) {
    if (!bounds.value) {
      viewport.value = { panX: 0, panY: 0, zoom: 1 };
      return;
    }
    let { minX, minY, maxX, maxY } = bounds.value;
    if (rendered && (rendered.width || rendered.height)) {
      minX = Math.min(minX, rendered.x);
      minY = Math.min(minY, rendered.y);
      maxX = Math.max(maxX, rendered.x + rendered.width);
      maxY = Math.max(maxY, rendered.y + rendered.height);
    }
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const zoom = fit ? clamp(Math.min(
      (containerWidth - 32) / Math.max(1, maxX - minX),
      (containerHeight - 32) / Math.max(1, maxY - minY),
    ), MIN_ZOOM, MAX_ZOOM) : 1;
    viewport.value = {
      panX: containerWidth / 2 - centerX * zoom,
      panY: containerHeight / 2 - centerY * zoom,
      zoom,
    };
  }

  function zoomAtCenter(delta: number, containerWidth: number, containerHeight: number) {
    const newZoom = clamp(viewport.value.zoom * delta, MIN_ZOOM, MAX_ZOOM);
    const cx = containerWidth / 2;
    const cy = containerHeight / 2;
    const scale = newZoom / viewport.value.zoom;
    viewport.value.panX = cx - (cx - viewport.value.panX) * scale;
    viewport.value.panY = cy - (cy - viewport.value.panY) * scale;
    viewport.value.zoom = newZoom;
    applyPanClamp(newZoom, containerWidth, containerHeight);
  }

  function clampPan(containerWidth: number, containerHeight: number) {
    applyPanClamp(viewport.value.zoom, containerWidth, containerHeight);
  }

  return { viewport, screenToCanvas, handleWheel, zoomAtCenter, clampPan, resetView };
}
