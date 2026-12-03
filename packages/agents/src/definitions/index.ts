import type {
  AdapterInput,
  AdapterOutput,
  AnalystInput,
  AnalystOutput,
  ClipsPickInput,
  ClipsPickOutput,
  CopywriterInput,
  CopywriterOutput,
  DesignInput,
  DesignOutput,
  DesignReviewInput,
  DesignReviewOutput,
  ManagerIntakeInput,
  ManagerIntakeOutput,
  ManagerOnboardInput,
  ManagerOnboardOutput,
  ManagerPlanInput,
  ManagerPlanOutput,
  ManagerProfileInput,
  ManagerProfileOutput,
  ManagerQaInput,
  ManagerQaOutput,
  MediaPlanInput,
  MediaPlanOutput,
  PublisherInput,
  PublisherOutput,
  ReportInput,
  ReportOutput,
  StrategistInput,
  StrategistOutput,
  LogoInput,
  LogoOutput,
  SteerInput,
  SteerOutput,
  AnswerInput,
  AnswerOutput,
  ImproveInput,
  ImproveOutput,
  ReadInput,
  ReadOutput,
  TeachInput,
  TeachOutput,
  VisualDirectInput,
  VisualDirectOutput,
  VisualReviewInput,
  VisualReviewOutput,
} from "@enmo/shared";
import type { AgentDefinition } from "../definition";
import { adapterAdapt } from "./adapter";
import { analystWeekly } from "./analyst";
import { visualDirectorClips } from "./clips";
import { analystReport } from "./analyst-report";
import { copywriterWrite } from "./copywriter";
import { visualDirectorDesign, visualDirectorDesignReview } from "./designer";
import { mediaBuyerPlan } from "./media-buyer";
import { managerIntake, managerPlan, managerProfile, managerQa } from "./manager";
import { managerOnboard } from "./onboarding";
import { publisherSchedule } from "./publisher";
import { strategistPlan } from "./strategist";
import { managerTeach } from "./teach";
import { managerSteer } from "./steer";
import { managerAnswer } from "./answer";
import { managerImprove, managerRead } from "./read";
import { managerLogo } from "./logo";
import { visualDirectorDirect, visualDirectorReview } from "./visual-director";

export { adapterAdapt } from "./adapter";
export { analystWeekly } from "./analyst";
export { visualDirectorClips } from "./clips";
export { analystReport } from "./analyst-report";
export { copywriterWrite } from "./copywriter";
export { visualDirectorDesign, visualDirectorDesignReview } from "./designer";
export {
  DEFAULT_MAX_TOKENS,
  PLAN_MAX_TOKENS,
  managerIntake,
  managerPlan,
  managerProfile,
  managerQa,
} from "./manager";
export { mediaBuyerPlan } from "./media-buyer";
export { managerOnboard } from "./onboarding";
export { publisherSchedule } from "./publisher";
export { strategistPlan } from "./strategist";
export { managerTeach } from "./teach";
export { managerSteer } from "./steer";
export { managerAnswer } from "./answer";
export { managerImprove, managerRead } from "./read";
export { managerLogo } from "./logo";
export { visualDirectorDirect, visualDirectorReview } from "./visual-director";

