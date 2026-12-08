import { createServer } from "node:http";

await import("./build.mjs");
const { default: worker } = await import("./dist/server/index.js");
const server = createServer(async (request, response) => {
  const result = await worker.fetch(
    new Request(new URL(request.url, "http://localhost")),
  );
  response.writeHead(result.status, Object.fromEntries(result.headers));
  response.end(Buffer.from(await result.arrayBuffer()));
});

server.listen(Number(process.env.PORT || 3000), "0.0.0.0", () => {
  console.log(
    "PATH Board running at http://localhost:" + server.address().port,
  );
});
