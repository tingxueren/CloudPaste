// Both admin entry routes import this module. The public editor never needs it.
import i18n from "./index.js";
import messages from "./locales/zh-CN/admin.js";

i18n.global.mergeLocaleMessage("zh-CN", messages);
