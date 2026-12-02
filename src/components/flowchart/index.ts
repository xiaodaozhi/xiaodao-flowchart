import type { ComponentOptionsMixin, DefineComponent } from 'vue';
import Container from './FlowchartContainer.vue';
import type { FlowchartData, Theme, Locale } from './types';

// Use the public Vue 3.3 component signature in the shipped declaration.
export interface FlowchartProps {
  modelValue?: FlowchartData;
  editable?: boolean;
  documentKey?: string | number;
  idPrefix?: string;
  theme?: Theme;
  locale?: Locale;
  mobile?: boolean;
  width?: string | number;
  height?: string | number;
}

type Events = {
  'update:modelValue': (data: FlowchartData) => void;
  nodeSelect: (id: string | null) => void;
  edgeSelect: (id: string | null) => void;
  nodeDblClick: (id: string) => void;
};

export const FlowchartContainer = Container as unknown as DefineComponent<
  FlowchartProps, {}, {}, {}, {}, ComponentOptionsMixin, ComponentOptionsMixin, Events
>;
export default FlowchartContainer;
export type {
  FlowchartData,
  FlowchartNode,
  FlowchartEdge,
  FreeLine,
  FreeLineStyle,
  NodeType,
  AnchorPosition,
  NodeStyle,
  EdgeStyle,
  SidebarNodeTemplate,
  Theme,
  Locale,
} from './types/index';
