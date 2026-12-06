/**
 * Cloudflare Pages中间件
 * 用于在运行时动态替换配置文件中的环境变量
 */
export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);

  // 只处理对config.js的请求
  if (url.pathname === "/config.js") {
    const backendUrl = env.VITE_BACKEND_URL || "http://localhost:8787";
    const modifiedText = `window.appConfig = ${JSON.stringify({ backendUrl })};`;

    // 返回修改后的配置文件
    return new Response(modifiedText, {
      headers: {
        "Content-Type": "application/javascript",
        "Link": `<${new URL(backendUrl, url).origin}>; rel=preconnect; crossorigin`,
        "Cache-Control": "private, max-age=60, must-revalidate",
      },
    });
  }

  // 对于其他请求，正常处理
  return next();
}
