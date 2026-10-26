import type { CalendarItemDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { agendaDays, upNext, type CalendarEntry } from "./calendar-model";

function job(id: string, date: string, scheduledFor: string): CalendarItemDto {
  return {
    kind: "job",
    id,
    date,
    scheduledFor,
    status: "SCHEDULED",
    clientId: "c1",
    clientName: "Qahwa Co",
    platform: "INSTAGRAM",
    timezone: "UTC",
    title: id,
  } as unknown as CalendarItemDto;
}

const entry = (item: CalendarItemDto): CalendarEntry => ({ item, date: item.date, moving: false });

describe("agendaDays", () => {
  it("lists the month's days that have items in date order and drops neighbouring months", () => {
    const byDay = new Map<string, CalendarEntry[]>([
      ["2026-10-12", [entry(job("b", "2026-10-12", "2026-10-12T10:00:00Z"))]],
      ["2026-09-30", [entry(job("x", "2026-09-30", "2026-09-30T10:00:00Z"))]],
      ["2026-10-03", [entry(job("a", "2026-10-03", "2026-10-03T10:00:00Z"))]],
      ["2026-10-20", []],
    ]);
    expect(agendaDays(byDay, "2026-10").map((day) => day.day)).toEqual([
      "2026-10-03",
      "2026-10-12",
    ]);
  });
});

describe("upNext", () => {
  it("keeps scheduled jobs from now on, soonest first, up to the limit", () => {
    const items = [
      job("late", "2026-10-20", "2026-10-20T10:00:00Z"),
      job("past", "2026-10-01", "2026-10-01T10:00:00Z"),
      job("soon", "2026-10-13", "2026-10-13T10:00:00Z"),
      job("mid", "2026-10-15", "2026-10-15T10:00:00Z"),
    ];
    const now = Date.parse("2026-10-12T00:00:00Z");
    expect(upNext(items, now, 5).map((item) => item.id)).toEqual(["soon", "mid", "late"]);
    expect(upNext(items, now, 2).map((item) => item.id)).toEqual(["soon", "mid"]);
  });
});
