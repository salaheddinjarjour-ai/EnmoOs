import type { Deps } from "../deps";

/*
 * What the image provider is holding right now: every render it accepted and hasn't settled, for
 * any client. Takes, logo ideas and conversation pictures share the provider's one limit
 * (VisualProvider.maxInFlight), so all three count each other.
 */
export async function providerInFlight(deps: Pick<Deps, "prisma" | "visual">): Promise<number> {
  const [takes, logos, pictures] = await Promise.all([
    deps.prisma.asset.count({
      where: { status: "RENDERING", provider: deps.visual.name, providerJobId: { not: null } },
    }),
    deps.prisma.logoIdea.count({
      where: { status: { in: ["SUBMITTING", "RENDERING"] }, provider: deps.visual.name },
    }),
    deps.prisma.imageRequest.count({
      where: { status: { in: ["SUBMITTING", "RENDERING"] }, provider: deps.visual.name },
    }),
  ]);
  return takes + logos + pictures;
}
