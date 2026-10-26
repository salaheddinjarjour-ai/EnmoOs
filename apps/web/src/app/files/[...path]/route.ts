import { proxyFromNode } from "@/server/node-proxy";

// /files/* (STORAGE_DRIVER=local assets) when the app runs on Node: src/server/node-proxy.ts.
export const dynamic = "force-dynamic";

export { proxyFromNode as GET, proxyFromNode as HEAD };
