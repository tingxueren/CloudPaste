<template>
  <div class="editor-container workspace" :data-update-blocked="Boolean(editorContent || draftTitle || isSubmitting) || undefined">
    <input type="file" ref="markdownImporter" accept=".txt,.md,.markdown,.mdown,.mkd" hidden @change="importMarkdownFile" />
    <div class="workspace-heading">
      <h2>{{ t("workspace.text") }}</h2>
      <router-link v-if="authStore.hasTextManagePermission" to="/admin/text-management" class="history-link">
        <IconClock />{{ t("workspace.myText") }}
      </router-link>
    </div>
    <PermissionManager
      :dark-mode="darkMode"
      permission-type="text"
      :permission-required-text="$t('markdown.permissionRequired')"
      :login-auth-text="$t('markdown.loginOrAuth')"
      @permission-change="handlePermissionChange"
      @navigate-to-admin="navigateToAdmin"
    />
    <div class="compose-grid">
      <section class="composer surface" @input.capture.once="firstInput?.()" :class="{ 'show-formatting': showFormatting }" @keydown.exact.ctrl.enter.prevent="submitShortcut" @keydown.exact.meta.enter.prevent="submitShortcut">
        <div class="composer-top">
          <div class="choice">
            <button type="button" :aria-pressed="isPlainTextMode" @click="!isPlainTextMode && toggleEditorMode()">{{ t('workspace.plain') }}</button>
            <button type="button" :aria-pressed="!isPlainTextMode" @click="isPlainTextMode && toggleEditorMode()">Markdown</button>
          </div>
          <button v-if="isPlainTextMode" type="button" class="paste-action" @click="pasteClipboard">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="8" y="2" width="8" height="5" rx="2"/><path d="M7 4H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M8 12h8m-8 5h5"/></svg>
            {{ t('workspace.paste') }}
          </button>
          <button v-else class="format-toggle md:hidden" type="button" :aria-expanded="showFormatting" @click="showFormatting = !showFormatting">
            {{ t("workspace.format") }} <IconChevronDown />
          </button>
        </div>
        <input v-model="draftTitle" class="draft-title" :aria-label="t('markdown.form.title')" :placeholder="t('workspace.title')" />
        <VditorUnified
          ref="editorRef"
          :dark-mode="darkMode"
          :is-plain-text-mode="isPlainTextMode"
          :placeholder="isPlainTextMode ? t('workspace.placeholder') : t('markdown.editorPlaceholder')"
          v-model="editorContent"
          @editor-ready="handleEditorReady"
          @content-change="handleContentChange"
          @import-file="triggerImportFile"
          @clear-content="clearEditorContent"
          @show-copy-formats="showCopyFormatsMenu"
        />
        <div class="composer-foot">
          <span>{{ t('workspace.count', { count: editorContent.length }) }}</span>
          <span v-if="editorContent && editorContent === draftContent" class="draft-note"><IconCheck />{{ t('workspace.draft') }}</span>
          <div class="editor-tools">
            <button type="button" @click="triggerImportFile" :aria-label="t('workspace.insert')" :title="t('workspace.insert')"><IconUpload /></button>
            <button type="button" @click="copyText" :disabled="!editorContent" :aria-label="t('workspace.copy')" :title="t('workspace.copy')"><IconCopy /></button>
          </div>
        </div>
      </section>
      <EditorForm
        ref="formRef"
        :has-permission="hasPermission"
        :is-submitting="isSubmitting"
        @submit="saveContent({ ...$event, title: draftTitle })"
      />
    </div>

    <!-- 分享链接组件 -->
    <ShareLinkBox
      ref="shareLinkRef"
      :dark-mode="darkMode"
      :label="t('markdown.shareLink')"
      :share-link="shareLink"
      :copy-tooltip="t('markdown.copyLink')"
      :copy-success-text="t('markdown.linkCopied')"
      :copy-failure-text="t('markdown.copyFailed')"
      :show-qr-button="true"
      :qr-tooltip="t('markdown.showQRCode')"
      :secondary-link="rawShareLink"
      :secondary-tooltip="t('markdown.copyRawLink')"
      :secondary-success-text="t('markdown.rawLinkCopied')"
      :secondary-failure-text="t('markdown.copyFailed')"
      :show-countdown="true"
      :countdown-seconds="15"
      :countdown-formatter="formatCountdownText"
      @show-qr-code="showQRCode"
      @status-message="handleStatusMessage"
      @countdown-end="handleCountdownEnd"
    />

    <!-- 二维码弹窗组件 -->
    <QRCodeModal :visible="showQRCodeModal" :share-link="shareLink" @close="closeQRCodeModal" @status-message="handleStatusMessage" />

    <!-- 复制格式菜单组件 -->
    <CopyFormatMenu
      :visible="copyFormatMenuVisible"
      :position="copyFormatMenuPosition"
      :editor="currentEditor"
      :dark-mode="darkMode"
      @close="closeCopyFormatMenu"
      @status-message="handleStatusMessage"
    />
  </div>
