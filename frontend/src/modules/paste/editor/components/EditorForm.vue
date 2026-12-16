<template>
  <ShareSettings v-model:is-public="formData.is_public" v-model:expiry="formData.expiry_time" v-model:password="formData.password"
    :data-update-blocked="Boolean(formData.remark || formData.customLink || formData.max_views) || undefined"
    :disabled="!hasPermission || isSubmitting" :invalid="!!slugError">
    <label class="option-field">
      {{ $t("markdown.form.remark") }}
      <input type="text" class="form-input" v-model="formData.remark" :disabled="!hasPermission" />
    </label>
    <label class="option-field">
      {{ $t("markdown.form.customLink") }}
      <input type="text" class="form-input" v-model="formData.customLink" :disabled="!hasPermission" @input="validateCustomLink" />
      <span v-if="slugError" role="alert" class="text-red-500">{{ slugError }}</span>
    </label>
    <label class="option-field">
      {{ $t("markdown.form.maxViews") }}
      <input type="number" min="0" step="1" inputmode="numeric" class="form-input" v-model.number="formData.max_views" @input="validateMaxViews" :disabled="!hasPermission" />
    </label>
    <template #submit>
      <button v-if="hasPermission" type="button" class="btn-primary" @click="handleSubmit" :disabled="isSubmitting">
        {{ isSubmitting ? $t("markdown.form.creating") : $t("markdown.form.createShare") }} <IconArrowRight />
      </button>
      <router-link v-else class="btn-primary" to="/admin">{{ $t("workspace.login") }} <IconArrowRight /></router-link>
    </template>
  </ShareSettings>
</template>

<script setup>
import { ref, reactive } from "vue";
import ShareSettings from "@/components/common/ShareSettings.vue";
import { IconArrowRight } from "@/components/icons";
import { useI18n } from "vue-i18n";

const { t } = useI18n();

// Props
defineProps({
  hasPermission: {
    type: Boolean,
    default: false,
  },
  isSubmitting: {
    type: Boolean,
    default: false,
  },
});

// Emits
const emit = defineEmits(["submit"]);

// 表单数据
const formData = reactive({
  remark: "",
  customLink: "",
  password: "",
  expiry_time: "0",
  max_views: 0,
  is_public: false,
});

// 验证错误
const slugError = ref("");

// 验证自定义链接后缀格式
const validateCustomLink = () => {
  slugError.value = "";

  if (!formData.customLink) {
    return true;
  }

  const slugRegex = /^[a-zA-Z0-9._-]+$/;
  if (!slugRegex.test(formData.customLink)) {
    slugError.value = t("markdown.validation.slugInvalid");
    return false;
  }

  return true;
};

// 验证最大查看次数
const validateMaxViews = (event) => {
  const value = event.target.value;

  if (value < 0) {
    formData.max_views = 0;
    return;
  }

  if (isNaN(value) || value === "") {
    formData.max_views = 0;
  } else {
    formData.max_views = parseInt(value);
  }
};

const handleSubmit = () => {
  if (!validateCustomLink()) {
    return;
  }

  emit("submit", { ...formData });
};

// 重置表单
const resetForm = () => {
  formData.remark = "";
  formData.customLink = "";
  formData.password = "";
  formData.expiry_time = "0";
  formData.max_views = 0;
  formData.is_public = false;
  slugError.value = "";
};

defineExpose({ handleSubmit, resetForm });
</script>
