// 文件类型常量（与后端完全一致）
export const FileType = {
  UNKNOWN: 0, // 未知文件
  FOLDER: 1, // 文件夹
  VIDEO: 2, // 视频文件
  AUDIO: 3, // 音频文件
  TEXT: 4, // 文本文件
  IMAGE: 5, // 图片文件
  OFFICE: 6, // Office文档
  DOCUMENT: 7, // 文档文件
};

// 电子书扩展名（foliate-js 支持的主流格式）
const EBOOK_EXTENSIONS = new Set(["epub", "mobi", "azw3", "azw", "fb2", "cbz"]);

/**
 * 获取文件扩展名
 * @param {string} filename - 文件名
 * @returns {string} 扩展名（小写）
 */
export function getExtension(filename) {
  if (!filename) return "";
  const parts = filename.split(".");
  return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : "";
}

/**
 * 获取文件图标类型（用于fileTypeIcons.js）
 * @param {Object} fileObject - 文件对象，包含type字段
 * @returns {string} 图标类型
 */
export function getIconType(fileObject) {
  const filename = fileObject?.filename || fileObject?.name || "";
  const ext = getExtension(filename);
  if (EBOOK_EXTENSIONS.has(ext)) {
    return "book";
  }

  const iconMap = {
    [FileType.UNKNOWN]: "file",
    [FileType.FOLDER]: "folder",
    [FileType.VIDEO]: "video",
    [FileType.AUDIO]: "audio",
    [FileType.TEXT]: "text",
    [FileType.IMAGE]: "image",
    [FileType.OFFICE]: "document",
    [FileType.DOCUMENT]: "document",
  };
  return iconMap[fileObject?.type] || iconMap[FileType.UNKNOWN];
}

/**
 * 获取文件显示名称（去除扩展名）
 * @param {string} filename - 文件名
 * @returns {string} 显示名称
 */
export function getDisplayName(filename) {
  if (!filename) return "";
  const lastDotIndex = filename.lastIndexOf(".");
  if (lastDotIndex === -1) return filename;
  return filename.slice(0, lastDotIndex);
}
