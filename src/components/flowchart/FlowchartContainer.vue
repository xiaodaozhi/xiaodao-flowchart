<template>
  <div
    ref="containerRef"
    class="flowchart-container"
    :class="{ 'theme-dark': resolvedTheme === 'dark' }"
    :style="{ width: resolvedWidth, height: resolvedHeight }"
    tabindex="0"
    @pointerdown.capture="focusDiagram"
    @keydown="onKeydown"
    @copy="onCopyCut"
    @cut="onCopyCut"
    @paste="onExternalPaste"
    @drop.prevent
    @dragover.prevent
  >
    <NodeSidebar
      v-if="editable"
      :templates="templates"
      :line-tool-active="lineToolActive"
      :selected-node-tool="selectedNodeTool"
      @insert-node="insertNodeAtCenter"
      @insert-line="insertLineAtCenter"
      @toggle-line-tool="toggleLineTool"
      @toggle-node-tool="toggleNodeTool"
      @node-pointer-drag-start="onSidebarNodePointerDragStart"
      @node-pointer-drag-move="onSidebarNodePointerDragMove"
      @node-pointer-drag-end="onSidebarNodePointerDragEnd"
      @node-pointer-drag-cancel="onSidebarNodePointerDragCancel"
      @line-pointer-drag-start="onSidebarLinePointerDragStart"
      @line-pointer-drag-move="onSidebarLinePointerDragMove"
      @line-pointer-drag-end="onSidebarLinePointerDragEnd"
      @line-pointer-drag-cancel="onSidebarLinePointerDragCancel"
    />
    <div
      v-if="sidebarDragGhost"
      class="sidebar-drag-ghost"
      :style="sidebarDragGhostStyle"
    >
      <svg
        :width="32"
        :height="24"
        class="sidebar-drag-ghost-icon"
      >
        <rect
          v-if="sidebarDragGhost.kind === 'node' && sidebarDragGhost.nodeType === 'rectangle'"
          x="2"
          y="2"
          width="28"
          height="20"
          rx="3"
          fill="var(--fc-sidebar-icon-fill)"
          stroke="var(--fc-sidebar-icon-stroke)"
          stroke-width="1.5"
        />
        <polygon
          v-if="sidebarDragGhost.kind === 'node' && sidebarDragGhost.nodeType === 'diamond'"
          :points="`16,1 30,12 16,23 2,12`"
          fill="var(--fc-sidebar-icon-fill)"
          stroke="var(--fc-sidebar-icon-stroke)"
          stroke-width="1.5"
        />
        <ellipse
          v-if="sidebarDragGhost.kind === 'node' && sidebarDragGhost.nodeType === 'ellipse'"
          cx="16"
          cy="12"
          rx="14"
          ry="10"
          fill="var(--fc-sidebar-icon-fill)"
          stroke="var(--fc-sidebar-icon-stroke)"
          stroke-width="1.5"
        />
        <polygon
          v-if="sidebarDragGhost.kind === 'node' && sidebarDragGhost.nodeType === 'parallelogram'"
          points="6,2 30,2 26,22 2,22"
          fill="var(--fc-sidebar-icon-fill)"
          stroke="var(--fc-sidebar-icon-stroke)"
          stroke-width="1.5"
        />
        <g v-if="sidebarDragGhost.kind === 'node' && sidebarDragGhost.nodeType === 'text'">
          <rect
            x="2"
            y="3"
            width="28"
            height="18"
            rx="2"
            fill="var(--fc-sidebar-icon-fill)"
            stroke="var(--fc-sidebar-icon-stroke)"
            stroke-width="1.5"
            stroke-dasharray="3,2"
          />
          <text
            x="16"
            y="16"
            text-anchor="middle"
            font-size="12"
            fill="var(--fc-sidebar-icon-stroke)"
            font-weight="bold"
            font-family="serif"
          >T</text>
        </g>
        <g v-if="sidebarDragGhost.kind === 'line'">
          <line
            x1="4"
            y1="20"
            x2="28"
            y2="4"
            stroke="var(--fc-sidebar-icon-stroke)"
            stroke-width="2"
            stroke-linecap="round"
          />
          <circle
            cx="4"
            cy="20"
            r="2"
            fill="var(--fc-sidebar-icon-stroke)"
          />
          <circle
            cx="28"
            cy="4"
            r="2"
            fill="var(--fc-sidebar-icon-stroke)"
          />
        </g>
      </svg>
      <span
        v-if="!resolvedMobile"
        class="sidebar-drag-ghost-label"
      >{{ sidebarDragGhost.label }}</span>
    </div>
    <div
      ref="canvasAreaRef"
      class="canvas-area"
    >
      <FlowchartCanvas
        ref="canvasRef"
        :id-prefix="idPrefix"
        @gesture-start="model.beginGesture"
        @gesture-end="model.endGesture"
        :editable="editable"
        :nodes="internalData.nodes"
        :edges="internalData.edges"
        :free-lines="internalData.freeLines ?? []"
        :viewport="viewport"
        :selected-node-id="selectedNodeId"
        :selected-edge-id="selectedEdgeId"
        :selected-free-line-id="selectedFreeLineId"
        :line-tool-active="lineToolActive"
        :active-node-tool="selectedNodeTool"
        :drawing-state="drawingState"
        :editing-node-id="editingNodeId"
        :editing-info="editingInfo"
        :editing-key="editingKey"
        @canvas-click="onCanvasClick"
        @node-click="onNodeClick"
        @node-dbl-click="onNodeDblClick"
        @edge-click="onEdgeClick"
        @free-line-click="onFreeLineClick"
        @free-line-draw="onFreeLineDraw"
        @free-line-move="onFreeLineMove"
        @node-tool-draw="onNodeToolDraw"
        @node-drag-move="(nid, x, y) => model.updateNode(nid, { x, y })"
        @node-resize="(nid, x, y, w, h) => model.updateNode(nid, { x, y, width: w, height: h })"
        @anchor-mouse-down="onAnchorMouseDown"
        @anchor-mouse-up="onAnchorMouseUp"
        @drawing-cancel="onDrawingCancel"
        @drawing-update="onDrawingUpdate"
        @canvas-drop="onCanvasDrop"
        @canvas-wheel="onCanvasWheel"
        @pan-move="onPanMove"
        @label-commit="onLabelCommit"
        @label-cancel="cancelEditing"
        @edge-remove="onEdgeRemove"
        @edge-reroute="onEdgeReroute"
      />
      <div v-if="notice" class="canvas-notice" role="status">{{ notice }}</div>
      <div class="canvas-toolbar">
        <button
          type="button"
          v-if="editable"
          class="canvas-tb-btn"
          :disabled="!canUndo"
          :title="i18n.t('toolbar.undo')"
          @click="undo"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          ><path d="M3 10h10a5 5 0 0 1 0 10H9" /><polyline points="7 6 3 10 7 14" /></svg>
        </button>
        <button
          type="button"
          v-if="editable"
          class="canvas-tb-btn"
          :disabled="!canRedo"
          :title="i18n.t('toolbar.redo')"
          @click="redo"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          ><path d="M21 10H11a5 5 0 0 0 0 10h4" /><polyline points="17 6 21 10 17 14" /></svg>
        </button>
        <button
          type="button"
          class="canvas-tb-btn"
          :title="i18n.t('toolbar.zoomIn')"
          @click="zoomIn"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          ><circle
            cx="11"
            cy="11"
            r="8"
          /><line
            x1="21"
            y1="21"
            x2="16.65"
            y2="16.65"
          /><line
            x1="11"
            y1="8"
            x2="11"
            y2="14"
          /><line
            x1="8"
            y1="11"
            x2="14"
            y2="11"
          /></svg>
        </button>
        <button
          type="button"
          class="canvas-tb-btn"
          :title="i18n.t('toolbar.zoomOut')"
          @click="zoomOut"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          ><circle
            cx="11"
            cy="11"
            r="8"
          /><line
            x1="21"
            y1="21"
            x2="16.65"
            y2="16.65"
          /><line
            x1="8"
            y1="11"
            x2="14"
            y2="11"
          /></svg>
        </button>
        <button
          type="button"
          class="canvas-tb-btn"
          :title="i18n.t('toolbar.resetView')"
          @click="resetCanvasView"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          ><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" /></svg>
        </button>
        <button
          type="button"
          class="canvas-tb-btn"
          :title="i18n.t('toolbar.fitView')"
          @click="fitCanvasView"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />
            <rect x="7" y="8" width="10" height="8" rx="1" />
          </svg>
        </button>
        <button
          type="button"
          v-if="editable && (selectedNodeId !== null || selectedEdgeId !== null || selectedFreeLineId !== null)"
          class="canvas-tb-btn canvas-tb-delete"
          :title="deleteButtonTitle"
          @click="handleDelete()"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          >
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            <path d="M10 11v6" />
            <path d="M14 11v6" />
            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
          </svg>
        </button>
      </div>
      <NodeActionBar
        v-if="editable"
        :visible="selectedNodeId !== null"
        :current-color="selectedNodeColor"
        @pick-color="onPickNodeColor"
      />
      <EdgeActionBar
        v-if="editable"
        :visible="selectedEdgeId !== null || selectedFreeLineId !== null"
        :current-color="selectedEdgeOrLineColor"
        @pick-color="onPickEdgeOrLineColor"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, toRef, provide, watch, onMounted, onUnmounted, nextTick } from 'vue';
