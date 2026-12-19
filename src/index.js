import { handleMonkeytype } from "./handlers/monkeytype.js";
import { handleGenshin } from "./handlers/genshin.js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    switch (url.pathname) {
      case "/monkeytype":
        return handleMonkeytype(request, env, ctx);

      case "/genshin":
        return handleGenshin(request, env, ctx);

      default:
        return new Response("Not found", { status: 404 });
    }
  },
};