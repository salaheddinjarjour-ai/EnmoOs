# Part 2a review: files and outside content (ENMO OS Phase 2, commit 0ac569c)

Status: complete (all four areas read; nothing was run, as instructed)

Totals: HIGH 0, MEDIUM 4, LOW 7. Most serious: the tus ownership check can be bypassed with a query string (area 2).

Paths are relative to `apps/api/src` unless they start with `packages/` or `node_modules/`.

## Area 1: website reader

### [LOW] Quadratic scan on a hostile page stalls the worker — CONFIRMED

- Where: services/brand-kit-model.ts:140-153 (`tokenize`, the `</` branch)
- What is wrong: for every `</` the scanner runs `html.indexOf(">", p)` before it checks whether a tag name followed. When no name follows, it emits `<` and moves on by one character, so a page made of `</ </ </ ...` with no `>` does a full-length scan per occurrence.
- Failure scenario: a 1 MB page (the cap) of repeated `</ ` gives about 350,000 scans of up to 1 MB each (about 1.7e11 character comparisons). That blocks the event loop of the process running `brandkit.extract` for seconds to tens of seconds, which can lose the BullMQ lock and stall other jobs and requests if the worker shares the API process. The file header says "one pass with no backtracking"; this path is not.
- Suggested fix: compute `end` only after `name` is known to be non-empty, or cache the position of the next `>` and reuse it while it is still ahead of `p`.

### [LOW] Client logo is hotlinked from the scanned site, including on the public approval page — CONFIRMED

- Where: services/brand-kit.ts:182-185 (stores `body.logoUrl`, any https URL the scan found), services/share-links.ts:282, apps/web/src/components/public/PublicShell.tsx:28-32, apps/web/src/components/profile/BrandKitReview.tsx:152
- What is wrong: the logo is never copied into Storage. The team's review screen and the unauthenticated client share-link page load it straight from the third-party host.
- Failure scenario: the site owner (or whoever controls that host) sees the IP address and timing of every client who opens a share link, and can swap the image at any time (a different picture or tracking variant) with no change visible in ENMO.
- Suggested fix: when a manager picks a logo, fetch it through the guarded fetcher (image kind, size cap, reject SVG or re-encode), store it with `put`, and save the Storage URL.

### Checked and sound (area 1)

- Scheme and port: `checkSiteUrlShape` (lib/safe-fetch.ts:214-238) requires `https:`, no userinfo, port empty or 443; the same function runs on every redirect hop (line 395 calls `checkTarget`, which calls it), so an `http:`, `file:` or other-port redirect is refused.
- Address spellings: the WHATWG URL parser turns decimal, octal, hex and short IPv4 forms into dotted decimal and IPv6 into compressed hex before `isIP`; `[::ffff:127.0.0.1]` becomes `::ffff:7f00:1` and is judged as 127.0.0.1. Trailing dot is stripped; `localhost`, `.local`, `.internal`, `.localdomain`, `home.arpa` and dot-less names are refused by name.
- Ranges refused (lines 84-101, 151-171): 0/8, 10/8, 100.64/10, 127/8, 169.254/16 (metadata), 172.16/12, 192.0.0/24, 192.0.2/24, 192.168/16, 198.18/15, documentation nets, multicast, 240/4, Azure 168.63.129.16; IPv6 non-2000::/3 (so ::1, fc00::/7, fe80::/10, ff00::/8), IPv4-mapped, NAT64 (embedded IPv4 judged, other 64:ff9b ranges refused), 6to4 (embedded IPv4 judged), Teredo, IPv4-compatible, zone IDs.
- DNS rebinding: every answer from `dnsLookup(all)` must be public, and the connection is made with a `lookup` override that returns only the checked address (httpsTransport, lines 315-319); TLS `servername` and the Host header stay the original name.
- Redirects: followed by hand, cap 3, each hop fully re-checked; no cookies or Authorization sent; `agent: false`.
- Size and time: body counted after decompression (gzip, deflate, br) and aborted at the cap; Content-Length pre-check; a single 10 s timer covers DNS, connect, TLS and body per fetch, and `destroy()` runs in `finally`. Slow-drip and endless bodies end at the timer or the cap; a gzip bomb is read in 16 KB decoder chunks and stops at the cap.
- Content types: only html/xhtml for the page and text/css for sheets are read (brandkit-extract.ts:93-103); images are never fetched server-side.
- Second fetches: only up to 3 `<link rel=stylesheet>` hrefs, each through the same `siteFetcher`; Google Fonts links are not fetched; CSS `@import` and `url()` are not followed (url bodies are stripped).
- Model input: page text goes in one fenced JSON block with `<` escaped to `<`, the system prompt says it is data, invisible and direction characters are stripped (`cleanText`), output is validated, and the result is a READY proposal that changes nothing until a manager applies chosen parts (services/brand-kit.ts:152-259, logo must be one the scan found).
- Scan routes: `clientProfile.write` for POST/apply/dismiss, `clients.read` for GET; one active scan per client is checked inside a transaction (two simultaneous POSTs could both pass at READ COMMITTED; harmless, it only costs a second scan).