import type { FlowchartData, AnchorPosition, NodeType, Theme, Locale } from './types/index';
import { GRID_SIZE } from './types/index';
import { useFlowchartModel } from './composables/useFlowchartModel';
import { useSelection } from './composables/useSelection';
import { useDragFromSidebar } from './composables/useDragFromSidebar';
import { useEdgeDrawing } from './composables/useEdgeDrawing';
import { useCanvasPanZoom } from './composables/useCanvasPanZoom';
import { clipboardType, readClipboardItem, type ClipboardItem } from './utils/clipboard';
import { themeKey, localeKey, mobileKey } from './composables/useFlowchartContext';
import { createI18n } from './composables/useFlowchartI18n';
import { getAnchorDisplayPoint } from './utils/anchorUtils';
import { snapToGrid } from './utils/geometry';
import { DEFAULT_COLOR, EDGE_DEFAULT_COLOR } from './utils/colorUtils';
import { generateId } from './utils/idGenerator';
import NodeSidebar from './NodeSidebar.vue';
import FlowchartCanvas from './FlowchartCanvas.vue';
import NodeActionBar from './NodeActionBar.vue';
import EdgeActionBar from './EdgeActionBar.vue';

const props = withDefaults(defineProps<{
  modelValue?: FlowchartData;
  documentKey?: string | number;
  idPrefix?: string;
  editable?: boolean;
  theme?: Theme;
  locale?: Locale;
  mobile?: boolean;
  width?: string | number;
  height?: string | number;
}>(), { editable: true, modelValue: () => ({ nodes: [], edges: [] }) });

