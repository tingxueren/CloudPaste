import { getFullApiUrl } from "@/api/config.js";
import { buildAuthHeadersForRequest } from "@/modules/security/index.js";

export async function fetchPrivateFile(file, signal) {
  const headers = buildAuthHeadersForRequest({});
  const password = file.currentPassword || file.plain_password;
  if (password) headers["X-Share-Password"] = encodeURIComponent(password);
  const response = await fetch(getFullApiUrl(`/s/${encodeURIComponent(file.slug)}`), {
    headers, signal, cache: "no-store", redirect: "error",
  });
  if (!response.ok) throw new Error(`读取文件失败 (${response.status})`);
  return response.blob();
}

export async function openPrivateFile(file, preview = false) {
  const safeImage = /^image\/(jpeg|png|gif|webp|avif|bmp)$/i.test(file.mimetype);
  if (preview && !safeImage) {
    window.open(`/file/${encodeURIComponent(file.slug)}`, "_blank", "noopener,noreferrer");
    return;
  }
  const viewer = preview && safeImage ? window.open("about:blank", "_blank") : null;
  if (viewer) viewer.opener = null;
  try {
    const content = await fetchPrivateFile(file);
    if (viewer && !viewer.closed) {
      const image = viewer.document.createElement("img");
      const objectUrl = viewer.URL.createObjectURL(content);
      image.src = objectUrl;
      image.alt = file.filename;
      image.style.maxWidth = "100%";
      viewer.document.title = file.filename;
      viewer.document.body.appendChild(image);
    } else {
      const objectUrl = URL.createObjectURL(content);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = file.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    }
  } catch (error) {
    viewer?.close();
    throw error;
  }
}
