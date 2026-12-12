import { handleMonkeytype } from "./handlers/monkeytype.js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    switch (url.pathname) {
      case "/monkeytype":
        return handleMonkeytype(request, env, ctx);

      default:
        return new Response("Not found", { status: 404 });
    }
  },
};