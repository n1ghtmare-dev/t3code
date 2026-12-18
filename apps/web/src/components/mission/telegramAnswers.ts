import type { ThreadUserInputQuestion } from "@t3tools/client-runtime/state/thread-requests";
import { buildPendingUserInputAnswers } from "@t3tools/client-runtime/state/pending-user-input";

export function telegramAnswers(questions: readonly ThreadUserInputQuestion[], text: string) {
  const lines = questions.length === 1 ? [text] : text.split(/\r?\n/);
  if (lines.length !== questions.length) return null;
  const drafts = Object.fromEntries(
    questions.map((q, index) => {
      const line = lines[index]?.trim() ?? "";
      const labels = q.multiSelect ? line.split(",").map((label) => label.trim()) : [line];
      const options = labels.map((label) => q.options.find((option) => option.label === label));
      const selected = options.flatMap((option) => (option ? [option.value ?? option.label] : []));
      return [
        q.id,
        selected.length === labels.length
          ? { selectedOptionValues: selected }
          : { customAnswer: line },
      ];
    }),
  );
  return buildPendingUserInputAnswers(questions, drafts);
}
