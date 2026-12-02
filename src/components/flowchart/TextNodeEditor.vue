<template>
  <div
    class="text-editor-overlay"
    :style="editorStyle"
  >
    <textarea
      ref="inputRef"
      v-model="editText"
      class="editor-input"
      :style="inputStyle"
      :rows="rows"
      @keydown.enter.exact="onEnter"
      @keydown.escape="onEscape"
      @blur="commit"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, nextTick } from 'vue';
import './style/theme.css';
import type { CanvasViewport } from './types';

const props = defineProps<{
  cx: number;
  cy: number;
  width: number;
  text: string;
  fontSize?: number;
  viewport: CanvasViewport;
}>();

const emit = defineEmits<{
  commit: [text: string];
  cancel: [];
}>();

const editText = ref(props.text);
const inputRef = ref<HTMLTextAreaElement | null>(null);

const editorStyle = computed(() => {
  const { panX, panY, zoom } = props.viewport;
  const w = Math.max(props.width * zoom, 80);
  return {
    left: `${props.cx * zoom + panX}px`,
    top: `${props.cy * zoom + panY}px`,
    width: `${w}px`,
    transform: 'translate(-50%, -50%)',
  };
});

const inputStyle = computed(() => ({
  fontSize: `${(props.fontSize ?? 14) * props.viewport.zoom}px`,
}));

const rows = computed(() => {
  return Math.max(1, (editText.value.match(/\n/g) || []).length + 1);
});

function onEnter(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  commit();
}

function onEscape(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return;
  event.stopPropagation();
  emit('cancel');
}

function commit() {
  if (editText.value !== props.text) {
    emit('commit', editText.value);
  } else {
    emit('cancel');
  }
}

onMounted(async () => {
  await nextTick();
  inputRef.value?.focus();
  inputRef.value?.select();
});
</script>

<style scoped>
.text-editor-overlay {
  position: absolute;
  z-index: 100;
  pointer-events: auto;
}

.editor-input {
  width: 100%;
  border: 2px solid var(--fc-editor-focus-border);
  border-radius: 2px;
  padding: 4px 8px;
  display: block;
  outline: none;
  font-family: inherit;
  line-height: 1.4;
  box-sizing: border-box;
  background: var(--fc-editor-bg);
  text-align: center;
  color: var(--fc-editor-text);
  resize: none;
  overflow: hidden;
}
</style>