const resolvedTheme = computed(() => props.theme ?? 'light');
const resolvedLocale = computed(() => props.locale ?? 'zh-CN');
const resolvedMobile = computed(() => props.mobile ?? false);
const resolvedWidth = computed(() => {
  const w = props.width;
  if (w === undefined || w === null) return undefined;
  return typeof w === 'number' ? `${w}px` : w;
});
const resolvedHeight = computed(() => {
  const h = props.height;
  if (h === undefined || h === null) return undefined;
  return typeof h === 'number' ? `${h}px` : h;
});

provide(themeKey, resolvedTheme);
provide(localeKey, resolvedLocale);
provide(mobileKey, resolvedMobile);

const emit = defineEmits<{
  'update:modelValue': [value: FlowchartData];
  nodeSelect: [nodeId: string | null];
  nodeDblClick: [nodeId: string];
  edgeSelect: [edgeId: string | null];
}>();

const model = useFlowchartModel(toRef(props, 'modelValue'), value => emit('update:modelValue', value),
  computed(() => props.documentKey));
const { internalData } = model;

const selection = useSelection();
const { selectedNodeId, selectedEdgeId, selectedFreeLineId } = selection;

watch(selectedNodeId, id => emit('nodeSelect', id), { flush: 'sync' });
watch(selectedEdgeId, id => emit('edgeSelect', id), { flush: 'sync' });

