import { ensureMusicBedStored } from "@enmo/providers";
import { MusicBedId } from "@enmo/shared";
import { z } from "zod";
import { PUBLIC_ROUTE } from "./public-links";
import type { RouteModule } from "../types";

/*
 * ENMO's music beds (packages/motion/music, MUSIC_BEDS), for the Studio's preview of a bed the
 * person picks before saving the design:
 *   GET /music-beds/:bed   public   302 to the bed's copy in Storage (ensureMusicBedStored), the
 *                                   same URL a saved design carries as musicUrl
 * Public like the files it points at: the beds are ENMO's own, carry no client data, and the
 * browser's <audio> loads them without a session.
 */
const MusicBedParams = z.object({ bed: MusicBedId });

export const musicBedsRoutes: RouteModule = (app) => {
  const { deps } = app;
  app.get(
    "/music-beds/:bed",
    { config: PUBLIC_ROUTE, schema: { params: MusicBedParams } },
    async (request, reply) => {
      const { url } = await ensureMusicBedStored(deps.storage, request.params.bed);
      return reply.redirect(url, 302);
    },
  );
};
