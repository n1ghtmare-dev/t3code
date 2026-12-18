import { expect, it } from "vite-plus/test";
import { telegramAnswers } from "./telegramAnswers";

it("maps exact labels to provider values and validates the whole request", () => {
  const choice = {
    id: "target",
    header: "Target",
    question: "Which?",
    options: [
      { label: "Desktop", description: "", value: "pc" },
      { label: "Web", description: "", value: "web" },
    ],
    allowCustomAnswer: false,
    multiSelect: true,
  };
  const free = { id: "name", header: "Name", question: "Name?", options: [], multiSelect: false };
  expect(telegramAnswers([choice, free], "Desktop, Web\nMy app")).toEqual({
    target: ["pc", "web"],
    name: "My app",
  });
  expect(telegramAnswers([choice], "unknown")).toBeNull();
  expect(telegramAnswers([choice, free], "Web")).toBeNull();
  expect(telegramAnswers([free], "Line 1\nLine 2")).toEqual({ name: "Line 1\nLine 2" });
});
