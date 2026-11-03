import net from "node:net";

/*
 * A TCP hop that holds every packet for half a round trip each way, so a test can count the round
 * trips a read waits on: through it, the local Postgres answers the way a hosted one does (the
 * live API reaches Supabase's pooler in Frankfurt over the internet, tens of milliseconds a trip).
 */

export interface LatencyLink {
  /** `url` with its host and port pointed at the link. */
  via(url: string): string;
  close(): Promise<void>;
}

export async function openLatencyLink(roundTripMs: number, target: string): Promise<LatencyLink> {
  const { hostname, port } = new URL(target);
  const delay = roundTripMs / 2;
  const sockets = new Set<net.Socket>();
  const server = net.createServer((inbound) => {
    const outbound = net.connect(Number(port), hostname);
    for (const [from, to] of [
      [inbound, outbound],
      [outbound, inbound],
    ] as const) {
      sockets.add(from);
      // Equal delays fire in order, so the stream is never reordered.
      from.on("data", (chunk) => setTimeout(() => to.write(chunk), delay));
      from.on("close", () => setTimeout(() => to.destroy(), delay));
      from.on("error", () => to.destroy());
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const linkPort = (server.address() as net.AddressInfo).port;
  return {
    via(url) {
      const linked = new URL(url);
      linked.hostname = "127.0.0.1";
      linked.port = String(linkPort);
      return linked.toString();
    },
    close: () =>
      new Promise((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}
