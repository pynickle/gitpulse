<script setup lang="ts">
import { computed } from 'vue';

import { getMilestoneCompletionPercent } from '#shared/utils/milestones';

const {
  openIssues,
  closedIssues,
  compact = false,
} = defineProps<{
  openIssues: number;
  closedIssues: number;
  compact?: boolean;
}>();

const percent = computed(() => getMilestoneCompletionPercent(openIssues, closedIssues));
</script>

<template>
  <div
    class="milestone-progress"
    :class="{
      'milestone-progress--compact': compact,
      'milestone-progress--empty': percent === 0,
    }"
    role="progressbar"
    :aria-valuenow="percent"
    aria-valuemin="0"
    aria-valuemax="100"
  >
    <div class="milestone-progress__fill" :style="{ width: `${percent}%` }" />
  </div>
</template>

<style scoped lang="scss">
.milestone-progress {
  width: 100%;
  height: 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--gitpulse-text-muted) 10%, var(--gitpulse-surface));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--gitpulse-border) 82%, transparent);
  overflow: clip;

  &--compact {
    height: 6px;
  }

  &--empty {
    background: color-mix(in srgb, var(--gitpulse-text-muted) 16%, var(--gitpulse-surface));
  }
}

.milestone-progress__fill {
  height: 100%;
  border-radius: 999px;
  background: var(--gitpulse-success);
  transition: width 0.2s ease;
}
</style>
