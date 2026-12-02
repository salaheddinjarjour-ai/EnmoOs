"use client";

import { t } from "@/i18n";
import type { AgentName, TeamSkillDto } from "@enmo/shared";
import { AGENT_LABEL } from "@/i18n/shared";
import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { AGENT_MONOGRAM } from "@/components/agent/AgentAvatar";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { Select } from "@/components/ui/Select";
import { useClients } from "@/hooks/useClients";
import { useTeamActivity } from "@/hooks/useTeamActivity";
import { useCurrentClientId } from "@/lib/current-client";
import { usePhone } from "@/lib/use-compact";
import { AgentPanel } from "./AgentPanel";
import {
  activeEdges,
  layoutEdges,
  layoutNodes,
  MAP_HEIGHT,
  MAP_WIDTH,
  NODE_RADIUS,
  PHONE_MAP_WIDTH,
  nodeStates,
  replayFrames,
  statusLine,
  tasksOf,
  type NodeState,
  type ReplayFrame,
} from "./map-model";

/*
 * The live agent map (roadmap item 5). Agents are nodes on a ring, the chain clockwise from the
 * Manager; edges are the handoffs the pipeline definition and the orchestrator make (shared
 * team-map.ts), never a drawing. A node pulses while one of its tasks runs; an edge flows while the
 * task it carried has just become ready. The activity is read every second and a half while the
 * map is on screen (useTeamActivity). Clicking a node opens its live tasks and expertise beside the
 * map; the filter narrows the map to one client or campaign; Replay walks through the last brief's
 * run. Motion is CSS only, and prefers-reduced-motion stops every animation (globals.css and the
 * rules below), leaving the colours to say what is happening.
 */

const STATE_LABEL: Readonly<Record<NodeState, string>> = {
  idle: t("idle##agent"),
  queued: t("queued##agent"),
  running: t("working##agent"),
  done: t("just finished"),
  stuck: t("needs a person"),
};

/** The map's own styles: the pulse and the flow, both off under prefers-reduced-motion. */
const MAP_CSS = `
.map-edge { stroke: var(--color-line-strong); stroke-width: 1.5; fill: none; }
.map-edge-faint { stroke-dasharray: 3 7; }
.map-edge-active { stroke: var(--color-enmo); stroke-width: 2.5; stroke-dasharray: 10 8; animation: map-flow 0.9s linear infinite; }
.map-halo { fill: none; stroke: var(--color-enmo); stroke-width: 2; opacity: 0; transform-box: fill-box; transform-origin: center; }
.map-node-running .map-halo { animation: map-pulse 2.4s var(--ease-enmo) infinite; }
.map-node-circle { fill: var(--color-raised); stroke: var(--color-line-strong); stroke-width: 1.5; transition: fill 300ms var(--ease-enmo), stroke 300ms var(--ease-enmo); }
.map-node-running .map-node-circle { fill: var(--color-enmo-soft); stroke: var(--color-enmo); }
.map-node-queued .map-node-circle { stroke: var(--color-steel); stroke-dasharray: 3 3; }
.map-node-done .map-node-circle { stroke: var(--color-enmo); }
.map-node-stuck .map-node-circle { fill: rgb(248 113 113 / 0.12); stroke: rgb(248 113 113 / 0.8); }
.map-node-selected .map-node-circle { stroke-width: 3; }
.map-node { cursor: pointer; outline: none; }
.map-node:focus-visible .map-node-circle { stroke: var(--color-enmo); stroke-width: 3; }
@keyframes map-flow { to { stroke-dashoffset: -36; } }
@keyframes map-pulse { 0% { transform: scale(1); opacity: 0.7; } 70% { transform: scale(1.5); opacity: 0; } 100% { transform: scale(1.5); opacity: 0; } }
@media (prefers-reduced-motion: reduce) {
  .map-edge-active, .map-node-running .map-halo { animation: none; }
  .map-node-running .map-halo { opacity: 0.5; }
}
`;

interface Replay {
  frames: ReplayFrame[];
  frameMs: number;
  index: number;
}

