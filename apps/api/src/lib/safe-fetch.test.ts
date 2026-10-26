import { describe, expect, it } from "vitest";
import {
  SiteFetchError,
  checkSiteUrlShape,
  createSiteFetcher,
  decodeText,
  isPublicAddress,
  type PinnedRequest,
  type PinnedResponse,
  type SiteFetchErrorCode,
  type SiteFetchOptions,
} from "./safe-fetch";

const PUBLIC_IP = "93.184.216.34";
const HTML: SiteFetchOptions = { allow: ["html"], maxBytes: 1000 };

interface FakeReply {
  status?: number;
  headers?: Record<string, string>;
  body?: string | readonly string[];
  /** A body that never ends, for the time limit. */
  stall?: boolean;
}

/** A transport that answers from a script and remembers every request and response it served. */
function fakeNetwork(script: (request: PinnedRequest, call: number) => FakeReply) {
  const requests: PinnedRequest[] = [];
  const responses: { destroyed: boolean; chunksRead: number }[] = [];
  const transport = (request: PinnedRequest): Promise<PinnedResponse> => {
    const reply = script(request, requests.length);
    requests.push(request);
    const state = { destroyed: false, chunksRead: 0 };
    responses.push(state);
    const chunks = typeof reply.body === "string" ? [reply.body] : [...(reply.body ?? [])];
    return Promise.resolve({
      status: reply.status ?? 200,
      headers: { "content-type": "text/html; charset=utf-8", ...reply.headers },
      body: (async function* () {
        for (const chunk of chunks) {
          state.chunksRead += 1;
          yield Buffer.from(chunk);
        }
        if (reply.stall) await new Promise(() => undefined);
      })(),
      destroy: () => {
        state.destroyed = true;
      },
    });
  };
  return { transport, requests, responses };
}

function resolver(answers: Record<string, string[]> | ((host: string) => string[])) {
  const calls: string[] = [];
  const resolve = (host: string) => {
    calls.push(host);
    const list = typeof answers === "function" ? answers(host) : answers[host];
    if (!list) return Promise.reject(new Error("ENOTFOUND"));
    return Promise.resolve(
      list.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })),
    );
  };
  return { resolve, calls };
}

async function codeOf(work: Promise<unknown>): Promise<SiteFetchErrorCode> {
  try {
    await work;
  } catch (error) {
    if (error instanceof SiteFetchError) return error.code;
    throw error;
  }
  throw new Error("expected the fetch to be refused");
}

