import { adaptRenderProcessor } from "./processors/adapt-render";
import { analystClientProcessor } from "./processors/analyst-client";
import { logoMakeProcessor, logoRenderProcessor } from "./processors/logo";
import { imageRenderProcessor, managerAnswerProcessor } from "./processors/quick";
import { managerIntakeProcessor } from "./processors/manager-intake";
import { managerSteerApplyProcessor, managerSteerProcessor } from "./processors/manager-steer";
import { managerPlanProcessor } from "./processors/manager-plan";
import { metricsPullProcessor } from "./processors/metrics-pull";
import { publishPollProcessor } from "./processors/publish-poll";
import { publishRunProcessor } from "./processors/publish-run";
import { publisherScheduleProcessor } from "./processors/publisher-schedule";
import { renderPollProcessor } from "./processors/render-poll";
import { renderSubmitProcessor } from "./processors/render-submit";
import { taskRunProcessor } from "./processors/task-run";
import { tickAnalystProcessor } from "./processors/tick-analyst";
import { tickMetricsProcessor } from "./processors/tick-metrics";
import { tickPruneProcessor } from "./processors/tick-prune";
import { tickPublishProcessor } from "./processors/tick-publish";
import { tickSweeperProcessor } from "./processors/tick-sweeper";
import { tickTokensProcessor } from "./processors/tick-tokens";
import { variantReAdaptProcessor } from "./processors/variant-readapt";
import { videoAssembleProcessor } from "./processors/video-assemble";
import { visualRegenerateProcessor } from "./processors/visual-regenerate";
import { visualReviewProcessor } from "./processors/visual-review";
import { uploadTranscribeProcessor } from "./processors/upload-transcribe";
import { clipsPickProcessor } from "./processors/clips-pick";
import { clipRenderProcessor } from "./processors/clip-render";
import { brandKitExtractProcessor } from "./processors/brandkit-extract";
import { reportBuildProcessor } from "./processors/report-build";
import { mediaPlanDraftProcessor } from "./processors/mediaplan-draft";
import { tickReportsProcessor } from "./processors/tick-reports";
import { onboardingRunProcessor } from "./processors/onboarding-run";
import { JOB, QUEUE_NAMES, type QueueName } from "./queues";
import type { JobProcessor } from "./types";

export type { JobProcessor, QueuedJob } from "./types";

/*
 * Every queue processor, by queue and job name (DESIGN §D). A Step A file (DESIGN §I): B-units
 * never edit it; each phase's Step A registers the processors its units fill in, and runtime.ts
 * starts consumers for the queues that have any. queues.ts JOB_QUEUE says which queue each job
 * name belongs on (registry.test.ts keeps the two in step).
 */

export type ProcessorRegistry = {
  readonly [Queue in QueueName]: Readonly<Record<string, JobProcessor>>;
};

export const processors: ProcessorRegistry = {
  agents: {
    [JOB.managerIntake]: managerIntakeProcessor,
    [JOB.managerSteer]: managerSteerProcessor,
    [JOB.logoMake]: logoMakeProcessor,
    [JOB.managerAnswer]: managerAnswerProcessor,
    [JOB.managerSteerApply]: managerSteerApplyProcessor,
    [JOB.managerPlan]: managerPlanProcessor,
    [JOB.taskRun]: taskRunProcessor,
    [JOB.visualReview]: visualReviewProcessor,
    [JOB.visualRegenerate]: visualRegenerateProcessor,
    [JOB.variantReAdapt]: variantReAdaptProcessor,
    [JOB.publisherSchedule]: publisherScheduleProcessor,
    [JOB.analystClient]: analystClientProcessor,
    // Phase 2
    [JOB.clipsPick]: clipsPickProcessor,
    [JOB.brandKitExtract]: brandKitExtractProcessor,
    [JOB.reportBuild]: reportBuildProcessor,
    [JOB.mediaPlanDraft]: mediaPlanDraftProcessor,
    // Roadmap item 2
    [JOB.onboardingRun]: onboardingRunProcessor,
  },
  media: {
    [JOB.renderSubmit]: renderSubmitProcessor,
    [JOB.logoRender]: logoRenderProcessor,
    [JOB.imageRender]: imageRenderProcessor,
    [JOB.renderPoll]: renderPollProcessor,
    [JOB.adaptRender]: adaptRenderProcessor,
    [JOB.videoAssemble]: videoAssembleProcessor,
    // Phase 2
    [JOB.uploadTranscribe]: uploadTranscribeProcessor,
    [JOB.clipRender]: clipRenderProcessor,
  },
  ops: {
    [JOB.publishRun]: publishRunProcessor,
    [JOB.publishPoll]: publishPollProcessor,
    [JOB.metricsPull]: metricsPullProcessor,
    [JOB.tickSweeper]: tickSweeperProcessor,
    [JOB.tickPrune]: tickPruneProcessor,
    [JOB.tickPublish]: tickPublishProcessor,
    [JOB.tickTokens]: tickTokensProcessor,
    [JOB.tickMetrics]: tickMetricsProcessor,
    [JOB.tickAnalyst]: tickAnalystProcessor,
    // Phase 2
    [JOB.tickReports]: tickReportsProcessor,
  },
};

/** Queues with at least one registered processor. */
export function activeQueues(registry: ProcessorRegistry = processors): QueueName[] {
  return QUEUE_NAMES.filter((queue) => Object.keys(registry[queue]).length > 0);
}

/** The processor for `name` on `queue`, or undefined when none is registered there. */
export function processorFor(
  registry: ProcessorRegistry,
  queue: QueueName,
  name: string,
): JobProcessor | undefined {
  return Object.hasOwn(registry[queue], name) ? registry[queue][name] : undefined;
}
