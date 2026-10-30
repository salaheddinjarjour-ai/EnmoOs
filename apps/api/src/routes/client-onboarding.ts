import {
  AcceptOnboardingRequest,
  AnswerOnboardingRequest,
  IdParams,
  OnboardingListResponse,
  OnboardingProposalDto,
  OnboardingProposalParams,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import {
  acceptOnboarding,
  answerOnboarding,
  dismissOnboarding,
  listOnboarding,
  requestOnboarding,
} from "../services/onboarding";
import type { RouteModule } from "../types";
import { actorOf } from "./clients";

/*
 * Client onboarding (roadmap item 2): what the Manager proposed for a client's profile from its
 * website and files, and what a person does with it.
 *   GET  /clients/:id/onboarding                        clients.read         the latest proposals
 *   POST /clients/:id/onboarding                        clientProfile.write  reads the material (again) (202)
 *   POST /clients/:id/onboarding/:proposalId/answers    clientProfile.write  answers fill the fields
 *   POST /clients/:id/onboarding/:proposalId/accept     clientProfile.write  applies what the person chose
 *   POST /clients/:id/onboarding/:proposalId/dismiss    clientProfile.write  sets a proposal aside
 */
export const clientOnboardingRoutes: RouteModule = (app) => {
  const { prisma } = app.deps;

  app.get(
    "/clients/:id/onboarding",
    {
      onRequest: requireCap("clients.read"),
      schema: { params: IdParams, response: { 200: OnboardingListResponse } },
    },
    async (request) => ({ items: await listOnboarding(prisma, request.params.id) }),
  );

  app.post(
    "/clients/:id/onboarding",
    {
      onRequest: requireCap("clientProfile.write"),
      schema: { params: IdParams, response: { 202: OnboardingProposalDto } },
    },
    async (request, reply) => {
      const proposal = await requestOnboarding(app.deps, request.params.id, actorOf(request));
      return reply.status(202).send(proposal);
    },
  );

  app.post(
    "/clients/:id/onboarding/:proposalId/answers",
    {
      onRequest: requireCap("clientProfile.write"),
      schema: {
        params: OnboardingProposalParams,
        body: AnswerOnboardingRequest,
        response: { 200: OnboardingProposalDto },
      },
    },
    (request) =>
      answerOnboarding(app.deps, request.params.id, request.params.proposalId, request.body),
  );

  app.post(
    "/clients/:id/onboarding/:proposalId/accept",
    {
      onRequest: requireCap("clientProfile.write"),
      schema: {
        params: OnboardingProposalParams,
        body: AcceptOnboardingRequest,
        response: { 200: OnboardingProposalDto },
      },
    },
    (request) =>
      acceptOnboarding(
        app.deps,
        request.params.id,
        request.params.proposalId,
        request.body,
        actorOf(request),
      ),
  );

  app.post(
    "/clients/:id/onboarding/:proposalId/dismiss",
    {
      onRequest: requireCap("clientProfile.write"),
      schema: { params: OnboardingProposalParams, response: { 200: OnboardingProposalDto } },
    },
    (request) => dismissOnboarding(app.deps, request.params.id, request.params.proposalId),
  );
};
