import type { FlowchartNode, FlowchartEdge, FreeLine } from '../types';

export const clipboardType = 'application/x-xiaodao-flowchart+json';
export type ClipboardItem = { kind: 'node'; value: FlowchartNode }
  | { kind: 'edge'; value: FlowchartEdge }
  | { kind: 'line'; value: FreeLine };

export function readClipboardItem(text: string): ClipboardItem | null {
  try {
    const item = JSON.parse(text);
    const v = item?.value;
    if (!v || typeof v.id !== 'string') return null;
    const finite = (keys: string[]) => keys.every(k => Number.isFinite(v[k]));
    const anchor = (a: unknown) => ['top', 'bottom', 'left', 'right'].some(side => side === a);
    if (v.style != null && (typeof v.style !== 'object' || Object.entries(v.style).some(([k, val]) =>
      k.endsWith('Color') ? typeof val !== 'string' : typeof val !== 'number' || !Number.isFinite(val)))) return null;
    if (item.kind === 'node' && ['rectangle', 'ellipse', 'diamond', 'parallelogram', 'text'].includes(v.type)
      && finite(['x', 'y', 'width', 'height']) && v.width >= 0 && v.height >= 0 && typeof v.label === 'string') return item;
    if (item.kind === 'edge' && typeof v.sourceNodeId === 'string' && typeof v.targetNodeId === 'string'
      && anchor(v.sourceAnchor) && anchor(v.targetAnchor) && (v.label == null || typeof v.label === 'string')) return item;
    if (item.kind === 'line' && finite(['x1', 'y1', 'x2', 'y2'])) return item;
  } catch { /* Other applications may supply an incompatible clipboard payload. */ }
  return null;
}
