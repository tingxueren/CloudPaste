import { NotFoundError } from "../../http/errors.js";
import { getPrincipal } from "../middleware/securityContext.js";

export function requireShareReader(context, share) {
  if (share.is_public === 1 || share.is_public === true) return;
  const principal = getPrincipal(context);
  if (principal.isAdmin) return;
  if (principal.type === "apiKey" && principal.id && principal.attributes?.role !== "GUEST" && share.created_by === `apikey:${principal.id}`) return;
  throw new NotFoundError("分享不存在或已被删除");
}
