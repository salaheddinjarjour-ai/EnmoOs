import * as shared from "@enmo/shared";
import { t, tEach, tMessage } from "./index";

/*
 * The shared package's words, in the app's language. The server uses the same constants, so they
 * stay English there; the web imports them from here instead of from @enmo/shared (eslint says so).
 */

export const AGENT_LABEL = tEach(shared.AGENT_LABEL);
export const AGENT_PROFILES = tEach(shared.AGENT_PROFILES);
export const AGENT_PROGRESS_VERB = tEach(shared.AGENT_PROGRESS_VERB);
export const AGENT_SKILLS = tEach(shared.AGENT_SKILLS);
export const ANSWER_BASIS_LABEL = tEach(shared.ANSWER_BASIS_LABEL);
export const BRAINSTORM_PROVIDER_LABEL = tEach(shared.BRAINSTORM_PROVIDER_LABEL);
export const CLIP_POST_CHANGES_NOTE = tEach(shared.CLIP_POST_CHANGES_NOTE);
export const FRAME_TEMPLATES = tEach(shared.FRAME_TEMPLATES);
export const INTEGRATIONS = tEach(shared.INTEGRATIONS);
export const INTEGRATION_GROUPS = tEach(shared.INTEGRATION_GROUPS);
export const INTENT_LABEL = tEach(shared.INTENT_LABEL);
export const KANBAN_COLUMN_LABEL = tEach(shared.KANBAN_COLUMN_LABEL);
export const LEARNING_METRIC_LABEL = tEach(shared.LEARNING_METRIC_LABEL);
export const MEDIA_AUDIENCE_LABEL = tEach(shared.MEDIA_AUDIENCE_LABEL);
export const MEDIA_GOAL_LABEL = tEach(shared.MEDIA_GOAL_LABEL);
export const MEDIA_KPI = tEach(shared.MEDIA_KPI);
export const MUSIC_BEDS = tEach(shared.MUSIC_BEDS);
export const ONBOARDING_FIELD_LABEL = tEach(shared.ONBOARDING_FIELD_LABEL);
export const PLATFORM_LABEL = tEach(shared.PLATFORM_LABEL);
export const PROJECT_HEALTH_LABEL = tEach(shared.PROJECT_HEALTH_LABEL);
export const PROJECT_STAGES = tEach(shared.PROJECT_STAGES);
export const PROJECT_STATUS_LABEL = tEach(shared.PROJECT_STATUS_LABEL);
export const PROJECT_TRACK_LABEL = tEach(shared.PROJECT_TRACK_LABEL);
export const PROVIDER_AREA_LABEL = tEach(shared.PROVIDER_AREA_LABEL);
/** Roles, apart from the Admin page and the Manager agent, which share their English words. */
export const ROLE_LABEL: typeof shared.ROLE_LABEL = {
  ADMIN: t("Admin##role"),
  MANAGER: t("Manager##role"),
  EDITOR: t("Editor##role"),
};
export const TEAM_TASK_PRIORITY_LABEL = tEach(shared.TEAM_TASK_PRIORITY_LABEL);
export const TEAM_TASK_STATUS_HINT = tEach(shared.TEAM_TASK_STATUS_HINT);
export const TEAM_TASK_STATUS_LABEL = tEach(shared.TEAM_TASK_STATUS_LABEL);
export const TYPED_NAME_NOTICE = tEach(shared.TYPED_NAME_NOTICE);

export const agentHandoffs: typeof shared.agentHandoffs = (...args) =>
  tEach(shared.agentHandoffs(...args));
export const clipLengthProblem: typeof shared.clipLengthProblem = (...args) =>
  tEach(shared.clipLengthProblem(...args));
export const describeShortfall: typeof shared.describeShortfall = (...args) =>
  tMessage(shared.describeShortfall(...args));
export const mediaPlanApprovalBlock: typeof shared.mediaPlanApprovalBlock = (...args) =>
  tEach(shared.mediaPlanApprovalBlock(...args));
export const nextProjectStage: typeof shared.nextProjectStage = (...args) =>
  tEach(shared.nextProjectStage(...args));
export const projectStageStatus: typeof shared.projectStageStatus = (...args) =>
  tEach(shared.projectStageStatus(...args));
export const projectStageStatuses: typeof shared.projectStageStatuses = (...args) =>
  tEach(shared.projectStageStatuses(...args));
export const findProjectStageStatus: typeof shared.findProjectStageStatus = (...args) =>
  tEach(shared.findProjectStageStatus(...args));
export const refuseUpload: typeof shared.refuseUpload = (...args) =>
  tEach(shared.refuseUpload(...args));
export const uploadKindLabel: typeof shared.uploadKindLabel = (...args) =>
  tMessage(shared.uploadKindLabel(...args));
export const validateCompositionSpec: typeof shared.validateCompositionSpec = (...args) =>
  tEach(shared.validateCompositionSpec(...args));
