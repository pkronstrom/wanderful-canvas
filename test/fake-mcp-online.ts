// A small MCP server at an address, with a sign-in, for the tests and for trying the page: bun test/fake-mcp-online.ts [port]
import { createHash } from "node:crypto";

type Json = Record<string, any>;
export type Ways = Partial<{
  /** Speaks the version without a handshake. */ newer: boolean;
  /** Wants a sign-in. */ closed: boolean;
  /** Answers in a stream. */ stream: boolean;
  /** Takes the place of an answer. */ instead(request: Request, url: URL): Response | undefined | Promise<Response | undefined>;
  /** Changes of what the sign-in says. */ resource: Json; issuer: Json; token: Json;
  tools: Json[];
  /** Knows no session any more after this many calls. */ forgets: number;
}>;

export function fakeOnline(ways: Ways = {}, port = 0) {
  const seen = { posts: [] as { headers: Record<string, string>; body: Json }[], registered: [] as Json[], tokens: [] as Json[], paths: [] as string[] };
  const good = { access: new Set<string>(), refresh: new Set<string>(), codes: new Map<string, string>() };
  let sessions = new Set<string>();
  let calls = 0;
  const server = Bun.serve({ port, hostname: "127.0.0.1", async fetch(request) {
    const url = new URL(request.url);
    const own = url.origin;
    seen.paths.push(`${request.method} ${url.pathname}`);
    const other = await ways.instead?.(request, url);
    if (other) return other;
    if (url.pathname === "/.well-known/oauth-protected-resource/mcp") return Response.json({ resource: `${own}/mcp`, authorization_servers: [own], scopes_supported: ["read"], ...ways.resource });
    if (url.pathname === "/.well-known/oauth-authorization-server") return Response.json({ issuer: own, authorization_endpoint: `${own}/authorize`, token_endpoint: `${own}/token`, registration_endpoint: `${own}/register`, code_challenge_methods_supported: ["S256"], authorization_response_iss_parameter_supported: true, ...ways.issuer });
    if (url.pathname === "/register") {
      seen.registered.push(await request.json() as Json);
      return Response.json({ client_id: `client-${seen.registered.length}` }, { status: 201 });
    }
    if (url.pathname === "/authorize") {
      const code = crypto.randomUUID();
      good.codes.set(code, url.searchParams.get("code_challenge")!);
      const back = new URL(url.searchParams.get("redirect_uri")!);
      for (const [name, value] of [["code", code], ["state", url.searchParams.get("state")!], ["iss", own]] as const) back.searchParams.set(name, value);
      return Response.redirect(back.href, 302);
    }
    if (url.pathname === "/token") {
      const asked = Object.fromEntries(new URLSearchParams(await request.text()));
      seen.tokens.push(asked);
      const fine = asked.grant_type === "refresh_token" ? good.refresh.delete(asked.refresh_token!) : good.codes.get(asked.code!) === createHash("sha256").update(asked.code_verifier ?? "").digest("base64url") && good.codes.delete(asked.code!);
      if (!fine) return Response.json({ error: "invalid_grant" }, { status: 400 });
      const [access, refresh] = [`access-${crypto.randomUUID()}`, `refresh-${crypto.randomUUID()}`];
      good.access.add(access);
      good.refresh.add(refresh);
      return Response.json({ access_token: access, refresh_token: refresh, token_type: "Bearer", expires_in: 3600, ...ways.token });
    }
    if (url.pathname !== "/mcp") return new Response("", { status: 404 });
    const token = request.headers.get("authorization")?.replace("Bearer ", "");
    if (ways.closed && !good.access.has(token ?? "")) return new Response("", { status: 401, headers: { "www-authenticate": `Bearer resource_metadata="${own}/.well-known/oauth-protected-resource/mcp", scope="read write"` } });
    const session = request.headers.get("mcp-session-id") ?? "";
    if (request.method === "DELETE") return sessions.delete(session), new Response("");
    const body = await request.json() as Json;
    seen.posts.push({ headers: Object.fromEntries(request.headers as never), body });
    const { id, method, params = {} } = body;
    const say = (message: Json, status = 200, headers: Record<string, string> = {}) => {
      const text = JSON.stringify({ jsonrpc: "2.0", id, ...message });
      if (!ways.stream || status !== 200) return new Response(text, { status, headers: { "content-type": "application/json", ...headers } });
      return new Response(`: hello\r\n\r\nevent: message\r\ndata: {"jsonrpc":"2.0","method":"notifications/message"}\r\n\r\ndata: ${text}\r\n\r\n`, { headers: { "content-type": "text/event-stream", ...headers } });
    };
    if (ways.newer) {
      if (request.headers.get("mcp-method") !== method || request.headers.get("mcp-protocol-version") !== "2026-07-28") return say({ error: { code: -32020, message: "headers" } }, 400);
      if (method === "server/discover") return say({ result: { supportedVersions: ["2026-07-28"] } });
    } else {
      if (method === "initialize") {
        const fresh = crypto.randomUUID();
        sessions.add(fresh);
        return say({ result: { protocolVersion: "2025-11-25", capabilities: {} } }, 200, { "mcp-session-id": fresh });
      }
      if (!sessions.has(session)) return new Response("", { status: session ? 404 : 400 });
      if (id === undefined) return new Response("", { status: 202 });
    }
    if (method === "tools/list") return say({ result: { tools: ways.tools ?? [{ name: "echo", description: "Says it again.", inputSchema: { type: "object", properties: { text: { type: "string" } } } }] } });
    if (method === "tools/call") {
      if (ways.forgets !== undefined && ++calls === ways.forgets) return sessions = new Set(), new Response("", { status: 404 });
      return say({ result: { content: [{ type: "text", text: `${params.arguments?.text} ${token ?? ""}`.trim() }] } });
    }
    return say({ error: { code: -32601, message: "Method not found" } }, ways.newer ? 404 : 200);
  } });
  return { address: `http://127.0.0.1:${server.port}/mcp`, origin: `http://127.0.0.1:${server.port}`, seen, good, stop: () => server.stop(true) };
}

if (import.meta.main) console.log(fakeOnline({ closed: true }, Number(process.argv[2] ?? 0)).address);
