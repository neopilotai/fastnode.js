export default () => {
  return new Response(
    `<!doctype html>
<html>
  <head><title>Nitro Playground</title></head>
  <body>
    <h1>Nitro Playground</h1>
    <ul>
      <li><a href="/hello">/hello</a> — scanned route (<code>server/routes/hello.get.ts</code>)</li>
      <li><a href="/api/health">/api/health</a> — API route (<code>server/api/health.get.ts</code>)</li>
      <li><a href="/server-entry">/server-entry</a> — custom server entry (<code>server.ts</code>)</li>
      <li><a href="/robots.txt">/robots.txt</a> — static asset (<code>public/robots.txt</code>)</li>
    </ul>
  </body>
</html>`,
    { headers: { "content-type": "text/html" } }
  );
};
