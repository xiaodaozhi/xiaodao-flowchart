<template>
  <g
    :data-edge-id="edge.id"
    class="flowchart-edge"
    :class="{ selected: isSelected }"
  >
    <!-- Hit area (wider invisible path) -->
    <path
      :d="pathD"
      fill="none"
      stroke="transparent"
      :stroke-width="hitWidth"
      style="cursor: pointer;"
    />
    <!-- Visible edge path -->
    <path
      :d="pathD"
      fill="none"
      :stroke="edgeColor"
      :stroke-width="edge.style?.strokeWidth ?? 2"
      stroke-linecap="round"
      :marker-end="markerUrl"
      class="edge-path"
    />
    <!-- Edge label -->
    <text
      v-if="edge.label"
      :x="labelPoint.x"
      :y="labelPoint.y"
      text-anchor="middle"
      dominant-baseline="central"
      font-size="12"
      :fill="'var(--fc-edge-label-fill)'"
      style="pointer-events: none;"
    >
      {{ edge.label }}
    </text>
  </g>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import './style/theme.css';
import type { FlowchartEdge } from './types';
import type { Point } from './utils/geometry';
import { routeLabelPoint } from './utils/edgeRouting';

const props = defineProps<{
  edge: FlowchartEdge;
  points: Point[];
  pathD: string;
  isSelected: boolean;
  markerUrl?: string;
}>();

const edgeColor = computed(() => props.edge.style?.strokeColor ?? '#555555');
const strokeWidth = computed(() => props.edge.style?.strokeWidth ?? 2);
const hitWidth = computed(() => Math.max(strokeWidth.value + 8, 14));

const labelPoint = computed(() => routeLabelPoint(props.points));
</script>

<style scoped>
.flowchart-edge {
  cursor: pointer;
}
</style>
