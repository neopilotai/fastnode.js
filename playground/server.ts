export default {
  fetch(req: Request) {
    const { pathname } = new URL(req.url);
    if (pathname === "/server-entry") {
      return new Response("Hello from the custom server entry!", {
        headers: { "content-type": "text/plain" },
      });
    }
    // This file is registered as the `/**` catch-all route: it only sees
    // requests that no scanned route in `server/` matched.
    return new Response("Not found", { status: 404 });
  },
};