</template>

<script setup>
import { phase } from "@/utils/localTiming.js";
const firstInput = phase("editor.input", 0);
import { ref, computed, onBeforeUnmount, nextTick } from "vue";
import { useEventListener, useLocalStorage, useTimeoutFn } from "@vueuse/core";
import { useI18n } from "vue-i18n";
import { useAuthStore } from "@/stores/authStore";
import { usePasteService } from "@/modules/paste/services/pasteService.js";
import { useGlobalMessage } from "@/composables/core/useGlobalMessage.js";
import { createLogger } from "@/utils/logger.js";

// 导入子组件
import { IconClock, IconCheck, IconUpload, IconCopy, IconChevronDown } from "@/components/icons";
import VditorUnified from "@/components/common/VditorUnified.vue";
import PermissionManager from "@/components/common/PermissionManager.vue";
import EditorForm from "@/modules/paste/editor/components/EditorForm.vue";
import ShareLinkBox from "@/components/common/ShareLinkBox.vue";
import QRCodeModal from "@/modules/paste/editor/components/QRCodeModal.vue";
import CopyFormatMenu from "@/modules/paste/editor/components/CopyFormatMenu.vue";

const { t } = useI18n();
const log = createLogger("MarkdownEditor");

// 使用认证Store
const authStore = useAuthStore();
const pasteService = usePasteService();
const { showSuccess, showError, showWarning, showInfo } = useGlobalMessage();

// Props
const props = defineProps({
  darkMode: {
    type: Boolean,
    default: false,
  },
});

// 组件引用
const editorRef = ref(null);
const formRef = ref(null);
const shareLinkRef = ref(null);
const markdownImporter = ref(null);

// 状态变量
const isSubmitting = ref(false);
const shareLink = ref("");
const currentSharePassword = ref("");
const draftContent = useLocalStorage("cloudpaste-content", "", { flush: "sync" });

const rawShareLink = computed(() => {
  if (!shareLink.value) return "";
  const slug = shareLink.value.split("/").pop();
  return slug ? pasteService.getRawPasteUrl(slug, currentSharePassword.value || null) : "";
});

const formatCountdownText = (seconds) => t("markdown.linkExpireIn", { seconds });
const isPlainTextMode = useLocalStorage("cloudpaste-plain-text-mode", true);
const editorContent = ref(draftContent.value);
const draftTitle = ref("");
const showFormatting = ref(false);
const submitShortcut = (event) => {
  if (!event.isComposing && hasPermission.value && !isSubmitting.value) formRef.value?.handleSubmit();
};

const pasteClipboard = async () => {
  try {
    const content = await navigator.clipboard.readText();
    if (content && isPlainTextMode.value) editorRef.value?.insertPlainText(content);
    else showInfo(t("workspace.pasteDenied"));
  } catch {
    showInfo(t("workspace.pasteDenied"));
  }
};