const sidebar = useDragFromSidebar(model.addNode, computed(() => createI18n(resolvedLocale.value)));
const { templates } = sidebar;

const i18n = computed(() => createI18n(resolvedLocale.value));
const deleteButtonTitle = computed(() => {
  if (selectedNodeId.value) return i18n.value.t('node.delete');
  if (selectedEdgeId.value) return i18n.value.t('edge.delete');
  return i18n.value.t('toolbar.delete');
});
const lineToolActive = ref(false);
const selectedNodeTool = ref<NodeType | null>(null);
const containerRef = ref<HTMLElement | null>(null);
const canvasRef = ref<InstanceType<typeof FlowchartCanvas> | null>(null);
const notice = ref('');
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
function showInvalidEdge() {
  notice.value = i18n.value.t('clipboard.invalidEdge');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.value = ''; }, 3500);
}
const canvasAreaRef = ref<HTMLElement | null>(null);
const sidebarNodeDrag = ref<{ nodeType: NodeType; clientX: number; clientY: number } | null>(null);
const sidebarLineDrag = ref<{ clientX: number; clientY: number } | null>(null);

const sidebarDragGhost = computed(() => {
  const nodeDrag = sidebarNodeDrag.value;
  if (nodeDrag) {
    return {
      kind: 'node' as const,
      nodeType: nodeDrag.nodeType,
      label: templates.value.find((template) => template.type === nodeDrag.nodeType)?.label ?? '',
      clientX: nodeDrag.clientX,
      clientY: nodeDrag.clientY,
    };
  }

  const lineDrag = sidebarLineDrag.value;
  if (lineDrag) {
    return {
      kind: 'line' as const,
      label: i18n.value.t('sidebar.freeLine'),
      clientX: lineDrag.clientX,
      clientY: lineDrag.clientY,
    };
  }

  return null;
});

const sidebarDragGhostStyle = computed(() => {
  const ghost = sidebarDragGhost.value;
  if (!ghost) return {};
  return {
    left: `${ghost.clientX}px`,
    top: `${ghost.clientY}px`,
  };
});

function toggleLineTool() {
  lineToolActive.value = !lineToolActive.value;
  if (lineToolActive.value) selectedNodeTool.value = null;
}

function toggleNodeTool(nodeType: NodeType) {
  selectedNodeTool.value = selectedNodeTool.value === nodeType ? null : nodeType;
  if (selectedNodeTool.value) lineToolActive.value = false;
}

const panZoom = useCanvasPanZoom(internalData);
const { viewport, handleWheel, zoomAtCenter, resetView } = panZoom;

const { canUndo, canRedo, undo, redo } = model;

const ZOOM_STEP = 1.08;

function zoomIn() {
  const el = canvasAreaRef.value;
  if (el) zoomAtCenter(ZOOM_STEP, el.clientWidth, el.clientHeight);
}

function zoomOut() {
  const el = canvasAreaRef.value;
  if (el) zoomAtCenter(1 / ZOOM_STEP, el.clientWidth, el.clientHeight);
}

function resetCanvasView() {
  const el = canvasAreaRef.value;
  if (el) resetView(el.clientWidth, el.clientHeight);
  else resetView(0, 0);
}

function fitCanvasView() {
  const el = canvasAreaRef.value;
  if (el) resetView(el.clientWidth, el.clientHeight, true, canvasRef.value?.contentBounds());
}

function onEdgeReroute(edgeId: string, handle: 'source' | 'target', nodeId: string, anchor: AnchorPosition) {
  model.updateEdge(edgeId, handle === 'source'
    ? { sourceNodeId: nodeId, sourceAnchor: anchor }
    : { targetNodeId: nodeId, targetAnchor: anchor });
}

const edgeDrawing = useEdgeDrawing(model.addEdge);
const { drawingState, startDrawing, updateDrawing, finishDrawing, cancelDrawing, isDrawing } = edgeDrawing;

const editingNodeId = ref<string | null>(null);
const editingKey = ref(0);

