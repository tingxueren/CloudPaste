<template>
  <button type="button" role="switch" :aria-checked="isPublic" :aria-label="label"
    class="inline-flex items-center gap-2 rounded-full focus-visible:ring-2 focus-visible:ring-primary-500"
    @click.stop="$emit('toggle')">
    <span class="inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors"
      :class="isPublic ? 'bg-primary-600' : darkMode ? 'bg-gray-700' : 'bg-gray-200'">
      <span class="inline-block h-4 w-4 rounded-full bg-white transition-transform"
        :class="isPublic ? 'translate-x-6' : 'translate-x-1'" />
    </span>
    <span class="whitespace-nowrap text-xs" :class="darkMode ? 'text-gray-300' : 'text-gray-700'">{{ isPublic ? '公开' : '私密' }}</span>
  </button>
</template>

<script setup>
defineProps({ isPublic: Boolean, darkMode: Boolean, label: { type: String, required: true } });
defineEmits(['toggle']);
</script>