const copyText = async () => {
  editorRef.value?.flushMarkdown();
  try {
    await navigator.clipboard.writeText(editorContent.value);
    showSuccess(t("workspace.copied"));
  } catch {
    showInfo(t("workspace.manualCopy"));
  }
};
const currentEditor = ref(null);

// 从Store获取权限状态的计算属性（文本分享创建权限）
const hasPermission = computed(() => authStore.hasTextSharePermission);

// 二维码弹窗状态
const showQRCodeModal = ref(false);

// 复制格式菜单状态
const copyFormatMenuVisible = ref(false);
const copyFormatMenuPosition = ref({ x: 0, y: 0 });

// 权限变化处理 - 当权限状态改变时执行相应的业务逻辑
const handlePermissionChange = (hasPermissionValue) => {
  log.debug("权限状态变化", hasPermissionValue);
  // 权限状态会自动更新，这里只需要记录日志
};

const handleEditorReady = (editor) => {
  currentEditor.value = editor;

  // 验证编辑器实例
  if (!editor || typeof editor.getValue !== "function" || typeof editor.getHTML !== "function") {
    log.error("Editor instance validation failed, missing required methods");
  }
};

const handleContentChange = (content) => {
  editorContent.value = content;
  scheduleDraft();
};

const handleStatusMessage = (payload) => {
  const message = typeof payload === "string" ? payload : payload?.message;
  const type = typeof payload === "object" && payload?.type ? payload.type : "info";

  if (!message) return;

  if (type === "error") {
    showError(message);
  } else if (type === "success") {
    showSuccess(message);
  } else if (type === "warning") {
    showWarning(message);
  } else {
    showInfo(message);
  }
};

const handleCountdownEnd = () => {
  shareLink.value = "";
  currentSharePassword.value = "";
};

// 导航到管理页面
const navigateToAdmin = () => {
  // 使用全局 routerUtils 进行导航
  import("@/router").then(({ routerUtils }) => {
    routerUtils.navigateTo("admin");
  });
};

// 编辑器模式切换
const toggleEditorMode = () => {
  isPlainTextMode.value = !isPlainTextMode.value;
  log.debug("切换编辑器模式:", isPlainTextMode.value ? t("markdown.switchToPlainText") : t("markdown.switchToMarkdown"));
};

// 触发文件导入
const triggerImportFile = () => {
  if (markdownImporter.value) {
    markdownImporter.value.click();
  }
};

// 导入Markdown文件
const importMarkdownFile = (event) => {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    const content = e.target.result;
    if (editorRef.value) {
      editorRef.value.setValue(content);
    }
    handleContentChange(content);
  };
  reader.readAsText(file);

  // 清空文件输入
  event.target.value = "";
};

// 清空编辑器内容
const clearEditorContent = () => {
  if (editorRef.value) {
    editorRef.value.clearContent();
  }
  editorContent.value = "";
};

// 根据当前工具栏按钮位置更新复制格式菜单的位置
const updateCopyFormatMenuPosition = () => {
  if (!copyFormatMenuVisible.value) {
    return;
  }

  const copyFormatBtn = document.querySelector('.vditor-toolbar .vditor-tooltipped[data-type="copy-formats"]');
  if (copyFormatBtn) {
    const rect = copyFormatBtn.getBoundingClientRect();
    copyFormatMenuPosition.value = {
      x: rect.left,
      y: rect.bottom + 5,
    };
  }
};

// 显示复制格式菜单
const showCopyFormatsMenu = (position) => {
  if (!currentEditor.value) return;

  // 如果传入了位置参数，直接使用
  if (position && position.x !== undefined && position.y !== undefined) {
    copyFormatMenuPosition.value = position;
  } else {
    // 否则尝试获取工具栏中复制格式按钮的位置
    const copyFormatBtn = document.querySelector('.vditor-toolbar .vditor-tooltipped[data-type="copy-formats"]');
    if (copyFormatBtn) {
      const rect = copyFormatBtn.getBoundingClientRect();
      copyFormatMenuPosition.value = {
        x: rect.left,
        y: rect.bottom + 5,
      };
    } else {
      // 使用默认位置
      copyFormatMenuPosition.value = { x: 100, y: 100 };
    }
  }

  copyFormatMenuVisible.value = true;
};

