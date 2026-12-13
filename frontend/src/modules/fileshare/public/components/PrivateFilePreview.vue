<template>
  <section class="private-preview mb-6">
    <h1 class="text-xl font-bold">{{ file.filename }}</h1>
    <div v-if="error" role="alert">
      <p>{{ error }}</p>
      <button type="button" class="text-primary-600 dark:text-primary-400" @click="retry">{{ $t("common.retry") }}</button>
    </div>
    <p v-else-if="loading" role="status">{{ $t('common.loading') }}</p>
    <img @error="error = $t('fileView.actions.previewFailed')" v-else-if="url && kind === 'image'" :src="url" :alt="file.filename" class="max-w-full" />
    <video v-else-if="url && kind === 'video'" :src="url" controls class="max-w-full" />
    <audio v-else-if="url && kind === 'audio'" :src="url" controls />
    <iframe v-else-if="url && kind === 'pdf'" :src="url" :title="file.filename" sandbox class="w-full h-96" />
    <pre v-else-if="kind === 'text'" class="whitespace-pre-wrap">{{ text }}</pre>
  </section>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { fetchPrivateFile } from "../../privateFile.js";

const props = defineProps({ file: { type: Object, required: true } });
const url = ref("");
const text = ref("");
const error = ref("");
const attempt = ref(0);
const loading = ref(false);
function retry() {
  if (error.value) attempt.value++;
}
defineExpose({ retry });
const kind = computed(() => {
  const mime = props.file.mimetype || "";
  if (mime === "application/pdf") return "pdf";
  const family = mime.split("/")[0];
  return ["image", "audio", "video", "text"].includes(family) ? family : null;
});

watch([() => props.file, attempt], async ([file], previous, cleanup) => {
  const controller = new AbortController();
  let objectUrl;
  cleanup(() => {
    controller.abort();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  });
  url.value = text.value = error.value = "";
  loading.value = !!kind.value;
  if (!kind.value) return;
  try {
    const blob = await fetchPrivateFile(file, controller.signal);
    if (controller.signal.aborted) return;
    if (kind.value === "text") {
      const content = await blob.text();
      if (!controller.signal.aborted) text.value = content;
    } else {
      objectUrl = URL.createObjectURL(blob);
      url.value = objectUrl;
    }
  } catch (failure) {
    if (!controller.signal.aborted) error.value = failure.message;
  } finally {
    if (!controller.signal.aborted) loading.value = false;
  }
}, { immediate: true });
</script>
