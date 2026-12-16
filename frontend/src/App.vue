<script setup>
import { defineAsyncComponent, ref, shallowRef, onMounted, onUnmounted, computed, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useEventListener } from "@vueuse/core";
import FlightLandscape from "./components/common/FlightLandscape.vue";
import "./styles/workspace.css";
import LanguageSwitcher from "./components/LanguageSwitcher.vue";
import PWAInstallPrompt from "./components/PWAInstallPrompt.vue";
import { warmView } from "./utils/warmView.js";
import { cancelRecovery, updateNotice } from "./pwa/updates.js";
import { useGlobalPlayerStore } from "./stores/globalPlayerStore.js";
import { useAuthStore } from "./stores/authStore.js";
import { useSiteConfigStore } from "./stores/siteConfigStore.js";
import FooterMarkdownRenderer from "./modules/admin/components/FooterMarkdownRenderer.vue";
import { useGlobalMessage } from "@/composables/core/useGlobalMessage.js";
import { useThemeMode } from "@/composables/core/useThemeMode.js";
import AnnouncementModal from "@/modules/admin/components/AnnouncementModal.vue";
import { IconBell, IconComputerDesktop, IconGithub, IconMoon, IconSun, IconRename, IconUpload, IconFolder, IconGrid } from "@/components/icons";
import { Notivue, NotivueSwipe, Notification } from "notivue";
import { cloudPasteLightTheme, cloudPasteDarkTheme } from "@/styles/notivueTheme";
import { createLogger } from "@/utils/logger.js";

const route = useRoute();
const router = useRouter();
const listRoute = shallowRef(null);
const listNames = new Set(["Home", "Upload", "AdminFileManagement", "AdminTextManagement"]);
const isShareDetail = (name) => name === "PasteView" || name === "FileView";
onUnmounted(router.afterEach((to, from, failure) => {
  if (failure) return;
  cancelRecovery();
  listRoute.value = isShareDetail(to.name) && listNames.has(from.name) ? from : null;
}));

const returnFromDetail = () => {
  if (listRoute.value && window.history.state?.back === listRoute.value.fullPath) router.back();
  else router.replace(listRoute.value?.fullPath || "/");
};
const log = createLogger("App");

// 使用认证Store和站点配置Store
const GlobalMusicPlayer = defineAsyncComponent(() => import("./components/common/GlobalMusicPlayer.vue"));
const player = useGlobalPlayerStore();
// After first use the player handles its own visibility and playback lifecycle.
const playerLoaded = computed((previous) => previous || (player.isVisible && player.hasPlaylist));
const authStore = useAuthStore();
const siteConfigStore = useSiteConfigStore();

// 主题模式: 由全局 composable 统一管理
const { themeMode, isDarkMode, toggleThemeMode } = useThemeMode();
watch(isDarkMode, (dark) => {
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#1d2124" : "#ffffff");
}, { immediate: true });

const keyboardOpen = ref(false);
if (window.visualViewport) {
  useEventListener(window.visualViewport, "resize", () => {
    const viewport = window.visualViewport;
    keyboardOpen.value = viewport.scale === 1 && window.innerHeight - viewport.height > 140;
  });
}

// 全局消息
const { clearMessage, showMessage } = useGlobalMessage();

// 计算当前页面 - 基于路由
const activePage = computed(() => {
  return route.meta?.originalPage || "home";
});

// 前台入口开关（站点设置）
// - store 未初始化前，先按“都显示”处理，避免把用户锁死在空白页面
const canShowHomeEntry = computed(() => !siteConfigStore.isInitialized || siteConfigStore.siteHomeEditorEnabled);
const canShowUploadEntry = computed(() => !siteConfigStore.isInitialized || siteConfigStore.siteUploadPageEnabled);
const canShowMountEntry = computed(() => !siteConfigStore.isInitialized || siteConfigStore.siteMountExplorerEnabled);

// 公告入口（全站）：只有“启用 + 有内容”才显示
const announcementModalRef = ref(null);
const canShowAnnouncementEntry = computed(() => {
  if (!siteConfigStore.isInitialized) return false;
  if (!siteConfigStore.siteAnnouncementEnabled) return false;
  const content = siteConfigStore.siteAnnouncementContent || "";
  return !!content.trim();
});

const hasUnseenAnnouncement = computed(() => {
  const exposed = announcementModalRef.value;
  const raw = exposed?.hasUnseenAnnouncement;
  if (typeof raw === "boolean") return raw;
  return !!raw?.value;
});

const openAnnouncement = () => {
  announcementModalRef.value?.open?.();
};

const navigation = computed(() => [
  { page: "home", to: "/", title: "nav.home", icon: IconRename, visible: canShowHomeEntry.value },
  { page: "upload", to: "/upload", title: "nav.upload", icon: IconUpload, visible: canShowUploadEntry.value },
  { page: "mount-explorer", to: "/mount-explorer", title: "nav.mountExplorer", icon: IconFolder, visible: canShowMountEntry.value },
  { page: "admin", to: "/admin", title: "nav.admin", icon: IconGrid, visible: true },
].filter(item => item.visible));

const currentTab = computed(() => listRoute.value?.meta?.originalPage || (activePage.value === "admin-login" ? "admin" : activePage.value));

// GitHub 链接
const githubUrl = "https://github.com/ling-drag0n/CloudPaste";

const shouldShowFooter = computed(() => {
  // 管理面板页面不显示页脚
  if (activePage.value === "admin") {
    return false;
  }

  // 站点配置还没初始化完之前，不要先按默认值显示页脚
  if (!siteConfigStore.isInitialized) {
    return false;
  }

  const footerMarkdown = siteConfigStore.siteFooterMarkdown;
  return footerMarkdown && footerMarkdown.trim();
});