const editingInfo = computed(() => {
  const id = editingNodeId.value;
  if (!id) return null;
  const n = model.getNode(id);
  if (!n) return null;
  return {
    cx: n.x + n.width / 2,
    cy: n.y + n.height / 2,
    width: n.width,
    text: n.label,
    fontSize: n.style?.fontSize ?? 14,
  };
});

function cancelEditorInteraction() {
  canvasRef.value?.cancelInteraction();
  cancelDrawing();
  lineToolActive.value = false;
  selectedNodeTool.value = null;
  sidebarNodeDrag.value = null;
  sidebarLineDrag.value = null;
  selection.clearSelection();
  cancelEditing();
}

watch(() => props.editable, (editable) => {
  if (!editable) cancelEditorInteraction();
});

watch(model.externalRevision, () => canvasRef.value?.cancelInteraction());
watch(model.documentRevision, cancelEditorInteraction);
watch(internalData, () => {
  if ((selectedNodeId.value && !model.getNode(selectedNodeId.value))
    || (selectedEdgeId.value && !model.getEdge(selectedEdgeId.value))
    || (selectedFreeLineId.value && !model.getFreeLine(selectedFreeLineId.value))) selection.clearSelection();
  if (editingNodeId.value && !model.getNode(editingNodeId.value)) cancelEditing();
});

function focusDiagram(event: PointerEvent) {
  const target = event.target;
  if (target instanceof Element && target.closest('.flowchart-container') === containerRef.value
    && !target.closest('button, textarea, input, select, [contenteditable]')) {
    containerRef.value?.focus({ preventScroll: true });
  }
}

function acceptsEditEvent(event: Event) {
  const target = event.target;
  return props.editable && !event.defaultPrevented && !editingNodeId.value && target instanceof Element
    && target.closest('.flowchart-container') === containerRef.value
    && !target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
}

function onKeydown(e: KeyboardEvent) {
  if (!acceptsEditEvent(e) || e.isComposing || e.keyCode === 229 || e.altKey) return;
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (key === 'z' && !e.shiftKey && canUndo.value) undo();
    else if ((key === 'y' || (key === 'z' && e.shiftKey)) && canRedo.value) redo();
    else return;
  } else if (key === 'escape') {
    cancelEditorInteraction();
  } else if (key === 'delete' || key === 'backspace') {
    if (!selectedNodeId.value && !selectedEdgeId.value && !selectedFreeLineId.value) return;
    canvasRef.value?.cancelInteraction();
    handleDelete();
  } else {
    const directions: Record<string, [number, number]> = { arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0] };
    const delta = directions[key];
    if (!delta || !selectedNodeId.value) return;
    nudgeNode(e, ...delta);
  }
  e.preventDefault();
}

onMounted(() => nextTick(resetCanvasView));
onUnmounted(() => clearTimeout(noticeTimer));

function selectedItem(): ClipboardItem | null {
  const node = selectedNodeId.value && model.getNode(selectedNodeId.value);
  if (node) return { kind: 'node', value: node };
  const edge = selectedEdgeId.value && model.getEdge(selectedEdgeId.value);
  if (edge) return { kind: 'edge', value: edge };
  const line = selectedFreeLineId.value && model.getFreeLine(selectedFreeLineId.value);
  return line ? { kind: 'line', value: line } : null;
}

let lastPaste = '';
let pasteCounter = 0;
function onCopyCut(event: ClipboardEvent) {
  if (!acceptsEditEvent(event) || !event.clipboardData) return;
  const item = selectedItem();
  if (!item) return;
  event.clipboardData.setData(clipboardType, JSON.stringify(item));
  event.clipboardData.setData('text/plain', ('label' in item.value && item.value.label) || item.value.id);
  event.preventDefault();
  pasteCounter = 0;
  if (event.type === 'cut') handleDelete();
}

function canvasCenter() {
  const el = canvasAreaRef.value!;
  const { zoom, panX, panY } = viewport.value;
  return { x: (el.clientWidth / 2 - panX) / zoom, y: (el.clientHeight / 2 - panY) / zoom };
}

function insertNodeAtCenter(type: NodeType) {
  const p = canvasCenter();
  const id = sidebar.createNodeAt(type, p.x, p.y, currentSnapSize());
  if (id) selection.selectNode(id);
  containerRef.value?.focus({ preventScroll: true });
}