/** Every agent action the orchestrator runs, by `${agent}.${action}`. Later phases add theirs. */
export interface AgentDefinitions {
  "MANAGER.intake": AgentDefinition<ManagerIntakeInput, ManagerIntakeOutput>;
  "MANAGER.plan": AgentDefinition<ManagerPlanInput, ManagerPlanOutput>;
  "MANAGER.qa": AgentDefinition<ManagerQaInput, ManagerQaOutput>;
  "MANAGER.profile": AgentDefinition<ManagerProfileInput, ManagerProfileOutput>;
  "COPYWRITER.write": AgentDefinition<CopywriterInput, CopywriterOutput>;
  "VISUAL_DIRECTOR.direct": AgentDefinition<VisualDirectInput, VisualDirectOutput>;
  "VISUAL_DIRECTOR.review": AgentDefinition<VisualReviewInput, VisualReviewOutput>;
  "ADAPTER.adapt": AgentDefinition<AdapterInput, AdapterOutput>;
  "PUBLISHER.schedule": AgentDefinition<PublisherInput, PublisherOutput>;
  "STRATEGIST.plan": AgentDefinition<StrategistInput, StrategistOutput>;
  "ANALYST.weekly": AgentDefinition<AnalystInput, AnalystOutput>;
  "VISUAL_DIRECTOR.clips": AgentDefinition<ClipsPickInput, ClipsPickOutput>;
  "ANALYST.report": AgentDefinition<ReportInput, ReportOutput>;
  "MEDIA_BUYER.plan": AgentDefinition<MediaPlanInput, MediaPlanOutput>;
  // Layer 3 (ADR-0005): the Designer, two actions of the Visual Director.
  "VISUAL_DIRECTOR.design": AgentDefinition<DesignInput, DesignOutput>;
  "VISUAL_DIRECTOR.designReview": AgentDefinition<DesignReviewInput, DesignReviewOutput>;
  // Roadmap item 2: the client onboarding agent.
  "MANAGER.onboard": AgentDefinition<ManagerOnboardInput, ManagerOnboardOutput>;
  // Roadmap item 6: teach the team from an upload in the Team tab.
  "MANAGER.teach": AgentDefinition<TeachInput, TeachOutput>;
  // A message to the Manager while the campaign is in production.
  "MANAGER.steer": AgentDefinition<SteerInput, SteerOutput>;
  // A question about a client, asked outside any campaign.
  "MANAGER.answer": AgentDefinition<AnswerInput, AnswerOutput>;
  // What a message asks for, and a rough note made clear before it is sent.
  "MANAGER.read": AgentDefinition<ReadInput, ReadOutput>;
  "MANAGER.improve": AgentDefinition<ImproveInput, ImproveOutput>;
  // Logo ideas: three concept marks for a business that may not be a client yet.
  "MANAGER.logo": AgentDefinition<LogoInput, LogoOutput>;
}

export type AgentKey = keyof AgentDefinitions;

export type AgentRegistry = { readonly [K in AgentKey]?: AgentDefinitions[K] };

export const AGENT_DEFINITIONS: AgentRegistry = {
  "MANAGER.intake": managerIntake,
  "MANAGER.plan": managerPlan,
  "MANAGER.qa": managerQa,
  "MANAGER.profile": managerProfile,
  "COPYWRITER.write": copywriterWrite,
  "VISUAL_DIRECTOR.direct": visualDirectorDirect,
  "VISUAL_DIRECTOR.review": visualDirectorReview,
  "ADAPTER.adapt": adapterAdapt,
  "PUBLISHER.schedule": publisherSchedule,
  "STRATEGIST.plan": strategistPlan,
  "ANALYST.weekly": analystWeekly,
  "VISUAL_DIRECTOR.clips": visualDirectorClips,
  "ANALYST.report": analystReport,
  "MEDIA_BUYER.plan": mediaBuyerPlan,
  "VISUAL_DIRECTOR.design": visualDirectorDesign,
  "VISUAL_DIRECTOR.designReview": visualDirectorDesignReview,
  "MANAGER.onboard": managerOnboard,
  "MANAGER.teach": managerTeach,
  "MANAGER.steer": managerSteer,
  "MANAGER.answer": managerAnswer,
  "MANAGER.read": managerRead,
  "MANAGER.improve": managerImprove,
  "MANAGER.logo": managerLogo,
};

/** The definition for `key`; throws if it hasn't been registered. */
export function getAgentDefinition<K extends AgentKey>(key: K): AgentDefinitions[K] {
  const definition = AGENT_DEFINITIONS[key];
  if (!definition) throw new Error(`No agent definition registered for ${key}`);
  return definition;
}
