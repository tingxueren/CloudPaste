<template>
  <div class="file-upload-container workspace" :data-update-blocked="pendingFiles.length || undefined">
    <div class="workspace-heading">
      <h2>{{ t("workspace.files") }}</h2>
      <router-link v-if="hasFileManagePermission" to="/admin/file-management" class="history-link">
        <IconClock />{{ t("workspace.myFiles") }}
      </router-link>
    </div>

    <!-- 权限管理组件 -->
    <PermissionManager
      :dark-mode="darkMode"
      permission-type="file"
      :permission-required-text="$t('file.permissionRequired')"
      :login-auth-text="$t('file.loginOrAuth')"
      @permission-change="handlePermissionChange"
      @navigate-to-admin="navigateToAdmin"
    />

    <div class="main-content" v-if="hasPermission">
      <!-- 文件上传区域 -->
      <div class="upload-stage">
        <div v-show="!pickerReady" class="initial-picker surface">
          <label class="btn-primary">
            {{ t('file.selectFiles') }}
            <input type="file" multiple class="sr-only" @change="selectLocalFiles" />
          </label>
          <p v-if="checkFailed" role="alert">
            {{ t("file.checksFailed") }}
            <button type="button" class="btn-primary" @click="prepareUpload">{{ t("common.retry") }}</button>
          </p>
          <p v-else-if="pendingFiles.length" role="status">{{ t('file.selectedFiles', { count: pendingFiles.length }) }}</p>
        </div>
        <UppyShareUploader
          v-if="sizeLimit && !checkFailed"
          :key="attempt"
          ref="uploader"
          :revalidate="revalidate"
          :size-limit="sizeLimit"
          :dark-mode="darkMode"
          :loading="storageConfigsStore.isLoading"
          :is-admin="isAdmin"
          :storage-configs="storageConfigsStore.sortedConfigs"
          @upload-success="handleUploadSuccess"
          @upload-error="handleUploadError"
          @share-results="handleShareResults"
          @ready="onUploaderReady"
        />
      </div>

      <!-- 分享链接 -->
      <div v-if="shareResults.length" ref="resultsPanel" class="surface mb-6 p-4 sm:p-6">
        <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-4">
          <h3 class="text-lg font-medium" :class="darkMode ? 'text-gray-100' : 'text-gray-800'">{{ t("file.shareResultsTitle") }}</h3>
          <button
            type="button"
            class="px-3 py-1.5 text-sm rounded-md border"
            :class="darkMode ? 'border-gray-600 text-gray-300 hover:bg-gray-700' : 'border-gray-300 text-gray-600 hover:bg-gray-100'"
            @click="clearShareResults"
          >
            {{ t("file.clearShareResults") }}
          </button>
        </div>

        <div :class="shareListContainerClass">
          <div
            v-for="item in shareResults"
            :key="item.id || item.slug || item.shareUrl"
            class="rounded-md border px-3 py-2.5 flex flex-col gap-1.5"
            :class="darkMode ? 'border-gray-700 bg-gray-800/60' : 'border-gray-200 bg-white'"
          >
            <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <span class="text-sm font-medium truncate" :class="darkMode ? 'text-gray-100' : 'text-gray-800'">{{ item.filename }}</span>
              <span v-if="item.storageLabel" class="text-xs px-2 py-0.5 rounded-full" :class="darkMode ? 'bg-gray-700 text-gray-300' : 'bg-gray-100 text-gray-600'">
                {{ item.storageLabel }}
              </span>
            </div>

            <ShareLinkBox
              :dark-mode="darkMode"
              :label="t('file.sharePrimaryLinkLabel')"
              :share-link="item.shareUrl"
              :copy-tooltip="t('file.copyLink')"
              :copy-success-text="t('file.linkCopied')"
              :copy-failure-text="t('file.copyFailed')"
              :show-qr-button="true"
              :qr-tooltip="t('file.showQRCode')"
              :secondary-link="item.downloadUrl"
              :secondary-tooltip="t('file.copyDirectLink')"
              :secondary-success-text="t('file.directLinkCopied')"
              :secondary-failure-text="t('file.copyFailed')"
              :show-countdown="false"
              @show-qr-code="openShareQRCode"
              @status-message="handleShareBoxStatus"
            />
          </div>
        </div>
      </div>

      <!-- 最近上传记录 -->
      <div v-if="canLoadRecentFiles && recentFiles.length > 0" class="surface p-4 sm:p-6">
        <div class="flex justify-between items-center mb-4">
          <h3 class="text-lg font-medium">{{ t("file.recentUploads") }}</h3>
          <span class="text-sm" :class="darkMode ? 'text-gray-400' : 'text-gray-500'">{{ t("file.showingRecent") }}</span>
        </div>
        <FileList :dark-mode="darkMode" :files="recentFiles" :loading="loadingFiles" :user-type="isAdmin ? 'admin' : 'apikey'" @refresh="loadFiles" />
      </div>
    </div>

    <QRCodeModal :visible="showShareQrModal" :share-link="currentShareLink" @close="closeShareQRCode" @status-message="handleShareBoxStatus" />
  </div>