function insertLineAtCenter() {
  const p = canvasCenter();
  selection.selectFreeLine(model.addFreeLine(p.x - 60, p.y, p.x + 60, p.y));
  containerRef.value?.focus({ preventScroll: true });
}

function onExternalPaste(event: ClipboardEvent) {
  if (!acceptsEditEvent(event) || !event.clipboardData) return;
  const raw = event.clipboardData.getData(clipboardType);
  const item = raw && readClipboardItem(raw);
  if (item) {
    pasteCounter = lastPaste === raw ? pasteCounter + 1 : 1;
    lastPaste = raw;
    const offset = 30 * pasteCounter;
    if (item.kind === 'node') {
      const n = item.value;
      selection.selectNode(model.insertNode({ ...n, x: n.x + offset, y: n.y + offset }));
    } else if (item.kind === 'line') {
      const l = item.value;
      const id = model.insertLine({ ...l, id: generateId(), x1: l.x1 + offset, x2: l.x2 + offset, y1: l.y1 + offset, y2: l.y2 + offset });
      selection.selectFreeLine(id);
    } else {
      const id = model.insertEdge(item.value, item.value);
      if (id) selection.selectEdge(id);
      else showInvalidEdge();
    }
  } else {
    const text = event.clipboardData.getData('text/plain');
    if (!text) return;
    const p = canvasCenter();
    selection.selectNode(model.addNode('text', p.x - 100, p.y - 20, 200, 40, text));
  }
  event.preventDefault();
}

function handleDelete() {
  // Don't delete nodes when editing text
  if (editingNodeId.value) return;
  if (selection.selectedNodeId.value) {
    model.removeNode(selection.selectedNodeId.value);
    selection.clearSelection();
  } else if (selection.selectedEdgeId.value) {
    model.removeEdge(selection.selectedEdgeId.value);
    selection.clearSelection();
  } else if (selection.selectedFreeLineId.value) {
    model.removeFreeLine(selection.selectedFreeLineId.value);
    selection.clearSelection();
  }
}

function nudgeNode(e: KeyboardEvent, dx: number, dy: number) {
  if (!selection.selectedNodeId.value) return;
  e.preventDefault();
  const node = model.getNode(selection.selectedNodeId.value);
  if (node) {
    const step = e.shiftKey ? GRID_SIZE * 4 : GRID_SIZE;
    model.updateNode(node.id, { x: node.x + dx * step, y: node.y + dy * step });
  }
}

function onCanvasClick() {
  if (!isDrawing()) {
    commitEditing();
    selection.clearSelection();
  }
}
function onNodeClick(nodeId: string) {
  if (isDrawing()) return;
  commitEditing();
  selection.selectNode(nodeId);
}
function onNodeDblClick(nodeId: string) {
  cancelEditing();
  editingNodeId.value = nodeId;
  editingKey.value++;
  emit('nodeDblClick', nodeId);
}
function onEdgeClick(edgeId: string) {
  if (isDrawing()) return;
  selection.selectEdge(edgeId);
}
function onFreeLineClick(freeLineId: string) {
  if (isDrawing()) return;
  selection.selectFreeLine(freeLineId);
}
function onFreeLineDraw(x1: number, y1: number, x2: number, y2: number) {
  model.addFreeLine(x1, y1, x2, y2);
  if (lineToolActive.value) lineToolActive.value = false;
}

function onNodeToolDraw(nodeType: NodeType, x: number, y: number, width: number, height: number) {
  model.addNode(nodeType, x, y, width, height);
  if (selectedNodeTool.value === nodeType) selectedNodeTool.value = null;
}

function onFreeLineMove(freeLineId: string, x1: number, y1: number, x2: number, y2: number) {
  model.updateLine(freeLineId, { x1, y1, x2, y2 });
}

function onAnchorMouseDown(nodeId: string, anchor: AnchorPosition) {
  const node = model.getNode(nodeId);
  if (node) {
    const pt = getAnchorDisplayPoint(node, anchor);
    startDrawing(nodeId, anchor, pt.x, pt.y);
  }
}

