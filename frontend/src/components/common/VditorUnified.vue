<template>
  <div class="vditor-editor-wrapper">
    <!-- 纯文本编辑器 (在纯文本模式下显示) -->
    <textarea
      ref="plainInput"
      v-if="isPlainTextMode"
      :class="[
        'w-full p-4 font-mono text-base border rounded-lg resize-y focus:outline-none focus:ring-2',
        miniMode ? 'h-[250px]' : 'h-[600px]',
        darkMode ? 'bg-gray-800 border-gray-700 text-gray-100 focus:ring-primary-600' : 'bg-white border-gray-300 text-gray-900 focus:ring-primary-500',
      ]"
      v-model="plainTextContent"
      :placeholder="placeholder || $t('markdown.plainTextPlaceholder')"
      @input="syncContentFromPlainText"
    ></textarea>

    <!-- Markdown编辑器 (在Markdown模式下显示) -->
    <div
      v-else
      :id="vditorId"
      class="w-full border rounded-lg"
      :class="darkMode ? 'border-gray-700' : 'border-gray-200'"
      @click.capture="ensureListSelection"
      @touchstart.capture.passive="ensureListSelection"
    ></div>

    <!-- 确认对话框：用于“清空内容”等需要二次确认的操作 -->
    <ConfirmDialog
      v-bind="dialogState"
      @confirm="handleConfirm"
      @cancel="handleCancel"
    />
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch, nextTick } from "vue";
import { useI18n } from "vue-i18n";
import { useBreakpoints, breakpointsTailwind } from "@vueuse/core";
import { loadVditor, VDITOR_ASSETS_BASE } from "@/utils/vditorLoader.js";
import ConfirmDialog from "@/components/common/dialogs/ConfirmDialog.vue";
import { useConfirmDialog } from "@/composables/core/useConfirmDialog.js";
import { createLogger } from "@/utils/logger.js";

// 国际化函数
const { t } = useI18n();
const breakpoints = useBreakpoints(breakpointsTailwind);
const isMobileScreen = breakpoints.smaller("md"); // < 768px
const { dialogState, confirm, handleConfirm, handleCancel } = useConfirmDialog();
const log = createLogger("VditorUnified");

// 优化的表情配置
const getOptimizedEmojis = () => ({
  // 基本表情 (20个)
  smile: "😊",
  joy: "😂",
  laughing: "😆",
  wink: "😉",
  heart_eyes: "😍",
  thinking: "🤔",
  worried: "😟",
  cry: "😢",
  angry: "😠",
  sunglasses: "😎",
  // 手势表情 (10个)
  thumbsup: "👍",
  thumbsdown: "👎",
  ok_hand: "👌",
  clap: "👏",
  muscle: "💪",
  // 心形表情 (5个)
  heart: "❤️",
  yellow_heart: "💛",
  green_heart: "💚",
  blue_heart: "💙",
  broken_heart: "💔",
  // 符号表情 (10个)
  check: "✅",
  x: "❌",
  warning: "⚠️",
  question: "❓",
  exclamation: "❗",
  star: "⭐",
  fire: "🔥",
  zap: "⚡",
  rocket: "🚀",
  bulb: "💡",
});

// Props
const props = defineProps({
  darkMode: {
    type: Boolean,
    default: false,
  },
  isPlainTextMode: {
    type: Boolean,
    default: false,
  },
  modelValue: {
    type: String,
    default: "",
  },
  miniMode: {
    type: Boolean,
    default: false,
  },
  placeholder: {
    type: String,
    default: "",
  },
});

// Emits
const emit = defineEmits(["update:modelValue", "editor-ready", "content-change", "import-file", "clear-content", "show-copy-formats"]);

const confirmClearContent = () => {
  confirm({
    title: t("common.dialogs.warningTitle"),
    message: t("markdown.messages.confirmClearContent"),
    confirmType: "warning",
    darkMode: props.darkMode,
  }).then((ok) => {
    if (ok) emit("clear-content");
  });
};

// 编辑器实例
let editor = null;
let editorReady = false;
let generation = 0;
// 组件卸载标记
let isUnmounted = false;
// 每个组件实例一个唯一 id，避免多个 VditorUnified 同屏时 id 冲突
const vditorId = `vditor-${Math.random().toString(16).slice(2)}-${Date.now()}`;

