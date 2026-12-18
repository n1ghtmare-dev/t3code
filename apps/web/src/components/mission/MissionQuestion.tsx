import type { ScopedThreadRef } from "@t3tools/contracts";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import {
  buildPendingUserInputAnswers,
  isPendingUserInputOptionSelected,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import {
  seedUserInputDraftAnswers,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import { useGT } from "gt-react";
import { useState } from "react";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";

export function MissionQuestion({
  thread,
  request,
}: {
  thread: ScopedThreadRef;
  request: ThreadPendingUserInput;
}) {
  const gt = useGT();
  const canAnswer =
    useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope) &&
    request.responseCapability !== "not_resumable";
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const [drafts, setDrafts] = useState<Record<string, PendingUserInputDraftAnswer>>(() =>
    seedUserInputDraftAnswers(request.questions, {}),
  );
  const [status, setStatus] = useState<"idle" | "busy" | "failed">("idle");
  const answers = buildPendingUserInputAnswers(request.questions, drafts);
  const disabled = !canAnswer || status === "busy";
  return (
    <section className="space-y-3 rounded-lg border bg-background p-3 text-sm">
      {request.questions.map((q) => {
        const draft = drafts[q.id];
        const change = (answer: PendingUserInputDraftAnswer) =>
          setDrafts((prev) => ({ ...prev, [q.id]: answer }));
        return (
          <div key={q.id} className="space-y-2">
            <p className="font-medium whitespace-pre-wrap">{q.question}</p>
            {q.options.map((option) => {
              const value = option.value ?? option.label;
              const selected = isPendingUserInputOptionSelected(q, draft, value);
              return (
                <button
                  key={value}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected}
                  className="block w-full rounded-lg border p-2 text-left hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary/10"
                  onClick={() => change(togglePendingUserInputOptionSelection(q, draft, value))}
                >
                  {option.label}
                  <span className="block text-xs text-muted-foreground">{option.description}</span>
                  {option.preview ? (
                    <pre className="max-h-32 overflow-auto text-xs">{option.preview}</pre>
                  ) : null}
                </button>
              );
            })}
            {q.allowCustomAnswer !== false ? (
              <Textarea
                aria-label={q.question}
                rows={2}
                disabled={disabled}
                value={draft?.customAnswer ?? ""}
                onChange={(event) =>
                  change(setPendingUserInputCustomAnswer(q, draft, event.target.value))
                }
              />
            ) : null}
          </div>
        );
      })}
      <Button
        size="compact"
        disabled={disabled || !answers}
        onClick={async () => {
          if (!answers || disabled) return;
          setStatus("busy");
          const result = await respond({
            environmentId: thread.environmentId,
            input: { threadId: thread.threadId, requestId: request.requestId, answers },
          });
          setStatus(result._tag === "Failure" ? "failed" : "idle");
        }}
      >
        {gt("Send")}
      </Button>
      {status === "failed" ? (
        <p role="alert" className="text-destructive">
          {gt("Failed to submit user input.")}
        </p>
      ) : null}
      {!canAnswer ? (
        <p className="text-muted-foreground">{gt("Open the thread to review this request.")}</p>
      ) : null}
    </section>
  );
}