// 关闭复制格式菜单
const closeCopyFormatMenu = () => {
  copyFormatMenuVisible.value = false;
};

// 窗口尺寸变化时，保持菜单跟随工具栏按钮（自动清理）
useEventListener(window, "resize", updateCopyFormatMenuPosition);

// 显示二维码
const showQRCode = () => {
  showQRCodeModal.value = true;
};

// 关闭二维码弹窗
const closeQRCodeModal = () => {
  showQRCodeModal.value = false;
};

// 保存内容
const saveContent = async (formData) => {
  editorRef.value?.flushMarkdown();
  if (!hasPermission.value) {
    showError(t("common.noPermission"));
    return;
  }

  if (!editorContent.value.trim()) {
    showError(t("markdown.messages.contentEmpty"));
    return;
  }

  isSubmitting.value = true;

  try {
    // 准备要提交的数据 - 只传递有值的字段
    const pasteData = {
      content: editorContent.value,
    };

    // 只有当字段有值时才添加到请求中
    if (formData.customLink && formData.customLink.trim()) {
      pasteData.slug = formData.customLink.trim();
    }

    if (formData.title && formData.title.trim()) {
      pasteData.title = formData.title.trim();
    }

    if (formData.remark && formData.remark.trim()) {
      pasteData.remark = formData.remark.trim();
    }

    if (formData.password && formData.password.trim()) {
      pasteData.password = formData.password.trim();
    }

    if (formData.max_views && parseInt(formData.max_views) > 0) {
      pasteData.max_views = parseInt(formData.max_views);
    }

    // 始终包含 is_public 字段（布尔值）
    if (typeof formData.is_public === "boolean") {
      pasteData.is_public = formData.is_public;
    }

    // 处理过期时间
    const expiryHours = parseInt(formData.expiry_time);
    if (expiryHours > 0) {
      const expiresAt = new Date();
      expiresAt.setHours(expiresAt.getHours() + expiryHours);
      pasteData.expires_at = expiresAt.toISOString();
    }


    // 调用领域 service，统一返回 slug
    const slug = await pasteService.createPaste(pasteData);

    // 构建分享链接
    shareLink.value = `${window.location.origin}/paste/${slug}`;
    currentSharePassword.value = formData.password || "";

    await nextTick();
    shareLinkRef.value?.$el?.scrollIntoView?.({ block: "nearest" });

    // 重置表单
    if (formRef.value) {
      draftTitle.value = "";
      formRef.value.resetForm();
    }

    showSuccess(t("markdown.messages.createSuccess"));
  } catch (error) {
    log.error("保存失败:", error);

    // 根据错误消息内容进行分类处理
    if (error.message && error.message.includes("已被占用")) {
      showError(t("markdown.messages.linkOccupied"));
    } else if (error.message && error.message.includes("权限")) {
      showError(t("common.noPermission"));
    } else if (error.message && error.message.includes("内容过大")) {
      showError(t("markdown.messages.contentTooLarge"));
    } else {
      showError(`${t("markdown.messages.createFailed")}: ${error.message || t("markdown.messages.unknownError")}`);
    }
  } finally {
    isSubmitting.value = false;
  }
};

const { start: scheduleDraft, stop: stopDraft, isPending: draftPending } = useTimeoutFn(
  () => { draftContent.value = editorContent.value; },
  600,
  { immediate: false }
);

const savePendingDraft = () => {
  editorRef.value?.flushMarkdown();
  if (!draftPending.value) return;
  stopDraft();
  draftContent.value = editorContent.value;
};

onBeforeUnmount(savePendingDraft);
useEventListener(window, "pagehide", savePendingDraft);
useEventListener(document, "visibilitychange", () => {
  if (document.hidden) savePendingDraft();
});
</script>
