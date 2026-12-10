import {
  EDITED_COPY_BOUNDS,
  IdParams,
  PostDto,
  PostListQuery,
  PostListResponse,
  RestoreCutRequest,
  SaveCutRequest,
  UpdatePostCopyRequest,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { restoreCut, saveCut } from "../services/cut";
import { editCopy, getPost, listPosts } from "../services/posts";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";

/*
 * Posts (DESIGN §E "posts"). Reads take the viewer too: `currentApproval.canDecide` is per user.
 *   GET   /posts           posts.read      ?clientId&campaignId&status&platform
 *   GET   /posts/:id       posts.read
 *   PATCH /posts/:id/copy  posts.editCopy  422 with BannedWordsErrorDetails on banned words and
 *                                          CopyRuleErrorDetails on a broken Copywriter contract;
 *                                          413 over EDITED_COPY_BOUNDS.bodyMaxBytes; an edit
 *                                          after approval reopens it
 *   PUT   /posts/:id/cut   posts.editCopy  the Studio's editor: the words, a reel's design and
 *                                          a photo post's frames in one save, no agent call;
 *                                          422 with CopyRuleErrorDetails when a rule breaks
 *   POST  /posts/:id/cut/restore            an earlier version saved again
 */
export const postsRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/posts",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("posts.read"),
      schema: { querystring: PostListQuery, response: { 200: PostListResponse } },
    },
    async (request) => ({ items: await listPosts(deps, serviceUserOf(request), request.query) }),
  );

  app.get(
    "/posts/:id",
    {
      onRequest: requireCap("posts.read"),
      schema: { params: IdParams, response: { 200: PostDto } },
    },
    (request) => getPost(deps, serviceUserOf(request), request.params.id),
  );

  app.patch(
    "/posts/:id/copy",
    {
      onRequest: requireCap("posts.editCopy"),
      // A post's copy is a few kilobytes; nothing bigger is read, let alone scanned.
      bodyLimit: EDITED_COPY_BOUNDS.bodyMaxBytes,
      schema: { params: IdParams, body: UpdatePostCopyRequest, response: { 200: PostDto } },
    },
    (request) => editCopy(deps, serviceUserOf(request), request.params.id, request.body),
  );

  app.put(
    "/posts/:id/cut",
    {
      onRequest: requireCap("posts.editCopy"),
      // The copy, a spec and a few frames per platform: a few tens of kilobytes at most.
      bodyLimit: EDITED_COPY_BOUNDS.bodyMaxBytes * 4,
      schema: { params: IdParams, body: SaveCutRequest, response: { 200: PostDto } },
    },
    (request) => saveCut(deps, serviceUserOf(request), request.params.id, request.body),
  );

  app.post(
    "/posts/:id/cut/restore",
    {
      onRequest: requireCap("posts.editCopy"),
      schema: { params: IdParams, body: RestoreCutRequest, response: { 200: PostDto } },
    },
    (request) =>
      restoreCut(deps, serviceUserOf(request), request.params.id, request.body.versionId),
  );
};