const prepareUpload = () => {
  if (authStore.hasFileSharePermission) warmView("UppyShareUploader");
};

const handleGlobalMessageEvent = (event) => {
  const detail = event.detail || {};
  const type = detail.type || "info";
  const content = detail.content || detail.message || "";
  const duration = typeof detail.duration === "number" ? detail.duration : undefined;

  if (!content) return;

  showMessage(type, content, duration);
};

const handleGlobalMessageClearEvent = () => {
  clearMessage();
};

// Warm the picker only in installed apps, after the initial route and permissions settle.
function warmInstalledUploader() {
  if (route.name !== "Home" || !canShowUploadEntry.value || !authStore.isAuthenticated || authStore.isGuest) return;
  prepareUpload();
}

onMounted(() => {
  if (navigator.standalone || window.matchMedia("(display-mode: standalone)").matches) {
    router.isReady().then(() => {
      if (window.requestIdleCallback) window.requestIdleCallback(warmInstalledUploader);
      else setTimeout(warmInstalledUploader, 400);
    }).catch(() => {});
  }
  log.debug("应用初始化完成");

  useEventListener(window, "global-message", handleGlobalMessageEvent);
  useEventListener(window, "global-message-clear", handleGlobalMessageClearEvent);
});


</script>

<template>
  <div class="app-container" :class="{ 'keyboard-open': keyboardOpen }" :data-page="activePage"
    :data-update-blocked="player.isPlaying || Boolean(listRoute) || undefined">
    <header class="app-bar">
      <div class="bar-inner">
        <router-link class="identity" :to="navigation[0].to">
          <img :src="siteConfigStore.siteFaviconUrl || '/cloudpaste.svg?plane=1'" width="36" height="36" alt="" />
          <span>{{ siteConfigStore.siteTitle || $t("app.title") }}</span>
        </router-link>
        <nav class="app-tabs" :aria-label="$t('app.title')">
          <router-link
            v-for="item in navigation" :key="item.page" :to="item.to"
            :class="{ 'is-active': currentTab === item.page }"
            @pointerenter="item.page === 'upload' && prepareUpload()"
            @focus="item.page === 'upload' && prepareUpload()"
          >
            <component :is="item.icon" aria-hidden="true" />
            <span>{{ $t(item.title) }}</span>
          </router-link>
        </nav>
        <div class="bar-tools">
          <button v-if="canShowAnnouncementEntry" type="button" class="relative" @click="openAnnouncement" :aria-label="$t('announcement.title')">
            <IconBell />
            <span v-if="hasUnseenAnnouncement" class="absolute top-1 right-1 w-2 h-2 rounded-full bg-red-500"></span>
          </button>
          <a :href="githubUrl" target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub"><IconGithub /></a>
          <LanguageSwitcher :dark-mode="isDarkMode" />
          <button type="button" @click="toggleThemeMode" :aria-label="$t('theme.toggle')" :title="$t('theme.toggle')">
            <IconComputerDesktop v-if="themeMode === 'auto'" />
            <IconMoon v-else-if="themeMode === 'dark'" />
            <IconSun v-else />
          </button>
        </div>
      </div>
    </header>
    <div v-if="updateNotice" role="status" class="update-notice">{{ $t(`pwa.update.${updateNotice}`) }}</div>
    <div v-if="['home','upload','admin-login'].includes(activePage)" class="horizon">
      <FlightLandscape />
    </div>
    <main class="flex-1 flex flex-col" :class="activePage !== 'admin' ? 'pb-8' : ''">
      <div v-if="isShareDetail(route.name)" class="detail-bar mx-auto w-full max-w-6xl px-3 sm:px-6">
        <button type="button" class="text-sm font-medium text-primary-600 dark:text-primary-400" @click="returnFromDetail">
          ← {{ String(listRoute?.name ?? "").startsWith("Admin") ? $t("workspace.goBack") : listRoute ? $t("common.back") : $t("nav.home") }}
        </button>
        <span>{{ $t(route.name === "FileView" ? "fileView.title" : "workspace.pasteView") }}</span>
      </div>
      <div v-show="!listRoute" class="flex flex-1 flex-col">
        <router-view :route="listRoute || undefined" :dark-mode="isDarkMode" class="flex-1 flex flex-col" />
      </div>
      <router-view v-if="listRoute" :dark-mode="isDarkMode" class="flex-1 flex flex-col" />
    </main>

    <footer v-if="shouldShowFooter" :class="['border-t transition-colors mt-auto', isDarkMode ? 'bg-custom-surface-dark border-gray-700' : 'bg-custom-surface border-gray-200']">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center py-6">
        <FooterMarkdownRenderer :content="siteConfigStore.siteFooterMarkdown" :dark-mode="isDarkMode" />
      </div>
    </footer>


    <!-- PWA 安装提示组件 -->
    <PWAInstallPrompt :dark-mode="isDarkMode" />

    <!-- 公告：全站右上角入口打开 -->
    <AnnouncementModal
      ref="announcementModalRef"
      :content="siteConfigStore.siteAnnouncementContent"
      :enabled="siteConfigStore.siteAnnouncementEnabled"
      :dark-mode="isDarkMode"
      :auto-open="false"
    />

    <!-- 全局音乐播放器 -->
    <GlobalMusicPlayer v-if="playerLoaded" />

    <!-- 全局消息提示（Notivue） -->
    <Notivue v-slot="item">
      <NotivueSwipe :item="item">
        <Notification
          :item="item"
          :theme="isDarkMode ? cloudPasteDarkTheme : cloudPasteLightTheme"
        />
      </NotivueSwipe>
    </Notivue>
  </div>
</template>