// 纯文本内容
const plainTextContent = ref(props.modelValue);

// 即时渲染模式下，直接点列表时 Vditor 会尝试重写第一个 p。先把空选区定位到实际内容块。
const ensureListSelection = (event) => {
  const button = event.target.closest?.('button[data-type="list"], button[data-type="ordered-list"], button[data-type="check"]');
  if (!button || !button.closest(".vditor-toolbar") || button.classList.contains("vditor-menu--disabled")) return;
  const input = event.currentTarget.querySelector('.vditor-ir [contenteditable="true"]');
  if (!input?.getClientRects().length) return;
  const selection = window.getSelection();
  if (!selection) return;
  if (selection.rangeCount) {
    const range = selection.getRangeAt(0);
    if (input.contains(range.commonAncestorContainer) && (range.startContainer !== input || !range.collapsed)) return;
  }
  const saved = editor?.vditor?.ir?.range;
  if (saved && saved.startContainer !== input && input.contains(saved.commonAncestorContainer)) {
    selection.removeAllRanges();
    selection.addRange(saved);
    return;
  }
  const block = input.querySelector('[data-block="0"]');
  if (block) selection.collapse(block, 0);
};

// 获取编辑器配置
const getEditorConfig = (version) => {
  // 编辑器主题：只有 "classic" 和 "dark"
  const editorTheme = props.darkMode ? "dark" : "classic";
  // 内容主题：用于预览区域
  const contentTheme = props.darkMode ? "dark" : "light";

  // 检测是否为移动设备（按 Tailwind 断点：< 768）
  const isMobile = isMobileScreen.value;
  // Mini 模式：移动端使用即时渲染(ir)，桌面端使用分屏(sv)
  // 完整模式：移动端使用即时渲染(ir)，桌面端使用分屏(sv)
  const defaultMode = isMobile || props.miniMode ? "ir" : "sv";
  const enableOutline = !isMobile && !props.miniMode;

  // Mini 模式的简化工具栏
  const miniToolbar = [
    "bold",
    "italic",
    "strike",
    "|",
    "list",
    "ordered-list",
    "|",
    "link",
    "quote",
    "line",
    "|",
    "undo",
    "redo",
    {
      name: "clear-content-mini",
      icon: '<svg viewBox="0 0 24 24" width="16" height="16" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" d="M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z"></path></svg>',
      tip: t("markdown.toolbar.clearContent"),
      click() {
        confirmClearContent();
      },
    },
    "|",
    "fullscreen",
    "edit-mode",
  ];

  // 完整工具栏
  const fullToolbar = [
    "emoji",
    "headings",
    "bold",
    "italic",
    "strike",
    "link",
    "|",
    "list",
    "ordered-list",
    "check",
    "outdent",
    "indent",
    "|",
    "quote",
    "line",
    "code",
    "inline-code",
    "insert-before",
    "insert-after",
    "|",
    // "upload",
    "table",
    "|",
    "undo",
    "redo",
    "|",
    {
      name: "import-markdown",
      icon: '<svg viewBox="0 0 24 24" width="16" height="16" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" d="M5,20H19V18H5M19,9H15V3H9V9H5L12,16L19,9Z"></path></svg>',
      tip: t("markdown.toolbar.importFile"),
      click() {
        emit("import-file");
      },
    },
    {
      name: "clear-content",
      icon: '<svg viewBox="0 0 24 24" width="16" height="16" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" d="M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z"></path></svg>',
      tip: t("markdown.toolbar.clearContent"),
      click() {
        confirmClearContent();
      },
    },
    {
      name: "copy-formats",
      icon: '<svg viewBox="0 0 24 24" width="16" height="16" xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" d="M19,21H8V7H19M19,5H8A2,2 0 0,0 6,7V21A2,2 0 0,0 8,23H19A2,2 0 0,0 21,21V7A2,2 0 0,0 19,5M16,1H4A2,2 0 0,0 2,3V17H4V3H16V1Z"></path></svg>',
      tip: t("markdown.toolbar.copyFormats"),
      click(event) {
        // 获取按钮位置信息
        const buttonElement = event.target.closest(".vditor-tooltipped");
        if (buttonElement) {
          const rect = buttonElement.getBoundingClientRect();
          emit("show-copy-formats", {
            x: rect.left,
            y: rect.bottom + 5,
          });
        } else {
          emit("show-copy-formats");
        }
      },
    },
    "|",
    "fullscreen",
    "edit-mode",
    "both",
    "outline",
    "preview",
    "export",
    "help",
  ];

  return {
    height: props.miniMode ? 250 : 600,
    minHeight: props.miniMode ? 200 : 400,
    width: "100%",
    mode: defaultMode, // 保持原有的响应式模式逻辑
    theme: editorTheme,
    cdn: VDITOR_ASSETS_BASE,
    resize: {
      enable: true,
      position: "bottom",
    },
    counter: {
      enable: !props.miniMode && !isMobile,
      type: "text",
    },
    tab: "\t",
    indent: {
      tab: "\t",
      codeBlock: 4,
    },
    preview: {
      delay: props.miniMode ? 300 : 800, // Mini 模式更快的预览响应
      maxWidth: 800,
      mode: "both",
      theme: {
        current: contentTheme,
        path: `${VDITOR_ASSETS_BASE}/dist/css/content-theme`,
      },
      hljs: {
        lineNumber: !props.miniMode, // Mini 模式不显示行号
        style: props.darkMode ? "vs2015" : "github",
        js: `${VDITOR_ASSETS_BASE}/dist/js/highlight.js/third-languages.js`,
        css: (style) => `${VDITOR_ASSETS_BASE}/dist/js/highlight.js/styles/${style}.min.css`,
      },
      actions: props.miniMode ? [] : ["desktop", "tablet", "mobile", "mp-wechat", "zhihu"],
      markdown: {
        toc: !props.miniMode, // Mini 模式不需要目录
        mark: true,
        footnotes: !props.miniMode,
        autoSpace: true,
        listStyle: true,
        task: true,
        paragraphBeginningSpace: true,
        fixTermTypo: true,
        media: !props.miniMode, // Mini 模式不需要媒体支持
        mermaid: {
          theme: props.darkMode ? "dark" : "default",
          useMaxWidth: false,
        },
      },
      math: {
        engine: "KaTeX",
        inlineDigit: true,
      },
    },
    typewriterMode: !props.miniMode, // Mini 模式关闭打字机模式
    outline: {
      enable: enableOutline,
      position: "left",
    },
    hint: {
      delay: 200,
      emoji: props.miniMode ? {} : getOptimizedEmojis(), // Mini 模式简化表情
    },
    toolbar: props.miniMode ? miniToolbar : fullToolbar,
    placeholder: props.placeholder || t("markdown.editorPlaceholder"),
    cache: { enable: false },
    upload: props.miniMode
      ? false
      : {
          accept: "image/*,.zip,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx",
          token: "",
          linkToImgUrl: "/api/fetch?url=",
          filename(name) {
            return name.replace(/\W/g, "");
          },
        },
    after: () => {
      if (version !== generation || !editor || props.isPlainTextMode) return;
      editorReady = true;
      if (plainTextContent.value) safeSetValue(plainTextContent.value);
      emit("editor-ready", editor);
    },
    input: () => {
      if (version === generation) flushMarkdown();
    },
    customKeymap: {
      Tab: () => {
        return false;
      },
    },
  };
};

