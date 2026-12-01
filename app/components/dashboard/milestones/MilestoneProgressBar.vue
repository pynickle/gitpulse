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
    :class="{ 'milestone-progress--compact': compact }"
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
  background: var(--gitpulse-surface-hover);
  overflow: hidden;

  &--compact {
    height: 6px;
  }
}

.milestone-progress__fill {
  height: 100%;
  border-radius: 999px;
  background: var(--gitpulse-success);
  transition: width 0.2s ease;
}
</style>