describe("isPublicAddress", () => {
  it.each([
    "8.8.8.8",
    "1.1.1.1",
    PUBLIC_IP,
    "172.15.255.255",
    "172.32.0.0",
    "100.63.255.255",
    "100.128.0.0",
    "2606:4700:4700::1111",
    "2001:4860:4860::8888",
    "::ffff:8.8.8.8",
    "64:ff9b::808:808",
    "2002:808:808::1",
  ])("accepts %s", (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it.each([
    // IPv4: this network, private, shared (CGNAT), loopback, link-local, metadata, reserved
    "0.0.0.0",
    "10.0.0.1",
    "10.255.255.255",
    "100.64.0.1",
    "100.127.255.255",
    "100.100.100.200",
    "127.0.0.1",
    "127.255.255.254",
    "169.254.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.192",
    "192.0.2.1",
    "192.168.1.1",
    "198.18.0.1",
    "198.51.100.7",
    "203.0.113.9",
    "224.0.0.1",
    "240.0.0.1",
    "255.255.255.255",
    "168.63.129.16",
    // IPv6: unspecified, loopback, link-local, unique local (incl. AWS metadata), multicast, site-local
    "::",
    "::1",
    "fe80::1",
    "fc00::1",
    "fd00:ec2::254",
    "ff02::1",
    "fec0::1",
    "100::1",
    // IPv6 carrying an IPv4 address: the IPv4 rules apply
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:10.0.0.1",
    "::ffff:169.254.169.254",
    "::127.0.0.1",
    "64:ff9b::7f00:1",
    "64:ff9b:1::1",
    "2002:7f00:1::1",
    "2002:a9fe:a9fe::1",
    // reserved IPv6 blocks
    "2001:db8::1",
    "2001::1",
    "3fff::1",
  ])("refuses %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it("refuses anything that is not an address", () => {
    for (const text of [
      "",
      "localhost",
      "example.com",
      "1.2.3",
      "999.1.1.1",
      "fe80::1%eth0",
      "::g",
    ]) {
      expect(isPublicAddress(text)).toBe(false);
    }
  });
});

describe("the address rules, before any network", () => {
  it("accepts a plain https address", () => {
    expect(checkSiteUrlShape("https://www.example.com/about?x=1").hostname).toBe("www.example.com");
    expect(checkSiteUrlShape("https://example.com:443/").hostname).toBe("example.com");
  });

  it.each([
    ["http://example.com/", "not_https"],
    ["ftp://example.com/", "not_https"],
    ["javascript:alert(1)", "not_https"],
    ["//example.com", "bad_url"],
    ["example.com", "bad_url"],
    ["https://user:pass@example.com/", "bad_url"],
    ["https://example.com:8443/", "bad_url"],
    ["https://localhost/", "blocked_address"],
    ["https://LOCALHOST./", "blocked_address"],
    ["https://app.localhost/", "blocked_address"],
    ["https://printer.local/", "blocked_address"],
    ["https://metadata.google.internal/", "blocked_address"],
    ["https://intranet/", "blocked_address"],
    ["https://127.0.0.1/", "blocked_address"],
    ["https://127.1/", "blocked_address"],
    ["https://2130706433/", "blocked_address"],
    ["https://0x7f.0.0.1/", "blocked_address"],
    ["https://0177.0.0.1/", "blocked_address"],
    ["https://10.1.2.3/", "blocked_address"],
    ["https://100.64.0.1/", "blocked_address"],
    ["https://169.254.169.254/latest/meta-data/", "blocked_address"],
    ["https://[::1]/", "blocked_address"],
    ["https://[::ffff:127.0.0.1]/", "blocked_address"],
    ["https://[fd00:ec2::254]/", "blocked_address"],
    ["https://[fe80::1]/", "blocked_address"],
  ] as const)("refuses %s", (address, code) => {
    let thrown: unknown;
    try {
      checkSiteUrlShape(address);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(SiteFetchError);
    expect((thrown as SiteFetchError).code).toBe(code);
  });
});

describe("the fetcher", () => {
  it("reads a public page, connecting to the address it checked", async () => {
    const network = fakeNetwork(() => ({ body: "<html>hi</html>" }));
    const dns = resolver({ "www.example.com": [PUBLIC_IP] });
    const fetcher = createSiteFetcher({ resolve: dns.resolve, transport: network.transport });

    const result = await fetcher.fetch("https://www.example.com/", HTML);

    expect(result).toMatchObject({
      url: "https://www.example.com/",
      contentType: "text/html",
      charset: "utf-8",
      kind: "html",
      redirects: 0,
    });
    expect(decodeText(result)).toBe("<html>hi</html>");
    expect(network.requests).toHaveLength(1);
    expect(network.requests[0]).toMatchObject({ address: PUBLIC_IP, family: 4 });
    expect(network.requests[0]?.url.hostname).toBe("www.example.com");
    expect(network.responses[0]?.destroyed).toBe(true);
  });

  it("looks the host up once per hop, so a second DNS answer can never take its place", async () => {
    let lookups = 0;
    const network = fakeNetwork(() => ({ body: "ok" }));
    const fetcher = createSiteFetcher({
      // The first answer is public; any later one would be the loopback address.
      resolve: () => {
        lookups += 1;
        return Promise.resolve([{ address: lookups === 1 ? PUBLIC_IP : "127.0.0.1", family: 4 }]);
      },
      transport: network.transport,
    });
    await fetcher.fetch("https://rebind.example/", HTML);
    expect(lookups).toBe(1);
    expect(network.requests.map((request) => request.address)).toEqual([PUBLIC_IP]);
  });

  it.each([
    ["a private address", ["10.0.0.5"]],
    ["loopback", ["127.0.0.1"]],
    ["the metadata address", ["169.254.169.254"]],
    ["a shared (CGNAT) address", ["100.64.1.1"]],
    ["IPv6 loopback", ["::1"]],
    ["an IPv4-mapped private address", ["::ffff:10.0.0.1"]],
    ["a private address among public ones", [PUBLIC_IP, "192.168.0.10"]],
  ])("refuses a host that resolves to %s", async (_name, answers) => {
    const network = fakeNetwork(() => ({ body: "secret" }));
    const dns = resolver({ "sneaky.example": answers });
    const fetcher = createSiteFetcher({ resolve: dns.resolve, transport: network.transport });
    expect(await codeOf(fetcher.fetch("https://sneaky.example/", HTML))).toBe("blocked_address");
    expect(network.requests).toHaveLength(0);
  });

  it("refuses literal private addresses without asking DNS or connecting", async () => {
    const network = fakeNetwork(() => ({ body: "secret" }));
    const dns = resolver({});
    const fetcher = createSiteFetcher({ resolve: dns.resolve, transport: network.transport });
    for (const address of ["https://127.0.0.1/", "https://[::1]/", "https://169.254.169.254/"]) {
      expect(await codeOf(fetcher.fetch(address, HTML))).toBe("blocked_address");
    }
    expect(dns.calls).toEqual([]);
    expect(network.requests).toHaveLength(0);
  });

  it("refuses plain http, and never connects", async () => {
    const network = fakeNetwork(() => ({ body: "x" }));
    const fetcher = createSiteFetcher({
      resolve: resolver(() => [PUBLIC_IP]).resolve,
      transport: network.transport,
    });
    expect(await codeOf(fetcher.fetch("http://www.example.com/", HTML))).toBe("not_https");
    expect(network.requests).toHaveLength(0);
  });

  it("reports a host that does not resolve", async () => {
    const fetcher = createSiteFetcher({
      resolve: resolver({}).resolve,
      transport: fakeNetwork(() => ({})).transport,
    });
    expect(await codeOf(fetcher.fetch("https://nowhere.example/", HTML))).toBe("unresolvable");
    const empty = createSiteFetcher({
      resolve: () => Promise.resolve([]),
      transport: fakeNetwork(() => ({})).transport,
    });
    expect(await codeOf(empty.fetch("https://nowhere.example/", HTML))).toBe("unresolvable");
  });

  describe("redirects", () => {
    it("follows a relative and an absolute redirect, checking each hop", async () => {
      const dns = resolver(() => [PUBLIC_IP]);
      const network = fakeNetwork((request) => {
        const path = request.url.pathname;
        if (path === "/") return { status: 301, headers: { location: "/en/" } };
        if (path === "/en/")
          return { status: 302, headers: { location: "https://cdn.example.org/home" } };
        return { body: "home" };
      });
      const fetcher = createSiteFetcher({ resolve: dns.resolve, transport: network.transport });
      const result = await fetcher.fetch("https://www.example.com/", HTML);
      expect(result).toMatchObject({ url: "https://cdn.example.org/home", redirects: 2 });
      expect(dns.calls).toEqual(["www.example.com", "www.example.com", "cdn.example.org"]);
      expect(network.responses.every((response) => response.destroyed)).toBe(true);
    });

    it("refuses a redirect into plain http", async () => {
      const network = fakeNetwork(() => ({
        status: 302,
        headers: { location: "http://www.example.com/" },
      }));
      const fetcher = createSiteFetcher({
        resolve: resolver(() => [PUBLIC_IP]).resolve,
        transport: network.transport,
      });
      expect(await codeOf(fetcher.fetch("https://www.example.com/", HTML))).toBe("not_https");
      expect(network.requests).toHaveLength(1);
    });

    it.each([
      "https://127.0.0.1/admin",
      "https://[::1]/",
      "https://169.254.169.254/latest/meta-data/",
      "https://10.0.0.8/",
      "https://[::ffff:10.0.0.8]/",
      "https://2130706433/",
    ])("refuses a redirect to the address %s", async (location) => {
      const network = fakeNetwork((_request, call) =>
        call === 0 ? { status: 302, headers: { location } } : { body: "secret" },
      );
      const fetcher = createSiteFetcher({
        resolve: resolver(() => [PUBLIC_IP]).resolve,
        transport: network.transport,
      });
      expect(await codeOf(fetcher.fetch("https://www.example.com/", HTML))).toBe("blocked_address");
      expect(network.requests).toHaveLength(1);
    });

    it("refuses a redirect to a name that resolves to a private address", async () => {
      const dns = resolver({
        "www.example.com": [PUBLIC_IP],
        "internal.example.com": ["10.1.1.1"],
      });
      const network = fakeNetwork((_request, call) =>
        call === 0
          ? { status: 307, headers: { location: "https://internal.example.com/" } }
          : { body: "secret" },
      );
      const fetcher = createSiteFetcher({ resolve: dns.resolve, transport: network.transport });
      expect(await codeOf(fetcher.fetch("https://www.example.com/", HTML))).toBe("blocked_address");
      expect(network.requests).toHaveLength(1);
    });

    it("follows three redirects and refuses the fourth", async () => {
      const hops = (count: number) =>
        fakeNetwork((_request, call) =>
          call < count
            ? { status: 302, headers: { location: `/hop${call + 1}` } }
            : { body: "end" },
        );
      const three = hops(3);
      const ok = await createSiteFetcher({
        resolve: resolver(() => [PUBLIC_IP]).resolve,
        transport: three.transport,
      }).fetch("https://www.example.com/", HTML);
      expect(ok.redirects).toBe(3);

      const four = hops(4);
      const code = await codeOf(
        createSiteFetcher({
          resolve: resolver(() => [PUBLIC_IP]).resolve,
          transport: four.transport,
        }).fetch("https://www.example.com/", HTML),
      );
      expect(code).toBe("too_many_redirects");
      expect(four.requests).toHaveLength(4);
    });

    it("refuses a redirect that says nothing about where", async () => {
      const network = fakeNetwork(() => ({ status: 302 }));
      const fetcher = createSiteFetcher({
        resolve: resolver(() => [PUBLIC_IP]).resolve,
        transport: network.transport,
      });
      expect(await codeOf(fetcher.fetch("https://www.example.com/", HTML))).toBe("bad_status");
    });
  });

  describe("what is sent", () => {
    it("carries no cookies or credentials, on the first request or after a redirect", async () => {
      const network = fakeNetwork((_request, call) =>
        call === 0
          ? { status: 302, headers: { location: "/next", "set-cookie": "session=abc; Path=/" } }
          : { body: "ok" },
      );
      const fetcher = createSiteFetcher({
        resolve: resolver(() => [PUBLIC_IP]).resolve,
        transport: network.transport,
      });
      await fetcher.fetch("https://www.example.com/", HTML);
      expect(network.requests).toHaveLength(2);
      for (const request of network.requests) {
        const names = Object.keys(request.headers).map((name) => name.toLowerCase());
        expect(names).not.toContain("cookie");
        expect(names).not.toContain("authorization");
        expect(names).not.toContain("proxy-authorization");
        expect(names).not.toContain("referer");
      }
    });
  });

  describe("what is read", () => {
    const fetchType = async (contentType: string | null, options: SiteFetchOptions = HTML) => {
      const network = fakeNetwork(() => ({
        headers: contentType === null ? { "content-type": "" } : { "content-type": contentType },
        body: "x",
      }));
      const fetcher = createSiteFetcher({
        resolve: resolver(() => [PUBLIC_IP]).resolve,
        transport: network.transport,
      });
      return fetcher.fetch("https://www.example.com/", options);
    };

    it.each([
      "application/json",
      "application/pdf",
      "application/octet-stream",
      "application/javascript",
      "text/plain",
      "text/xml",
      "video/mp4",
      "image/png",
      null,
    ])("refuses %s when only HTML is allowed", async (contentType) => {
      expect(await codeOf(fetchType(contentType))).toBe("bad_content_type");
    });

    it("reads HTML, XHTML, CSS and images when they are asked for", async () => {
      expect((await fetchType("text/html")).kind).toBe("html");
      expect((await fetchType("TEXT/HTML; charset=ISO-8859-1")).charset).toBe("ISO-8859-1");
      expect((await fetchType("application/xhtml+xml")).kind).toBe("html");
      expect((await fetchType("text/css", { allow: ["css"], maxBytes: 100 })).kind).toBe("css");
      expect((await fetchType("image/svg+xml", { allow: ["image"], maxBytes: 100 })).kind).toBe(
        "image",
      );
      expect(await codeOf(fetchType("text/css", HTML))).toBe("bad_content_type");
      expect(await codeOf(fetchType("text/html", { allow: ["css"], maxBytes: 100 }))).toBe(
        "bad_content_type",
      );
    });

    it("refuses an error status", async () => {
      for (const status of [403, 404, 500]) {
        const network = fakeNetwork(() => ({ status, body: "nope" }));
        const fetcher = createSiteFetcher({
          resolve: resolver(() => [PUBLIC_IP]).resolve,
          transport: network.transport,
        });
        expect(await codeOf(fetcher.fetch("https://www.example.com/", HTML))).toBe("bad_status");
      }
    });

    it("decodes the declared charset", async () => {
      const network = fakeNetwork(() => ({
        headers: { "content-type": "text/html; charset=windows-1252" },
        body: "café",
      }));
      const result = await createSiteFetcher({
        resolve: resolver(() => [PUBLIC_IP]).resolve,
        transport: network.transport,
      }).fetch("https://www.example.com/", HTML);
      // The fake sends the text as UTF-8 bytes, so the bytes read back as Latin-1 characters.
      expect(decodeText(result)).toBe("cafÃ©");
      expect(decodeText({ ...result, charset: "no-such-charset" })).toBe("café");
    });
  });

  describe("size", () => {
    it("refuses a page whose declared length is over the cap without reading it", async () => {
      const network = fakeNetwork(() => ({ headers: { "content-length": "1001" }, body: ["x"] }));
      const fetcher = createSiteFetcher({
        resolve: resolver(() => [PUBLIC_IP]).resolve,
        transport: network.transport,
      });
      expect(await codeOf(fetcher.fetch("https://www.example.com/", HTML))).toBe("too_large");
      expect(network.responses[0]).toEqual({ destroyed: true, chunksRead: 0 });
    });

    it("stops reading a body that grows past the cap, whatever it declared", async () => {
      const network = fakeNetwork(() => ({
        body: Array.from({ length: 50 }, () => "x".repeat(100)),
      }));
      const fetcher = createSiteFetcher({
        resolve: resolver(() => [PUBLIC_IP]).resolve,
        transport: network.transport,
      });
      expect(await codeOf(fetcher.fetch("https://www.example.com/", HTML))).toBe("too_large");
      expect(network.responses[0]?.destroyed).toBe(true);
      // Ten chunks fill the cap; the eleventh trips it, and nothing after is read.
      expect(network.responses[0]?.chunksRead).toBe(11);
    });

    it("reads a body exactly at the cap", async () => {
      const network = fakeNetwork(() => ({ body: "x".repeat(1000) }));
      const fetcher = createSiteFetcher({
        resolve: resolver(() => [PUBLIC_IP]).resolve,
        transport: network.transport,
      });
      expect((await fetcher.fetch("https://www.example.com/", HTML)).body).toHaveLength(1000);
    });
  });

  describe("time limit", () => {
    it("gives up on a site that never answers", async () => {
      const fetcher = createSiteFetcher({
        resolve: resolver(() => [PUBLIC_IP]).resolve,
        transport: () => new Promise<PinnedResponse>(() => undefined),
        timeoutMs: 20,
      });
      expect(await codeOf(fetcher.fetch("https://slow.example/", HTML))).toBe("timeout");
    });

    it("gives up on a body that stalls", async () => {
      const network = fakeNetwork(() => ({ body: ["<html>"], stall: true }));
      const fetcher = createSiteFetcher({
        resolve: resolver(() => [PUBLIC_IP]).resolve,
        transport: network.transport,
        timeoutMs: 20,
      });
      expect(await codeOf(fetcher.fetch("https://slow.example/", HTML))).toBe("timeout");
      expect(network.responses[0]?.destroyed).toBe(true);
    });

    it("gives up on a DNS lookup that never returns", async () => {
      const fetcher = createSiteFetcher({
        resolve: () => new Promise(() => undefined),
        transport: fakeNetwork(() => ({})).transport,
        timeoutMs: 20,
      });
      expect(await codeOf(fetcher.fetch("https://slow.example/", HTML))).toBe("timeout");
    });
  });

  it("reports a refused connection as a network failure", async () => {
    const fetcher = createSiteFetcher({
      resolve: resolver(() => [PUBLIC_IP]).resolve,
      transport: () => Promise.reject(new Error("ECONNREFUSED")),
    });
    expect(await codeOf(fetcher.fetch("https://down.example/", HTML))).toBe("network");
  });
});