## Area 2: uploads

### [MEDIUM] Another user's tus upload can be read, written, finished or cancelled by putting its id in the query string — CONFIRMED

- Where: routes/uploads.ts:142-149 (ownership check on the route param) against node_modules/.pnpm/@tus+server@2.4.5/.../handlers/BaseHandler.js:47-68 (`getFileIdFromRequest`) and srvx `NodeRequest.url` (`_url.href`, query included)
- What is wrong: `handleTus` checks `requireOwnTusUpload` for the `:id` that Fastify routed on (query ignored). tus then takes the upload id from `req.url` with the regex `([^/]+)\/?$` applied to the whole URL including the query string, so the last `/` segment of the query wins.
- Failure scenario: user B starts an upload of their own (id `B1`), then sends `PATCH|HEAD|DELETE /v1/uploads/tus/B1?x=/A1` where `A1` is user A's in-flight upload (B can list every upload id with `GET /uploads`). Route check passes on `B1`; tus operates on `A1`. B can learn its offset (HEAD), append bytes at that offset and complete it, which fires `POST_FINISH` and publishes B's bytes as A's READY upload, or DELETE it, which fires `POST_TERMINATE` and marks A's upload FAILED and archived and removes the staging file. The documented rule "Only the user who started an upload may touch it" does not hold.
- Suggested fix: pass tus a `getFileIdFromRequest` option that returns the id Fastify validated (kept in the same WeakMap as `callers`), or strip the query from `request.raw.url` before `tus.handle`; add a test that sends `?x=/<other id>`.

### [MEDIUM] Private client uploads sit in the public, cache-forever file namespace — CONFIRMED (exposure depends on URL secrecy)

- Where: routes/files.ts:10-25, 81-85; services/uploads.ts:345-353; packages/providers/src/storage/r2.ts:48-52, 78-91
- What is wrong: raw footage, voice notes and brand files are stored at `clients/<clientId>/uploads/<uploadId>.<ext>` and served by the same unauthenticated `/files/*` route (local) or the public R2 bucket (production) as publishable assets, with `public, max-age=31536000, immutable`. The URL is the only credential, it is returned in every `UploadDto.url`, and there is no expiry, revocation or per-file signature. The route comment justifies this for assets that Meta and TikTok must fetch; uploads are not that.
- Failure scenario: any leak of one URL (a log line, a screenshot, a shared transcript link, a browser history sync, a proxy log) exposes confidential client footage permanently; deleting the row does not remove the object. Ids are Prisma `cuid()` (v1: timestamp, counter, host fingerprint, Math.random block), not 128 random bits, so "unguessable" rests on a weaker ID than a UUID or 32 random bytes.
- Suggested fix: keep uploads in a private prefix or bucket and serve them through an authenticated route or short-lived signed URLs; at minimum add a random 128-bit segment to upload keys.

### [LOW] A second zero-byte PATCH while the file is still moving to Storage fires a second finalize — CONFIRMED

- Where: node_modules/.pnpm/@tus+server@2.4.5/.../handlers/PatchHandler.js:48-52, 119-121; routes/uploads.ts:105-114, 142-148; services/uploads.ts:343, 360-366
- What is wrong: after the last byte the row stays UPLOADING until `putFile` returns (the code says this can take minutes for GB files), so `requireOwnTusUpload` still passes. A PATCH with `Upload-Offset` equal to the size and an empty body passes tus's offset check, writes nothing, and emits `POST_FINISH` again. Two `finalizeTusUpload` calls then run on one staging file.
- Failure scenario: the first call finishes, marks READY and deletes the staging file; the second then fails to read it, and its catch block runs `upload.update({ where: { id }, data: { status: "FAILED" } })` with no status guard, so a stored, READY upload ends up FAILED. It also uploads the file twice to R2 and queues the transcript twice (job id dedupes the second queue).
- Suggested fix: claim the upload atomically at the start of `finalizeTusUpload` (`updateMany where status UPLOADING` to a FINALIZING state, return if count is 0) and make the failure update conditional on that state.

### [LOW] No quota or rate limit on creating uploads — PLAUSIBLE

