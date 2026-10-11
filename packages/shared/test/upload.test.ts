import { describe, expect, it } from "vitest";
import {
  TranscribeUploadBody,
  TranscriptSegment,
  UPLOAD_LIMITS,
  UploadFileQuery,
  UploadListQuery,
  UploadTusMetadata,
  refuseUpload,
  uploadFilePath,
  uploadMimeEssence,
} from "../src";

const MB = 1024 * 1024;

describe("refuseUpload", () => {
  it("accepts footage in a video type up to the cap", () => {
    expect(refuseUpload("FOOTAGE", "video/mp4", 200 * MB)).toBeNull();
    expect(refuseUpload("FOOTAGE", "video/quicktime", 1)).toBeNull();
  });

  it("refuses a type the kind does not allow, whatever the file name says", () => {
    expect(refuseUpload("FOOTAGE", "audio/mpeg", MB)?.code).toBe("TYPE");
    expect(refuseUpload("FOOTAGE", "application/x-msdownload", MB)?.code).toBe("TYPE");
    expect(refuseUpload("VOICE_NOTE", "video/mp4", MB)?.code).toBe("TYPE");
    expect(refuseUpload("BRAND_FILE", "image/svg+xml", MB)?.code).toBe("TYPE");
    expect(refuseUpload("FOOTAGE", "", MB)?.code).toBe("TYPE");
  });

  it("ignores the codec a browser recorder adds", () => {
    expect(uploadMimeEssence("Audio/WebM; codecs=opus")).toBe("audio/webm");
    expect(refuseUpload("VOICE_NOTE", "audio/webm;codecs=opus", MB)).toBeNull();
  });

  it("refuses an empty or too large file, with the kind's own cap", () => {
    expect(refuseUpload("VOICE_NOTE", "audio/mpeg", 0)?.code).toBe("EMPTY");
    expect(
      refuseUpload("VOICE_NOTE", "audio/mpeg", UPLOAD_LIMITS.VOICE_NOTE.maxBytes + 1)?.code,
    ).toBe("TOO_LARGE");
    expect(refuseUpload("FOOTAGE", "video/mp4", 11 * MB, 10 * MB)).toMatchObject({
      code: "TOO_LARGE",
      message: expect.stringContaining("10 MB") as string,
    });
  });
});

describe("upload DTOs", () => {
  it("reads the tus metadata and refuses a missing client or an unknown kind", () => {
    const ok = {
      clientId: "c1",
      kind: "VOICE_NOTE",
      filename: "note.webm",
      filetype: "audio/webm",
    };
    expect(UploadTusMetadata.parse(ok)).toMatchObject({ clientId: "c1" });
    expect(UploadTusMetadata.safeParse({ ...ok, clientId: undefined }).success).toBe(false);
    expect(UploadTusMetadata.safeParse({ ...ok, kind: "OTHER" }).success).toBe(false);
  });

  it("defaults a segment's words and a list's flags", () => {
    expect(TranscriptSegment.parse({ startMs: 0, endMs: 900, text: "مرحبا" }).words).toEqual([]);
    expect(UploadListQuery.parse({})).toMatchObject({ includeArchived: false, limit: 50 });
    expect(UploadListQuery.safeParse({ limit: "0" }).success).toBe(false);
  });

  it("takes an optional language code for a new transcription", () => {
    expect(TranscribeUploadBody.parse({}).language).toBeNull();
    expect(TranscribeUploadBody.parse({ language: "ar" }).language).toBe("ar");
    expect(TranscribeUploadBody.safeParse({ language: "Arabic" }).success).toBe(false);
  });
});

describe("an upload's file", () => {
  it("is addressed by an API path, never a storage link", () => {
    expect(uploadFilePath("cmupload0000000000000000a")).toBe(
      "/v1/uploads/cmupload0000000000000000a/file",
    );
    // An id is one path segment, whatever it contains.
    expect(uploadFilePath("a/b?c")).toBe("/v1/uploads/a%2Fb%3Fc/file");
  });

  it("takes the screen's client and ?download=1", () => {
    expect(UploadFileQuery.parse({})).toEqual({ download: false });
    expect(UploadFileQuery.parse({ download: "1", clientId: "c1" })).toEqual({
      download: true,
      clientId: "c1",
    });
    expect(UploadFileQuery.parse({ download: "true" }).download).toBe(true);
    expect(UploadFileQuery.parse({ download: "0" }).download).toBe(false);
    expect(UploadFileQuery.safeParse({ download: "maybe" }).success).toBe(false);
  });
});