</template>

<script setup>
import { phase, timed } from "@/utils/localTiming.js";
import { ref, shallowRef, computed, watch, nextTick, defineAsyncComponent } from "vue";
import { useEventListener } from "@vueuse/core";
import { IconClock } from "@/components/icons";
import { storeToRefs } from "pinia";
const UppyShareUploader = defineAsyncComponent(() => import("@/modules/upload/public/components/UppyShareUploader.vue"));
const FileList = defineAsyncComponent(() => import("@/modules/upload/public/components/FileList.vue"));
import PermissionManager from "@/components/common/PermissionManager.vue";
import ShareLinkBox from "@/components/common/ShareLinkBox.vue";
import QRCodeModal from "@/modules/paste/editor/components/QRCodeModal.vue";
import { useI18n } from "vue-i18n"; // 导入i18n
import { useAuthStore } from "@/stores/authStore.js";
import { useStorageConfigsStore } from "@/stores/storageConfigsStore.js";
import { useUploadService } from "@/modules/upload/services/uploadService.js";
import { useGlobalMessage } from "@/composables/core/useGlobalMessage.js";
import { useThemeMode } from "@/composables/core/useThemeMode.js";
import { createLogger } from "@/utils/logger.js";

const { t } = useI18n(); // 初始化i18n
const log = createLogger("UploadView");
const { getRecentFiles, getMaxUploadSize } = useUploadService();
const { showSuccess, showError, showWarning } = useGlobalMessage();

// 使用认证Store
const authStore = useAuthStore();
const { isAdmin, hasFileSharePermission, hasFileManagePermission } = storeToRefs(authStore);

const { isDarkMode: darkMode } = useThemeMode();

// 数据状态
const storageConfigsStore = useStorageConfigsStore();
const files = ref([]);
const loadingFiles = ref(false);
const shareResults = ref([]);
const shareResultsCacheKey = (item) => item?.id || item?.slug || item?.shareUrl || `${item?.filename || ""}-${item?.shareUrl || ""}`;
const shareListContainerClass = computed(() => {
  const base = "space-y-3";
  if (shareResults.value.length > 3) {
    return `${base} share-results-scroll`;
  }
  return base;
});
const showShareQrModal = ref(false);
const currentShareLink = ref("");

// 从Store获取权限状态的计算属性（文件上传 = FILE_SHARE）
const hasPermission = computed(() => hasFileSharePermission.value);
const sizeLimit = shallowRef(null);
const attempt = ref(0);
const checkFailed = ref(false);
let listRequest = 0;
let selected;
let verified = null;
let validation = 0;
useEventListener(window, "offline", () => { verified = null; });
useEventListener(document, "visibilitychange", () => { verified = null; });

async function validateUpload() {
  verified = null;
  const request = ++validation;
  const session = storageConfigsStore.sessionRevision;
  if (navigator.onLine === false || !hasPermission.value) throw new Error(t("file.checksFailed"));
  const [limit, configs] = await Promise.all([getMaxUploadSize(), storageConfigsStore.refreshConfigs()]);
  if (request !== validation || session !== storageConfigsStore.sessionRevision || !hasPermission.value || !configs.length || navigator.onLine === false) {
    throw new Error(t("file.checksFailed"));
  }
  verified = { session, limit, at: Date.now(), loadedAt: storageConfigsStore.lastLoadedAt };
  return limit;
}

function prepareUpload() {
  const current = ++attempt.value;
  checkFailed.value = false;
  sizeLimit.value = timed("upload.settings", validateUpload).catch(() => {
    if (current === attempt.value) checkFailed.value = true;
    return null;
  });
}

async function revalidate() {
  if (navigator.onLine === false || !hasPermission.value) throw new Error(t("file.checksFailed"));
  const age = verified ? Date.now() - verified.at : Infinity;
  if (age >= 0 && age < 15000 && verified.session === storageConfigsStore.sessionRevision &&
      verified.loadedAt && verified.loadedAt === storageConfigsStore.lastLoadedAt && storageConfigsStore.configs.length) {
    return verified.limit;
  }
  return validateUpload();
}
const uploader = shallowRef(null);
const pendingFiles = shallowRef([]);
const pickerReady = ref(false);

function selectLocalFiles(event) {
  const files = Array.from(event.target.files);
  event.target.value = '';
  if (!hasPermission.value) return;
  selected = phase("upload.selection");
  if (pickerReady.value) {
    uploader.value?.addLocalFiles(files);
    selected?.();
    selected = null;
  } else pendingFiles.value = [...pendingFiles.value, ...files];
}