const flushMarkdown = () => {
  if (!editorReady) return;
  try {
    const content = editor.getValue();
    if (content === plainTextContent.value) return;
    plainTextContent.value = content;
    syncContentFromPlainText();
  } catch (error) {
    log.warn("获取编辑器内容失败", error);
  }
};

const disposeEditor = () => {
  generation++;
  editorReady = false;
  const previous = editor;
  editor = null;
  try {
    previous?.destroy?.();
  } catch (error) {
    log.warn("销毁编辑器时发生错误", error);
  }
};

const initEditor = async () => {
  if (isUnmounted || props.isPlainTextMode || editor) return;
  const version = ++generation;
  try {
    const VditorConstructor = await loadVditor();
    if (version !== generation || props.isPlainTextMode || isUnmounted) return;
    editor = new VditorConstructor(vditorId, getEditorConfig(version));
  } catch (error) {
    log.error("Vditor编辑器初始化失败:", error);
  }
};

// 安全设置编辑器内容
const safeSetValue = (content) => {
  if (!editorReady) return;

  try {
    editor.setValue(content);
  } catch (error) {
    log.error("设置编辑器内容失败:", error);
  }
};

// 同步纯文本内容
const syncContentFromPlainText = () => {
  emit("update:modelValue", plainTextContent.value);
  emit("content-change", plainTextContent.value);
};