export function AgentMap({
  skills,
  onOpenAgent,
}: {
  skills: readonly TeamSkillDto[];
  onOpenAgent: (agent: AgentName) => void;
}) {
  const current = useCurrentClientId();
  const [clientId, setClientId] = useState<string | null>(current);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [selected, setSelected] = useState<AgentName | null>(null);
  const [replay, setReplay] = useState<Replay | null>(null);
  const clients = useClients();
  const query = useMemo(
    () => ({ ...(clientId ? { clientId } : {}), ...(campaignId ? { campaignId } : {}) }),
    [clientId, campaignId],
  );
  const activity = useTeamActivity(query);
  const live = activity.data;

  // The replay steps on its own clock; the frame after the last stays a moment, then it ends.
  useEffect(() => {
    if (!replay) return;
    const last = replay.index >= replay.frames.length - 1;
    const timer = setTimeout(
      () =>
        setReplay((current) =>
          !current || last ? null : { ...current, index: current.index + 1 },
        ),
      last ? 2_500 : replay.frameMs,
    );
    return () => clearTimeout(timer);
  }, [replay]);

  // Scaled to a phone, the wide drawing's names are 4px tall: there it is drawn upright instead.
  const phone = usePhone();
  const width = phone ? PHONE_MAP_WIDTH : MAP_WIDTH;
  const nodes = useMemo(() => layoutNodes(undefined, width), [width]);
  const edges = useMemo(() => layoutEdges(nodes), [nodes]);
  const frame = replay ? replay.frames[replay.index] : null;
  const at = live?.at ?? new Date().toISOString();
  const states = useMemo(() => {
    if (frame) {
      const fromFrame = Object.fromEntries(
        Object.keys(AGENT_LABEL).map((agent) => [agent, "idle"]),
      ) as Record<AgentName, NodeState>;
      for (const agent of frame.done) fromFrame[agent] = "done";
      if (frame.agent) fromFrame[frame.agent] = "running";
      return fromFrame;
    }
    return nodeStates(live?.tasks ?? [], at);
  }, [frame, live, at]);
  const active = useMemo(
    () => (frame ? new Set(frame.edges) : activeEdges(live?.handoffs ?? [], at)),
    [frame, live, at],
  );

  const campaigns = (live?.campaigns ?? []).filter(
    (campaign) => !clientId || campaign.clientId === clientId,
  );

  function toggle(agent: AgentName) {
    setSelected((current) => (current === agent ? null : agent));
  }

  function onNodeKey(event: KeyboardEvent<SVGGElement>, agent: AgentName) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggle(agent);
    }
  }

  function startReplay() {
    if (!live?.lastRun) return;
    const { frames, frameMs } = replayFrames(live.lastRun);
    if (frames.length === 0) return;
    setReplay({ frames, frameMs, index: 0 });
  }

  return (
    <section aria-labelledby="map-heading" className="flex flex-col gap-4">
      <h2 id="map-heading" className="sr-only">
        {t("Agent connection map")}
      </h2>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p
          data-testid="team-map-status"
          aria-live="polite"
          className="min-w-0 flex-1 truncate text-sm text-paper"
        >
          {frame ? frame.caption : statusLine(live)}
        </p>
        <div className="flex flex-wrap items-end gap-2 max-sm:grid max-sm:w-full max-sm:grid-cols-2 max-sm:[&>button]:col-span-2">
          <Select
            label={t("Client")}
            labelHidden
            value={clientId ?? ""}
            onChange={(event) => {
              setClientId(event.target.value || null);
              setCampaignId(null);
            }}
            options={[
              { value: "", label: t("All clients") },
              ...(clients.data ?? [])
                .filter((client) => client.archivedAt === null)
                .map((client) => ({ value: client.id, label: client.name })),
            ]}
            selectClassName="h-9 text-xs sm:min-w-40"
          />
          <Select
            label={t("Campaign")}
            labelHidden
            value={campaignId ?? ""}
            onChange={(event) => setCampaignId(event.target.value || null)}
            options={[
              { value: "", label: t("All briefs") },
              ...campaigns.map((campaign) => ({ value: campaign.id, label: campaign.name })),
            ]}
            selectClassName="h-9 text-xs sm:min-w-40"
          />
          {replay ? (
            <Button size="sm" onClick={() => setReplay(null)}>
              {t("Stop replay")}
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={startReplay}
              disabled={!live?.lastRun}
              title={
                live?.lastRun
                  ? t("Replay {campaignName}", { campaignName: live.lastRun.campaignName })
                  : t("No brief has run for this filter yet")
              }
            >
              {t("Replay last brief")}
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="rounded-2xl border border-line bg-panel p-2">
          <svg
            direction="ltr"
            viewBox={`0 0 ${width} ${MAP_HEIGHT}`}
            role="group"
            aria-label={t("Agents and the handoffs between them")}
            className="h-auto w-full select-none"
          >
            <style>{MAP_CSS}</style>
            <defs>
              <marker
                id="map-arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 1 1 L 8 5 L 1 9" fill="none" stroke="context-stroke" strokeWidth="1.5" />
              </marker>
            </defs>
            {edges.map((edge) => {
              const on = active.has(edge.key);
              return (
                <line
                  key={edge.key}
                  x1={edge.x1}
                  y1={edge.y1}
                  x2={edge.x2}
                  y2={edge.y2}
                  markerEnd="url(#map-arrow)"
                  data-agent-edge={edge.key}
                  data-active={on ? "true" : "false"}
                  className={cx(
                    "map-edge",
                    edge.kind !== "pipeline" && !on && "map-edge-faint",
                    on && "map-edge-active",
                  )}
                >
                  <title>
                    {t("{from} → {to}: {handoff}", {
                      from: AGENT_LABEL[edge.from],
                      to: AGENT_LABEL[edge.to],
                      handoff: edge.label,
                    })}
                  </title>
                </line>
              );
            })}
            {nodes.map((node) => {
              const state = states[node.agent];
              const on = selected === node.agent;
              return (
                <g
                  key={node.agent}
                  role="button"
                  tabIndex={0}
                  aria-pressed={on}
                  aria-label={t("{agent}, {state}", {
                    agent: node.label,
                    state: STATE_LABEL[state],
                  })}
                  data-agent-node={node.agent}
                  data-state={state}
                  transform={`translate(${node.x} ${node.y})`}
                  onClick={() => toggle(node.agent)}
                  onKeyDown={(event) => onNodeKey(event, node.agent)}
                  className={cx("map-node", `map-node-${state}`, on && "map-node-selected")}
                >
                  <circle r={NODE_RADIUS} className="map-halo" />
                  <circle r={NODE_RADIUS} className="map-node-circle" />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="fill-paper font-sans text-[13px] font-medium tabular-nums"
                  >
                    {AGENT_MONOGRAM[node.agent]}
                  </text>
                  <text
                    y={NODE_RADIUS + 18}
                    textAnchor="middle"
                    className="fill-steel font-sans text-[12px]"
                  >
                    {node.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
        <AgentPanel
          agent={selected}
          state={selected ? states[selected] : "idle"}
          tasks={selected && live ? tasksOf(live.tasks, selected) : []}
          skills={selected ? skills.filter((skill) => skill.agents.includes(selected)) : []}
          onOpenAgent={onOpenAgent}
          onClose={() => setSelected(null)}
        />
      </div>
    </section>
  );
}
