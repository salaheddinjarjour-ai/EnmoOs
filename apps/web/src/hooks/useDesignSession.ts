import { DesignSessionResponse } from "@enmo/shared";
import { useMutation } from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";

/*
 * A way into a client's design workspace (POST /v1/clients/:id/design/session): the API makes the
 * client's project on first use and writes its brand in, then answers with `enterUrl`, a link the
 * frame opens once, within a minute. A mutation, never a cached query, so each opening asks for a
 * fresh link; and with gcTime 0 nothing keeps the answer once the view that asked is gone.
 */
export function useDesignSession() {
  return useMutation({
    mutationFn: (clientId: string) =>
      api(apiPath("clients", clientId, "design", "session"), {
        method: "POST",
        schema: DesignSessionResponse,
      }),
    gcTime: 0,
  });
}