function onAnchorMouseUp(nodeId: string, anchor: AnchorPosition) {
  if (isDrawing()) finishDrawing(nodeId, anchor);
}
function onDrawingCancel() {
  cancelDrawing();
}
function onDrawingUpdate(cx: number, cy: number) {
  if (isDrawing()) updateDrawing(cx, cy);
}
function onCanvasDrop(nodeType: NodeType, cx: number, cy: number, snapSize: number) {
  sidebar.createNodeAt(nodeType, cx, cy, snapSize);
}

function canvasPointFromClient(clientX: number, clientY: number) {
  const rect = canvasAreaRef.value?.getBoundingClientRect();
  if (!rect) return null;
  return {
    x: (clientX - rect.left - viewport.value.panX) / viewport.value.zoom,
    y: (clientY - rect.top - viewport.value.panY) / viewport.value.zoom,
  };
}

function isClientPointInCanvas(clientX: number, clientY: number): boolean {
  const rect = canvasAreaRef.value?.getBoundingClientRect();
  if (!rect) return false;
  return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
}

function currentSnapSize(): number {
  const z = viewport.value.zoom;
  if (z >= 10) return GRID_SIZE / 10;
  if (z >= 5) return GRID_SIZE / 5;
  if (z >= 2) return GRID_SIZE / 2;
  if (z <= 0.1) return GRID_SIZE * 8;
  if (z <= 0.25) return GRID_SIZE * 4;
  if (z <= 0.5) return GRID_SIZE * 2;
  return GRID_SIZE;
}

function onSidebarNodePointerDragStart(nodeType: NodeType, clientX: number, clientY: number) {
  sidebarNodeDrag.value = { nodeType, clientX, clientY };
}

function onSidebarNodePointerDragMove(clientX: number, clientY: number) {
  if (!sidebarNodeDrag.value) return;
  sidebarNodeDrag.value = { ...sidebarNodeDrag.value, clientX, clientY };
}

function onSidebarNodePointerDragEnd(clientX: number, clientY: number) {
  const drag = sidebarNodeDrag.value;
  sidebarNodeDrag.value = null;
  if (!drag || !isClientPointInCanvas(clientX, clientY)) return;
  const point = canvasPointFromClient(clientX, clientY);
  if (!point) return;
  sidebar.createNodeAt(drag.nodeType, point.x, point.y, currentSnapSize());
}

function onSidebarNodePointerDragCancel() {
  sidebarNodeDrag.value = null;
}

function createFreeLineAtClient(clientX: number, clientY: number) {
  if (!isClientPointInCanvas(clientX, clientY)) return;
  const point = canvasPointFromClient(clientX, clientY);
  if (!point) return;
  const ss = currentSnapSize();
  const cx = snapToGrid(point.x, ss);
  const cy = snapToGrid(point.y, ss);
  const defLen = snapToGrid(120, ss);
  model.addFreeLine(cx - defLen / 2, cy, cx + defLen / 2, cy);
}

function onSidebarLinePointerDragStart(clientX: number, clientY: number) {
  sidebarLineDrag.value = { clientX, clientY };
}

function onSidebarLinePointerDragMove(clientX: number, clientY: number) {
  if (!sidebarLineDrag.value) return;
  sidebarLineDrag.value = { clientX, clientY };
}

function onSidebarLinePointerDragEnd(clientX: number, clientY: number) {
  const drag = sidebarLineDrag.value;
  sidebarLineDrag.value = null;
  if (!drag) return;
  createFreeLineAtClient(clientX, clientY);
}

function onSidebarLinePointerDragCancel() {
  sidebarLineDrag.value = null;
}
function onCanvasWheel(event: WheelEvent, rect: DOMRect) {
  handleWheel(event, rect);
}
function onPanMove(panX: number, panY: number) {
  viewport.value.panX = panX;
  viewport.value.panY = panY;
}

function onLabelCommit(text: string) {
  if (editingNodeId.value) model.updateNode(editingNodeId.value, { label: text });
  cancelEditing();
}

function cancelEditing() {
  const restoreFocus = editingNodeId.value && document.activeElement?.matches('.editor-input')
    && containerRef.value?.contains(document.activeElement);
  editingNodeId.value = null;
  if (restoreFocus) nextTick(() => {
    if (document.activeElement === document.body) containerRef.value?.focus({ preventScroll: true });
  });
}

