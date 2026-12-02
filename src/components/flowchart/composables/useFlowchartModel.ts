import { computed, isReactive, ref, shallowRef, toRaw, watch, type ComputedRef, type Ref } from 'vue';
import type { AnchorPosition, FlowchartData, FlowchartEdge, FlowchartNode, FreeLine, NodeType } from '../types';
import { MIN_NODE_WIDTH, MIN_NODE_HEIGHT } from '../types';
import { generateId } from '../utils/idGenerator';

type Item = FlowchartNode | FlowchartEdge | FreeLine;
type Connection = Pick<FlowchartEdge, 'sourceNodeId' | 'sourceAnchor' | 'targetNodeId' | 'targetAnchor'>;

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function sameItems<T>(a: T[] = [], b: T[] = []): boolean {
  return a === b || (a.length === b.length && a.every((v, i) => v === b[i] || JSON.stringify(v) === JSON.stringify(b[i])));
}

function sameGraph(a: FlowchartData, b: FlowchartData) {
  return sameItems(a.nodes, b.nodes) && sameItems(a.edges, b.edges) && sameItems(a.freeLines, b.freeLines);
}

export function useFlowchartModel(
  modelValue: Ref<FlowchartData>,
  emit: (value: FlowchartData) => void,
  documentKey: Ref<string | number | undefined>,
) {
  // Keep history isolated from the mutable objects supplied to the host. Vue
  // tracks deep host edits per item, so moving one node need not clone the rest.
  const snapshots = new WeakMap<Item, ComputedRef<Item>>();
  const published = new WeakMap<Item, Item>();
  const originals = new WeakMap<Item, Item>();

  function snapshot<T extends Item>(value: T): T {
    const read = () => {
      const cloned = copy(value);
      // Older releases could create a zero-height text template at minimum zoom.
      if ('type' in cloned) {
        if (cloned.width <= 0) cloned.width = MIN_NODE_WIDTH;
        if (cloned.height <= 0) cloned.height = MIN_NODE_HEIGHT;
      }
      const original = originals.get(toRaw(value));
      if (original && JSON.stringify(original) === JSON.stringify(cloned)) return original as T;
      if (original && published.get(original) === toRaw(value)) published.delete(original);
      return cloned;
    };
    if (!isReactive(value)) return read();
    let item = snapshots.get(value);
    if (!item) {
      item = computed(read);
      snapshots.set(value, item);
    }
    return item.value as T;
  }

  function externalItem<T extends Item>(value: T): T {
    let item = published.get(value);
    if (!item) {
      item = copy(value);
      published.set(value, item);
      originals.set(item, value);
    }
    return item as T;
  }

  function mapGraph(data: FlowchartData, map: <T extends Item>(item: T) => T): FlowchartData {
    const result = { ...data, nodes: data.nodes.map(map), edges: data.edges.map(map) };
    if (data.freeLines) result.freeLines = data.freeLines.map(map);
    return result;
  }

  const incoming = computed(() => mapGraph(modelValue.value, snapshot));
  const internalData = shallowRef(incoming.value);
  const history = shallowRef([internalData.value]);
  const index = ref(0);
  const canUndo = computed(() => index.value > 0);
  const canRedo = computed(() => index.value + 1 < history.value.length);
  let gestureStart: FlowchartData | null = null;
  let lastEmission: FlowchartData | undefined;
  const externalRevision = ref(0);
  const documentRevision = ref(0);

  function record(data: FlowchartData) {
    history.value = [...history.value.slice(Math.max(0, index.value - 48), index.value + 1), data];
    index.value = history.value.length - 1;
  }

  function publish(data: FlowchartData, restoring = false) {
    // A host can still hold and mutate an item removed from the current document.
    if (restoring) {
      for (const item of [...data.nodes, ...data.edges, ...(data.freeLines ?? [])]) published.delete(item);
    }
    internalData.value = data;
    lastEmission = mapGraph(data, externalItem);
    emit(lastEmission);
  }

  function commit(data: FlowchartData) {
    if (!gestureStart) record(data);
    publish(data);
  }

  function beginGesture() {
    gestureStart ??= internalData.value;
  }

  function endGesture(cancel = false) {
    const start = gestureStart;
    gestureStart = null;
    if (!start || sameGraph(start, internalData.value)) return;
    if (cancel) publish(start, true);
    else record(internalData.value);
  }

  function undo() {
    endGesture();
    if (canUndo.value) publish(history.value[--index.value]!, true);
  }

  function redo() {
    endGesture();
    if (canRedo.value) publish(history.value[++index.value]!, true);
  }

  let previousInput = modelValue.value;
  watch([incoming, documentKey], ([data, key], [, oldKey]) => {
    const current = internalData.value;
    const replacement = toRaw(modelValue.value) !== lastEmission && modelValue.value !== previousInput;
    previousInput = modelValue.value;
    const switched = key !== oldKey || (key === undefined && replacement);
    if (!switched && sameGraph(current, data)) return;
    gestureStart = null;
    externalRevision.value++;
    internalData.value = data;
    if (switched) {
      documentRevision.value++;
      history.value = [data];
      index.value = 0;
    } else {
      record(data);
    }
  });

  const nodeMap = computed(() => new Map(internalData.value.nodes.map(n => [n.id, n])));
  const edgeMap = computed(() => new Map(internalData.value.edges.map(e => [e.id, e])));
  const getNode = (id: string) => nodeMap.value.get(id);
  const getEdge = (id: string) => edgeMap.value.get(id);
  const getFreeLine = (id: string) => internalData.value.freeLines?.find(line => line.id === id);

  function updateNode(id: string, changes: Partial<FlowchartNode>) {
    const data = internalData.value;
    const node = getNode(id);
    if (!node || !(Object.keys(changes) as (keyof FlowchartNode)[]).some(k => node[k] !== changes[k])) return;
    commit({ ...data, nodes: data.nodes.map(n => n === node ? { ...n, ...changes } : n) });
  }

  function insertNode(source: Omit<FlowchartNode, 'id'>) {
    const data = internalData.value;
    const node = { ...source, id: generateId(),
      width: Math.max(MIN_NODE_WIDTH, source.width), height: Math.max(MIN_NODE_HEIGHT, source.height) };
    commit({ ...data, nodes: [...data.nodes, node] });
    return node.id;
  }

  function addNode(type: NodeType, x: number, y: number, width: number, height: number, label = '') {
    return insertNode({ type, x, y, width, height, label, style: {} });
  }

  function removeNode(id: string) {
    const data = internalData.value;
    if (getNode(id)) commit({ ...data, nodes: data.nodes.filter(n => n.id !== id),
      edges: data.edges.filter(e => e.sourceNodeId !== id && e.targetNodeId !== id) });
  }

  function validConnection(edge: Connection, replacing?: string) {
    return edge.sourceNodeId !== edge.targetNodeId && getNode(edge.sourceNodeId) && getNode(edge.targetNodeId)
      && !internalData.value.edges.some(e => e.id !== replacing && e.sourceNodeId === edge.sourceNodeId
        && e.targetNodeId === edge.targetNodeId && e.sourceAnchor === edge.sourceAnchor && e.targetAnchor === edge.targetAnchor);
  }

  function insertEdge(connection: Connection, source?: FlowchartEdge) {
    if (!validConnection(connection)) return null;
    const data = internalData.value;
    const edge = { ...source, ...connection, id: generateId() };
    commit({ ...data, edges: [...data.edges, edge] });
    return edge.id;
  }

  function addEdge(sourceNodeId: string, sourceAnchor: AnchorPosition, targetNodeId: string, targetAnchor: AnchorPosition) {
    return insertEdge({ sourceNodeId, sourceAnchor, targetNodeId, targetAnchor });
  }

  function updateEdge(id: string, changes: Partial<FlowchartEdge>) {
    const data = internalData.value;
    const edge = getEdge(id);
    if (!edge) return;
    if (!(Object.keys(changes) as (keyof FlowchartEdge)[]).some(k => edge[k] !== changes[k])) return;
    const updated = { ...edge, ...changes };
    if (('targetNodeId' in changes || 'sourceNodeId' in changes || 'sourceAnchor' in changes || 'targetAnchor' in changes)
      && !validConnection(updated, id)) return;
    commit({ ...data, edges: data.edges.map(e => e === edge ? updated : e) });
  }

  function removeEdge(id: string) {
    const data = internalData.value;
    if (getEdge(id)) commit({ ...data, edges: data.edges.filter(e => e.id !== id) });
  }

  function insertLine(line: FreeLine) {
    const data = internalData.value;
    commit({ ...data, freeLines: [...(data.freeLines ?? []), line] });
    return line.id;
  }

  function addFreeLine(x1: number, y1: number, x2: number, y2: number) {
    return insertLine({ id: generateId(), x1, y1, x2, y2 });
  }

  function updateLine(id: string, changes: Partial<FreeLine>) {
    const data = internalData.value;
    const line = getFreeLine(id);
    if (!line || !(Object.keys(changes) as (keyof FreeLine)[]).some(k => line[k] !== changes[k])) return;
    commit({ ...data, freeLines: data.freeLines!.map(l => l === line ? { ...l, ...changes } : l) });
  }

  function removeFreeLine(id: string) {
    const data = internalData.value;
    if (getFreeLine(id)) commit({ ...data, freeLines: data.freeLines!.filter(l => l.id !== id) });
  }

  return { internalData, externalRevision, documentRevision, canUndo, canRedo, undo, redo, beginGesture, endGesture,
    addNode, insertNode, getNode, updateNode, removeNode, addEdge, insertEdge, getEdge, updateEdge, removeEdge,
    addFreeLine, insertLine, getFreeLine, updateLine, removeFreeLine };
}
