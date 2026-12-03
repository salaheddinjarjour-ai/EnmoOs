import {
  ChatMessageDto,
  ChooseIntentResponse,
  ConversationDto,
  ConversationListResponse,
  ImproveResponse,
  StartConversationResponse,
  type ChooseIntentRequest,
  type ImproveRequest,
  type PostMessageRequest,
  type StartConversationRequest,
} from "@enmo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";
import { upsertMessage } from "@/lib/realtime-events";
import { queryKeys } from "./query-keys";

/*
 * A client's conversations: every campaign's chat and every quick conversation (one picture, a
 * question) in one list, the one written in last first. A quick conversation's messages are read
 * with useThreadMessages like a campaign's, and live events patch them the same way.
 */

/*
 * Quick conversations this visit started as a question by choice ("Ask about this client", or
 * "Just answer me" to the one question). The stored message doesn't say how it was sent, so the
 * conversation's page asks here whether an answer is on its way even when the words alone don't
 * read as a question. Forgotten on reload, when the words decide.
 */
const startedAsQuestion = new Set<string>();

export function wasStartedAsQuestion(threadId: string): boolean {
  return startedAsQuestion.has(threadId);
}

/** GET /conversations?clientId=. Waits for a client: there is no list across clients. */
export function useConversations(clientId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.conversations.list(clientId ?? ""),
    queryFn: ({ signal }) =>
      api("/conversations", {
        query: { clientId: clientId ?? "" },
        schema: ConversationListResponse,
        signal,
      }),
    select: (data) => data.items,
    enabled: Boolean(clientId),
  });
}

/** GET /conversations/:threadId: one conversation, a campaign's or a quick one. */
export function useConversation(threadId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.conversations.detail(threadId ?? ""),
    queryFn: ({ signal }) =>
      api(apiPath("conversations", threadId ?? ""), { schema: ConversationDto, signal }),
    enabled: Boolean(threadId),
  });
}

/**
 * POST /conversations: the first message of a new conversation. Comes back with the conversation
 * that was started, or with the one question to ask when the words could mean an image or a
 * campaign (then nothing was created, and the same message is sent again with the answer).
 */
export function useStartConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: StartConversationRequest) =>
      api("/conversations", { method: "POST", body, schema: StartConversationResponse }),
    onSuccess: ({ conversation }, body) => {
      if (!conversation) return;
      if (body.intent === "question" && !conversation.campaign) {
        startedAsQuestion.add(conversation.threadId);
      }
      queryClient.setQueryData(queryKeys.conversations.detail(conversation.threadId), conversation);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.conversations.lists() }),
        // A campaign started here is a campaign everywhere it is listed.
        ...(conversation.campaign
          ? [queryClient.invalidateQueries({ queryKey: queryKeys.campaigns.lists() })]
          : []),
      ]);
    },
  });
}

/**
 * POST /threads/:id/messages in a quick conversation: the message as typed, with `intent` when the
 * person chose what they want and `assetId` when it is a change to exactly that picture. The
 * stored message joins the thread at once; what it leads to arrives over the live stream.
 */
export function usePostQuickMessage(threadId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: PostMessageRequest) =>
      api(apiPath("threads", threadId, "messages"), {
        method: "POST",
        body,
        schema: ChatMessageDto,
      }),
    onSuccess: (message) => {
      queryClient.setQueryData<ChatMessageDto[]>(queryKeys.threads.messages(threadId), (current) =>
        current ? upsertMessage(current, message) : current,
      );
      return queryClient.invalidateQueries({ queryKey: queryKeys.conversations.lists() });
    },
  });
}

/**
 * POST /threads/:id/intent: the answer to the Manager's one question. Resolves to the thread to
 * show next, which is another one when the answer started a campaign.
 */
export function useChooseIntent(threadId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ChooseIntentRequest) =>
      api(apiPath("threads", threadId, "intent"), {
        method: "POST",
        body,
        schema: ChooseIntentResponse,
      }),
    onSuccess: (next, { messageId, intent }) => {
      // The question shows its answer at once; the live update that follows says the same.
      queryClient.setQueryData<ChatMessageDto[]>(queryKeys.threads.messages(threadId), (current) =>
        current?.map((message) =>
          message.id === messageId && message.kind === "INTENT"
            ? { ...message, payload: { ...message.payload, chosen: intent } }
            : message,
        ),
      );
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.conversations.lists() }),
        ...(next.threadId !== threadId
          ? [queryClient.invalidateQueries({ queryKey: queryKeys.campaigns.lists() })]
          : []),
      ]);
    },
  });
}

/**
 * POST /conversations/improve: a rough note as a clear request, with what is still missing from it.
 * Nothing is stored or sent; the person reads it and changes it in the message box.
 */
export function useImproveRequest() {
  return useMutation({
    mutationFn: (body: ImproveRequest) =>
      api("/conversations/improve", { method: "POST", body, schema: ImproveResponse }),
  });
}

/** The conversation a thread id names, read once (where to go after a choice started a campaign). */
export function useConversationLookup(): (threadId: string) => Promise<ConversationDto> {
  const queryClient = useQueryClient();
  return (threadId) =>
    queryClient.fetchQuery({
      queryKey: queryKeys.conversations.detail(threadId),
      queryFn: ({ signal }) =>
        api(apiPath("conversations", threadId), { schema: ConversationDto, signal }),
    });
}
