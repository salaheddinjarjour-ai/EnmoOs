import {
  AcceptOnboardingRequest,
  AnswerOnboardingRequest,
  IdParams,
  OnboardingListResponse,
  OnboardingProposalDto,
  OnboardingProposalParams,
} from "@enmo/shared";
import { currentUser } from "../plugins/auth";
import { requireCap } from "../plugins/rbac";
import { assertMayShapeProfile } from "../services/client-setup";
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
 *   POST /clients/:id/onboarding                        clientProfile.setup  reads the material (again) (202)
 *   POST /clients/:id/onboarding/:proposalId/answers    clientProfile.setup  answers fill the fields
 *   POST /clients/:id/onboarding/:proposalId/accept     clientProfile.setup  applies what the person chose
 *   POST /clients/:id/onboarding/:proposalId/dismiss    clientProfile.setup  sets a proposal aside
 * Everyone holds clientProfile.setup; the writes are for clientProfile.write holders and for the
 * person who created the client while its setup is open (services/client-setup.ts). Each handler
 * checks that first (before any file is copied), and the service checks it again inside the
 * transaction that writes, with the client's row locked.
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
      onRequest: requireCap("clientProfile.setup"),
      schema: { params: IdParams, response: { 202: OnboardingProposalDto } },
    },
    async (request, reply) => {
      await assertMayShapeProfile(prisma, currentUser(request), request.params.id);
      const proposal = await requestOnboarding(app.deps, request.params.id, actorOf(request));
      return reply.status(202).send(proposal);
    },
  );

  app.post(
    "/clients/:id/onboarding/:proposalId/answers",
    {
      onRequest: requireCap("clientProfile.setup"),
      schema: {
        params: OnboardingProposalParams,
        body: AnswerOnboardingRequest,
        response: { 200: OnboardingProposalDto },
      },
    },
    async (request) => {
      await assertMayShapeProfile(prisma, currentUser(request), request.params.id);
      return answerOnboarding(
        app.deps,
        request.params.id,
        request.params.proposalId,
        request.body,
        currentUser(request),
      );
    },
  );

  app.post(
    "/clients/:id/onboarding/:proposalId/accept",
    {
      onRequest: requireCap("clientProfile.setup"),
      schema: {
        params: OnboardingProposalParams,
        body: AcceptOnboardingRequest,
        response: { 200: OnboardingProposalDto },
      },
    },
    async (request) => {
      await assertMayShapeProfile(prisma, currentUser(request), request.params.id);
      return acceptOnboarding(
        app.deps,
        request.params.id,
        request.params.proposalId,
        request.body,
        actorOf(request),
        currentUser(request),
      );
    },
  );

  app.post(
    "/clients/:id/onboarding/:proposalId/dismiss",
    {
      onRequest: requireCap("clientProfile.setup"),
      schema: { params: OnboardingProposalParams, response: { 200: OnboardingProposalDto } },
    },
    async (request) => {
      await assertMayShapeProfile(prisma, currentUser(request), request.params.id);
      return dismissOnboarding(
        app.deps,
        request.params.id,
        request.params.proposalId,
        currentUser(request),
      );
    },
  );
};
