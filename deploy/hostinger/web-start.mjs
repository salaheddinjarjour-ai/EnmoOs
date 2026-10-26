// Hostinger's entry file for app.enmo.marketing (docs/HOSTINGER.md): the standalone Next.js
// server. Next listens on HOSTNAME, which Linux shells set to the machine's own name; listen on
// every interface instead, as Next does by default, so the host's web server can reach it.
process.env.HOSTNAME = process.env.ENMO_LISTEN_HOST || "0.0.0.0";

await import("./server.js");