function commitEditing() {
  if (editingNodeId.value && document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

const selectedNodeColor = computed(() => {
  const id = selectedNodeId.value;
  if (!id) return DEFAULT_COLOR;
  const n = model.getNode(id);
  return n?.style?.backgroundColor ?? DEFAULT_COLOR;
});

function onPickNodeColor(color: string) {
  const id = selectedNodeId.value;
  if (!id) return;
  const node = model.getNode(id);
  const backgroundColor = color === DEFAULT_COLOR ? undefined : color;
  if (node && node.style?.backgroundColor !== backgroundColor) model.updateNode(id, { style: { ...node.style, backgroundColor } });
}

function onEdgeRemove(edgeId: string) {
  model.removeEdge(edgeId);
}

const selectedEdgeOrLineColor = computed(() => {
  if (selectedFreeLineId.value) {
    const fl = model.getFreeLine(selectedFreeLineId.value);
    return fl?.style?.strokeColor ?? EDGE_DEFAULT_COLOR;
  }
  const id = selectedEdgeId.value;
  if (!id) return EDGE_DEFAULT_COLOR;
  const e = model.getEdge(id);
  return e?.style?.strokeColor ?? EDGE_DEFAULT_COLOR;
});

function onPickEdgeOrLineColor(color: string) {
  const strokeColor = color === EDGE_DEFAULT_COLOR ? undefined : color;
  if (selectedFreeLineId.value) {
    const line = model.getFreeLine(selectedFreeLineId.value);
    if (line && line.style?.strokeColor !== strokeColor) model.updateLine(line.id, { style: { ...line.style, strokeColor } });
  } else if (selectedEdgeId.value) {
    const edge = model.getEdge(selectedEdgeId.value);
    if (edge && edge.style?.strokeColor !== strokeColor) model.updateEdge(edge.id, { style: { ...edge.style, strokeColor } });
  }
}
</script>

<style scoped>
.flowchart-container {
  display: flex;
  width: 100%;
  height: 100vh;
  overflow: hidden;
  position: relative;
  outline: none;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

.canvas-area {
  flex: 1;
  display: flex;
  position: relative;
  overflow: hidden;
}

.canvas-notice {
  position: absolute;
  top: 8px;
  left: 8px;
  padding: 6px 10px;
  color: var(--fc-editor-text);
  background: var(--fc-editor-bg);
  z-index: 50;
}
.flowchart-container:focus-visible { outline: 2px solid var(--fc-editor-focus-border); outline-offset: -2px; }

.canvas-toolbar {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 50;
}

.sidebar-drag-ghost {
  position: fixed;
  z-index: 1000;
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 44px;
  min-height: 40px;
  padding: 8px 10px;
  border: 1px solid var(--fc-sidebar-border, #ddd);
  border-radius: 4px;
  background: var(--fc-sidebar-bg, #f5f5f5);
  color: var(--fc-sidebar-label-color, #333);
  box-shadow: 0 8px 22px rgb(0 0 0 / 18%);
  opacity: 0.82;
  pointer-events: none;
  transform: translate(-50%, -50%);
}

.sidebar-drag-ghost-icon {
  flex-shrink: 0;
}

.sidebar-drag-ghost-label {
  font-size: 12px;
  color: var(--fc-sidebar-label-color, #333);
  white-space: nowrap;
}

.canvas-tb-btn {
  width: 28px;
  height: 28px;
  border: 1px solid var(--fc-sidebar-border, #ddd);
  border-radius: 4px;
  background: var(--fc-bar-bg, #fff);
  color: var(--fc-sidebar-label-color, #333);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  transition: background 0.15s, opacity 0.15s;
  opacity: 0.9;
}

.canvas-tb-btn:hover:not(:disabled) {
  background: var(--fc-sidebar-item-hover-bg, #e8e8e8);
  opacity: 1;
}

.canvas-tb-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.canvas-tb-delete:hover:not(:disabled) {
  background: #fee2e2;
  color: #dc2626;
}
</style>
