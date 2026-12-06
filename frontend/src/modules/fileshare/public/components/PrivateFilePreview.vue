<template>
  <section class="mb-6">
    <h1 class="text-xl font-bold">{{ file.filename }}</h1>
    <p v-if="error" role="alert">{{ error }}</p>
    <img v-else-if="url && kind === 'image'" :src="url" :alt="file.filename" class="max-w-full" />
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
const kind = computed(() => {
  const mime = props.file.mimetype || "";
  if (mime === "application/pdf") return "pdf";
  const family = mime.split("/")[0];
  return ["image", "audio", "video", "text"].includes(family) ? family : null;
});

watch(() => props.file, async (file, previous, cleanup) => {
  const controller = new AbortController();
  let objectUrl;
  cleanup(() => {
    controller.abort();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  });
  url.value = text.value = error.value = "";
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
  }
}, { immediate: true });
</script>