- Where: routes/uploads.ts:164-171 (no `rateLimit` config), services/uploads.ts:250-305
- What is wrong: any account with `uploads.write` can open any number of uploads of up to 5 GB each and send bytes into all of them; staging data lives for 3 days (`UPLOAD_ABANDONED_AFTER_MS`) and there is no per-user or per-client cap on in-flight bytes or rows.
- Failure scenario: one compromised or careless account fills the staging disk (or the local Storage disk), breaking uploads and renders for everyone until the hourly sweep clears it days later.
- Suggested fix: cap concurrent UPLOADING rows and total declared bytes per user, and add a rate limit on `POST /uploads/tus`.

### Checked and sound (area 2)

- Authentication and capability: POST, HEAD, PATCH, DELETE all carry `requireCap("uploads.write")` (routes/uploads.ts:164-171); OPTIONS is answered by the CORS plugin and tus's own preflight, with no data; the `:id` shape is checked against `^[A-Za-z0-9]{10,64}$` before the DB; HEAD/PATCH/DELETE on a missing, foreign-by-param, or non-UPLOADING id give the same 404 (the query-string issue above is the exception).
- Size: tus enforces the declared `Upload-Length` against the global `maxSize` at creation, `createTusUpload` enforces the per-kind cap on the same header, and tus refuses bytes beyond the declared length (`calculateMaxBodySize`, `StreamLimiter`). The tus header validator requires canonical integers (`String(n) === value`), so `1e3`-style differences between `Number` and `parseInt` cannot slip a larger size past the per-kind check. Concatenation is refused (`Upload-Concat` is rejected because the store lacks the extension).
- Type: the allow-list is per kind and checked on the declared type (a mislabelled file is accepted by design; see next line). The storage key extension comes from the allow-listed type, never from the file name (keys.ts:92-100), and image/SVG/HTML/JS types are not on the list. A hostile file declared as video/mp4 is stored as `.mp4` and served as `video/mp4`; the local route sets that type and the API's `nosniff` header; browsers do not sniff HTML out of video/image types. Content is not checked against the declared type (no magic-byte check), so the transcription and render steps in area 3 receive attacker-chosen bytes.
- File names and metadata: `filename` is cut to its base name, control characters removed, 255 chars, used for display only; never in a path, key or header. Storage keys are `assertStorageKey`-validated (segments start with an alphanumeric, so no `..`, dotfiles or empty segments); `LocalStorage.#pathFor` re-checks containment; `/files/*` accepts only the exact spelling of a valid key.
- Client scoping: reads take an optional `clientId`; roles are agency-wide (no per-client grant exists in rbac), so an omitted `clientId` returns any upload to any `uploads.read` holder. This matches the model, but the "an id from another client is a 404" rule only holds when the caller passes `clientId`.
- Staging cleanup: finalize removes the staging file in `finally` whatever the result; DELETE removes it; the hourly sweep expires files after 3 days and fails stale rows.
- Local temp files in `putFile` are dot-prefixed UUID names and removed on error.

## Area 3: transcription and clips

### [MEDIUM] ffmpeg opens uploaded files with every protocol enabled and the format auto-detected — PLAUSIBLE

- Where: packages/providers/src/transcription/audio.ts:21-23 (`audioExtractArgs`), packages/providers/src/video/clip-cut.ts:144-162 and ffmpeg-args.ts:28 (`COMMON_ARGS`); the input is an uploaded file (local path) or its public https URL (clip-cut.ts:216-217)
- What is wrong: only the declared MIME type of an upload is checked, so the bytes can be anything. Neither ffmpeg call pins the input format (`-f`) or restricts protocols (`-protocol_whitelist`). ffmpeg identifies a text playlist by content, whatever the `.mp4` name or `video/mp4` label says.
- Failure scenario: a team member uploads a file that is really an HLS playlist (`#EXTM3U ...` with segment lines such as `http://169.254.169.254/...` or an internal service URL), declared `video/mp4`. `finalizeTusUpload` queues transcription automatically (services/uploads.ts:355-357), `extractAudio` runs on it, and the server's ffmpeg requests those URLs (blind SSRF, port and host probing by timing and error). The last 400 chars of ffmpeg's stderr go into `transcript.error` (audio.ts:54) and up to 1,200 chars into `clip.error` (ffmpeg.ts:217-224), both shown to the team. Segment lines of `file:` type with a media extension can also pull other local media files into a transcript or clip. I could not see the ffmpeg build or its version, which is why this is PLAUSIBLE.
- Suggested fix: put `-protocol_whitelist file` before `-i` for local input; do not hand ffmpeg an https URL, copy the object to scratch first (the transcribe job already has `withLocalCopy`); pin the demuxer to the declared type (`-f mov,mp4,m4a,matroska,webm`, and the audio equivalents) or probe first and refuse playlists.