// 获取编辑器内容
const getValue = () => {
  if (props.isPlainTextMode || !editorReady) {
    return plainTextContent.value;
  } else if (editor && editor.getValue && typeof editor.getValue === "function") {
    try {
      return editor.getValue();
    } catch (error) {
      log.error("获取编辑器内容时出错:", error);
      return "";
    }
  }
  return "";
};

// 设置编辑器内容
const setValue = (content) => {
  // 始终先同步内部的纯文本状态
  plainTextContent.value = content;

  // 同步当前 Markdown 实例
  if (!props.isPlainTextMode) {
    safeSetValue(content);
  }
};

// 获取HTML内容
const getHTML = () => {
  if (editor && editor.getHTML && typeof editor.getHTML === "function") {
    try {
      return editor.getHTML();
    } catch (error) {
      log.error("获取HTML内容时出错:", error);
      return "";
    }
  }
  return "";
};

// 清空内容
const clearContent = () => {
  if (!props.isPlainTextMode) {
    safeSetValue("");
  }
  plainTextContent.value = "";
  emit("update:modelValue", "");
  emit("content-change", "");
};

// 监听内容变化
watch(
  () => props.modelValue,
  (newValue) => {
    if (newValue !== plainTextContent.value) setValue(newValue);
  }
);

watch([() => props.isPlainTextMode, () => props.darkMode], async ([plain]) => {
  flushMarkdown();
  disposeEditor();
  if (!plain) {
    await nextTick();
    await initEditor();
  }
});

onMounted(() => {
  if (props.isPlainTextMode) return;
  if (window.requestIdleCallback) window.requestIdleCallback(initEditor, { timeout: 1000 });
  else setTimeout(initEditor, 100);
});

onUnmounted(() => {
  isUnmounted = true;
  disposeEditor();
});

// 暴露方法
const plainInput = ref(null);
const insertPlainText = (content) => {
  const input = plainInput.value;
  if (!input) return;
  input.setRangeText(content, input.selectionStart, input.selectionEnd, "end");
  plainTextContent.value = input.value;
  syncContentFromPlainText();
};

defineExpose({
  flushMarkdown,
  insertPlainText,
  getValue,
  setValue,
  getHTML,
  clearContent,
  editor: () => editor,
});
</script>

<style scoped>
.vditor-editor-wrapper {
  width: 100%;
}

/* 纯文本编辑器样式 */
textarea {
  resize: vertical;
  min-height: 400px;
  font-family: Consolas, Monaco, "Andale Mono", "Ubuntu Mono", monospace;
  line-height: 1.6;
  tab-size: 4;
  -moz-tab-size: 4;
  transition: border-color 0.2s, box-shadow 0.2s;
}

textarea:focus {
  outline: none;
}

/* 纯文本编辑器暗色模式 */
textarea.bg-gray-800 {
  color: #d4d4d4;
}

/* 预览区域的文字颜色 */
:deep(.vditor-reset) {
  color: v-bind('props.darkMode ? "#d4d4d4" : "#374151"') !important;
}

/* 表格暗色模式背景 */
:deep(.vditor-reset table),
:deep(.vditor-reset thead),
:deep(.vditor-reset tbody),
:deep(.vditor-reset tr),
:deep(.vditor-reset th),
:deep(.vditor-reset td) {
  background-color: v-bind('props.darkMode ? "transparent" : ""') !important;
  background: v-bind('props.darkMode ? "transparent" : ""') !important;
}
</style>
