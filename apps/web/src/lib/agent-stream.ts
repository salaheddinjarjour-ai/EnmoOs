import type { AgentLiveAttemptDto, AgentStreamPayload, RunOutcome } from "@enmo/shared";

/*
 * The live half of the activity drawer, as plain data (DESIGN §G). GET /campaigns/:id/agent-streams
 * seeds the attempts in flight; each agent.stream frame then appends to its attempt, in `seq` order
 * per stream. A frame that doesn't follow on (the page joined late, or a frame was lost) is dropped
 * and reported as a gap, so the caller reads the buffer again. An ended attempt stays here, whole,
 * until its AgentRun row takes over.
 */

export interface LiveAttempt extends AgentLiveAttemptDto {
  ended: boolean;
  /** Set once ended; null when the run stopped without reporting one. */
  outcome: RunOutcome | null;
}

/** Ended attempts kept as a bridge to their AgentRun rows; the oldest go first. */
export const ENDED_ATTEMPTS_KEPT = 40;

export const attemptKey = (attempt: { streamId: string; attempt: number }) =>
  `${attempt.streamId}#${attempt.attempt}`;

export function fromDto(dto: AgentLiveAttemptDto): LiveAttempt {
  return { ...dto, ended: false, outcome: null };
}

function pruneEnded(attempts: LiveAttempt[]): LiveAttempt[] {
  const ended = attempts.filter((attempt) => attempt.ended);
  if (ended.length <= ENDED_ATTEMPTS_KEPT) return attempts;
  const drop = new Set(ended.slice(0, ended.length - ENDED_ATTEMPTS_KEPT).map(attemptKey));
  return attempts.filter((attempt) => !drop.has(attemptKey(attempt)));
}

/**
 * Applies one frame. `now` stamps an attempt this page saw start (the server's startedAt only
 * comes with the buffer). Returns the same array when nothing changed.
 */
export function foldFrame(
  current: readonly LiveAttempt[],
  frame: AgentStreamPayload,
  now: string,
): { attempts: readonly LiveAttempt[]; gap: boolean } {
  const index = current.findIndex(
    (attempt) => attempt.streamId === frame.streamId && attempt.attempt === frame.attempt,
  );
  const known = index >= 0 ? current[index]! : null;

  if (frame.phase === "start") {
    if (known) return { attempts: current, gap: false };
    const started: LiveAttempt = {
      streamId: frame.streamId,
      campaignId: frame.campaignId,
      taskId: frame.taskId,
      agent: frame.agent,
      action: frame.action,
      postRef: frame.postRef,
      attempt: frame.attempt,
      seq: frame.seq,
      thinking: frame.thinking,
      text: frame.text,
      startedAt: now,
      ended: false,
      outcome: null,
    };
    return { attempts: pruneEnded([...current, started]), gap: false };
  }

  if (!known) return { attempts: current, gap: true };
  if (known.ended || frame.seq <= known.seq) return { attempts: current, gap: false };
  if (frame.seq !== known.seq + 1) return { attempts: current, gap: true };

  const next = [...current];
  next[index] = {
    ...known,
    seq: frame.seq,
    thinking: known.thinking + frame.thinking,
    text: known.text + frame.text,
    ...(frame.phase === "end" ? { ended: true, outcome: frame.outcome } : {}),
  };
  return { attempts: frame.phase === "end" ? pruneEnded(next) : next, gap: false };
}

/**
 * A fresh read of the buffer against what the page already holds: per attempt the copy that has
 * seen more frames wins (a read that started before the latest frames must not roll them back),
 * and ended attempts the buffer no longer lists are kept.
 */
export function mergeRead(
  held: readonly LiveAttempt[] | undefined,
  read: readonly LiveAttempt[],
): LiveAttempt[] {
  if (!held) return [...read];
  const heldByKey = new Map(held.map((attempt) => [attemptKey(attempt), attempt]));
  const merged = read.map((attempt) => {
    const mine = heldByKey.get(attemptKey(attempt));
    return mine && (mine.ended || mine.seq > attempt.seq) ? mine : attempt;
  });
  const readKeys = new Set(read.map(attemptKey));
  const endedOnly = held.filter((attempt) => attempt.ended && !readKeys.has(attemptKey(attempt)));
  return pruneEnded([...endedOnly, ...merged]);
}