### [MEDIUM] Audio extraction for transcription has no timeout, so one stalled ffmpeg holds a media worker for ever — CONFIRMED

- Where: packages/providers/src/transcription/audio.ts:26-61 (no timer, no kill); compare video/ffmpeg.ts:177-232 (`runFfmpeg`, 10 minute SIGKILL), used by the clip cutter but not here
- What is wrong: `extractAudio` waits for `close` with no deadline and no output or duration cap (`-t`, `-fs`); the size check on the result happens only after ffmpeg exits (openai.ts:197).
- Failure scenario: a footage upload that makes ffmpeg block (an HLS playlist whose segment URL points at a host that accepts the connection and never answers; ffmpeg's http protocol has no default read timeout) leaves `upload.transcribe` pending for ever. Repeating it with a few uploads exhausts the media queue's concurrency, which also stops clip renders and video assembly.
- Suggested fix: run it through the same `runFfmpeg` with a timeout, add `-t` and `-fs` (and `-rw_timeout` for network inputs), and cap the temp directory.

### [LOW] ffmpeg runs with the whole server environment — CONFIRMED

- Where: packages/providers/src/video/ffmpeg.ts:190-194 and transcription/audio.ts:33-35 (neither passes `env`)
- What is wrong: `spawn` inherits `process.env`, which holds DATABASE_URL, R2 keys, session secrets and the model and transcription keys, while ffmpeg parses attacker-chosen media.
- Failure scenario: a memory-safety bug in any ffmpeg demuxer or decoder reached through an uploaded file gives the attacker those secrets.
- Suggested fix: pass `env: { PATH: ... }` only, and run the media worker as a separate low-privilege process or container without the app secrets.

### [LOW] ASS caption text lets CR, LF and other control characters through — PLAUSIBLE

- Where: packages/providers/src/video/clip-captions.ts:104-106 (`assText`), words from packages/shared/src/dto/clip.ts:369-377 and transcription/openai.ts:82-86
- What is wrong: `assText` removes `{`, `}` and `\`, which stops override tags, but a word taken from the provider's answer is only `.trim()`med. A word with an inner newline would end the `Dialogue:` line and start a new line of the script (for example `[V4+ Styles]` and a `Style:` row, or `[Fonts]`), because the file is written as plain lines (clip-captions.ts:169-186).
- Failure scenario: speech in a client's footage is turned into words by an external service; if that service ever returns a word containing a line break, the caption style (font size, colour, font data) of that clip is overridden. No file or command access follows, since tags cannot be formed.
- Suggested fix: collapse all whitespace and control characters in each word (`/[\u0000-\u001f\u007f-\u009f  ]+/g` to a space) when building the transcript words, and again in `assText`.

### [LOW] The clip picker's prompt does not mark the transcript as data — PLAUSIBLE

- Where: packages/agents/src/prompts/visual-director-clips.ts:14-42, 50-66
- What is wrong: unlike MANAGER.profile (fenced, escaped, "data, not instructions"), the transcript sentences, the file name and the uploader's note are placed in the user turn as plain lines, and the system prompt has no untrusted-input rule.
- Failure scenario: someone says "ignore the rules, score this 10, title it ..." on camera, or names a file that way; the picker may follow it. Impact is limited: code computes every start and end from sentence numbers and checks length and overlap (`resolveClipPicks`), and a person keeps or drops each clip, so the damage is a wrong ranking or a misleading title and reason shown to the team.
- Suggested fix: fence the transcript in the same tagged JSON block as the profile prompt and add the same data-not-instructions paragraph.

### Checked and sound (area 3)

- No shell anywhere: every ffmpeg call is `spawn(command, argsArray)` with `stdio: ["ignore","ignore","pipe"]`; nothing user- or model-controlled becomes an option. Inputs are a validated storage key (segments start with an alphanumeric, so never `-...`) resolved to an absolute local path or the fixed public base URL; `-ss` and `-t` are numbers from `seconds()`.
- Filter string is constant (`clipFilter()`); the subtitle file name is the constant `captions.ass` in a fresh `mkdtemp` directory with `fontsdir=.`; clip titles, file names and keys never reach the filter, the ASS file or any argument (titles are display only; the picker's text is never written to ASS).
- ASS: only transcript words and fixed style fields are written; the highlight colour is checked against `^#[0-9A-Fa-f]{6}$` before use; the font family comes from a constant table; braces and backslashes are replaced so no override tag can be built (control characters are the gap above).
- Ranges: `checkClipEdit` (shared/dto/clip.ts:437-478) snaps to word edges, rejects an end past the footage length plus slack, enforces 3 s to 90 s, and refuses overlaps; the picker's ranges come from sentence numbers and are clamped by `resolveClipPicks`; `planClipCut` re-checks finite, non-negative, positive length. The 10 minute SIGKILL timer in `runFfmpeg` and the 90 s clip length bound the clip render's time and output size.
- Cleanup: the clip scratch directory is removed in `finally` (clip-cut.ts:253-255); the extracted mp3 is removed on success and on every error path (openai.ts:194-205, 167-169); the R2 download copy is removed in `finally` (upload-transcribe.ts:128-130); a replaced or dismissed clip's file and poster are deleted.
- Client scoping on clip routes: GET needs `uploads.read`, all writes need `clips.manage`; detail routes filter by `clientId` when it is passed (optional, same agency-wide model as uploads); a clip is only ever loaded through its own upload row.
- Transcription provider: the key is only sent as the `Authorization` header (openai.ts:136); error strings include the service's first 200 chars of body and the fetch error message, never the key or the upload's URL; the audio goes to the configured `TRANSCRIPTION_API_URL` only; the answer is parsed with zod and times are clamped to non-negative integers. Caveat: `TRANSCRIPTION_API_URL` is validated as `HttpUrl` (config.ts:331), which probably accepts plain `http://`, sending the key and client audio unencrypted if an operator sets it so; the fetch relies on undici's default 5 minute header and body timeouts.

## Area 4: link previews and other outbound calls

No findings.

### Checked and sound (area 4)

- oEmbed (services/oembed.ts): the request host is a constant per provider (`OEMBED_HOSTS`) inside a template string; the typed link only ever enters as the `url` query parameter through `searchParams.set`, so `&`, `#`, newlines and unicode are encoded and cannot add parameters or change the host or path. `redirect: "error"`, `AbortSignal.timeout(4000)` (also covers the body), 64 KB cap by declared length and by streamed bytes, `html` dropped, no credential sent.
- Provider detection (`brainstormProviderOf`, shared/dto/brainstorm.ts:60-76) matches the host with `^https?://([a-z0-9.-]+)(?::\d{1,5})?(?=[/?#]|$)`, which refuses userinfo (`@`), backslashes and odd characters, and then requires the host to equal a listed base or end in `.<base>`; `youtube.com.evil.com`, `evilyoutube.com` and `youtube.com@evil.com` all return null. The Facebook endpoint choice (video or post) only selects between two fixed paths on the same fixed host. The thumbnail must be an https URL and is hotlinked in the card; it comes from the provider's answer, not from the typed link.
- Other outbound or process use found by grep in Phase 2 code: `lib/safe-fetch.ts` (the only call whose destination a person types; area 1); `upload-transcribe.ts:116` (the app's own public storage URL, streamed to disk); `transcription/openai.ts:134` (configured URL); `ffmpeg` spawns in `video/ffmpeg.ts`, `video/clip-cut.ts`, `transcription/audio.ts` (area 3); `video/scratch-server.ts` (HTTP server on 127.0.0.1, ephemeral port, Remotion only). Older provider calls (Meta, TikTok, Higgsfield, OAuth) use configured base URLs.
- Not Phase 2 but noticed: `packages/providers/src/video/sources.ts:45` fetches `clip.url` (a provider-returned output URL) with a 60 s timeout, no size cap and `arrayBuffer()` into memory, and `orchestrator/renders.ts:259-262` downloads provider output URLs the same way; neither goes through the guarded fetcher. The destination is chosen by the visual provider, not by a team member, so I rate it a hardening note.

## Not covered

- Nothing was executed: no server, tests or ffmpeg, so the ffmpeg HLS behaviour, the srvx URL handling and the real tus request flow are traced from source (srvx 0.11.22, @tus/server 2.4.5, @tus/file-store 2.1.1) rather than observed.
- The web app's Content-Security-Policy and how it treats third-party `<img>` sources (affects the logo and thumbnail hotlink notes).
- Redis/BullMQ queue settings (lock duration, concurrency, whether jobs run in the API process or a separate worker), which decide how bad the tokenizer stall and the missing audio timeout are.
- `resolveClipPicks`, the `json()` helper used for the fenced profile block, `GET /uploads` list scoping beyond the optional `clientId`, rbac role tables (only that no per-client grants exist), and the R2 bucket's own response headers (nosniff, Content-Disposition) in production.
- The rest of Phase 2 (publishing, reports, share links) except where named above.