function onUploaderReady() {
  if (!hasPermission.value || !uploader.value) return;
  pickerReady.value = true;
  uploader.value.addLocalFiles(pendingFiles.value);
  selected?.();
  selected = null;
  pendingFiles.value = [];
}

watch([hasPermission, () => storageConfigsStore.sessionRevision], ([allowed]) => {
  attempt.value++;
  listRequest++;
  validation++;
  selected = null;
  sizeLimit.value = null;
  verified = null;
  checkFailed.value = false;
  pendingFiles.value = [];
  pickerReady.value = false;
  files.value = [];
  shareResults.value = [];
  closeShareQRCode();
  if (allowed) handlePermissionChange(true);
});
const canLoadRecentFiles = computed(() => hasFileManagePermission.value);

// 计算最近3条记录
const recentFiles = computed(() => {
  return files.value.slice(0, 3);
});

// 导航到管理页面
const navigateToAdmin = () => {
  import("@/router").then(({ routerUtils }) => {
    routerUtils.navigateTo("admin");
  });
};

// 权限变化处理 - 当权限状态改变时执行相应的业务逻辑
const handlePermissionChange = (allowed) => {
  if (!allowed || !hasPermission.value || sizeLimit.value) return;
  prepareUpload();
  if (canLoadRecentFiles.value) loadFiles();
};

// 加载已上传文件列表
const loadFiles = async () => {
  if (!hasPermission.value || !canLoadRecentFiles.value) {
    files.value = [];
    return;
  }

  const request = ++listRequest;
  loadingFiles.value = true;
  try {
    const list = await timed("upload.recent", () => getRecentFiles(3));
    if (request !== listRequest) return;
    files.value = list;
  } catch (error) {
    if (request !== listRequest) return;
    log.error("加载文件列表失败:", error);
    showError(`${t("file.messages.getFileDetailFailed")}: ${error.message || t("file.messages.unknownError")}`);
  } finally {
    if (request === listRequest) loadingFiles.value = false;
  }
};

// 处理上传成功事件
const handleUploadSuccess = (fileData) => {
  // 刷新文件列表
  if (canLoadRecentFiles.value) {
    loadFiles();
  }

  // Share 上传页的“预签名秒传/去重”：部分文件可能会被标记为 skipUpload=true（对象已存在，跳过 PUT）
  const files = Array.isArray(fileData)
    ? fileData
    : Array.isArray(fileData?.uploadResults)
      ? fileData.uploadResults
      : [];

  const successCount = files.length;
  const skippedUploadCount = files.filter((item) => item?.meta?.skipUpload === true).length;

  // 文案：单文件/多文件分别用已有 key，跳过上传则追加提示
  let message = successCount > 1 ? t("file.multipleUploadsSuccessful", { count: successCount }) : t("file.uploadSuccessful");
  if (skippedUploadCount > 0) {
    message += `（${t("file.skippedExistingUploads", { count: skippedUploadCount })}）`;
  }

  showSuccess(message);
};

const resultsPanel = ref(null);
const handleShareResults = async (results = []) => {
  if (!Array.isArray(results) || !results.length) return;
  const map = new Map();
  shareResults.value.forEach((item) => {
    const key = shareResultsCacheKey(item);
    if (key) {
      map.set(key, item);
    }
  });
  results.forEach((item) => {
    if (!item || !item.shareUrl) return;
    const key = shareResultsCacheKey(item);
    if (key) {
      map.set(key, item);
    }
  });
  shareResults.value = Array.from(map.values());
  await nextTick();
  resultsPanel.value?.scrollIntoView({ block: "nearest" });
};

const clearShareResults = () => {
  shareResults.value = [];
};

const openShareQRCode = (link) => {
  if (!link) return;
  currentShareLink.value = link;
  showShareQrModal.value = true;
};

const closeShareQRCode = () => {
  showShareQrModal.value = false;
  currentShareLink.value = "";
};

const handleShareBoxStatus = (payload) => {
  if (!payload || !payload.message) return;
  if (payload.type === "success") {
    showSuccess(payload.message);
  } else if (payload.type === "warning") {
    showWarning(payload.message);
  } else {
    showError(payload.message);
  }
};

// 处理上传错误事件
const handleUploadError = (error) => {
  if (
    error &&
    error.message &&
    (error.message.includes("存储空间不足") ||
      error.message.includes("insufficient storage") ||
      error.message.includes("容量") ||
      error.message.includes("storage limit"))
  ) {
    showWarning(error.message);
  } else {
    showError(error.message || t("file.messages.unknownError"));
  }
};

// 初始化与后续权限变化均通过 PermissionManager 的 permission-change 事件驱动
</script>

<style scoped>
/* 响应式设计 */


.share-results-scroll {
  max-height: 26rem;
  overflow-y: auto;
  padding-right: 0.25rem;
}

@media (max-width: 640px) {
  .share-results-scroll {
    max-height: none;
    overflow-y: visible;
    padding-right: 0;
  }
}

</style>
