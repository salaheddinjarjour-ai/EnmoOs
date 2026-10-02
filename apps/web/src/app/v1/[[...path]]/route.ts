import { proxyFromNode } from "@/server/node-proxy";

// /v1/* (every API route, the SSE stream included) when the app runs on Node: src/server/node-proxy.ts.
export const dynamic = "force-dynamic";

export {
  proxyFromNode as GET,
  proxyFromNode as HEAD,
  proxyFromNode as POST,
  proxyFromNode as PUT,
  proxyFromNode as PATCH,
  proxyFromNode as DELETE,
  proxyFromNode as OPTIONS,
};
