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

export async function openPrivateFile(file) {
  const content = await fetchPrivateFile(file);
  const objectUrl = URL.createObjectURL(content);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = file.filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
}
