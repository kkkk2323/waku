import type { ExtensionAPI, ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type } from "typebox";

const MARKER = "__waku_ask_user_v1__";

type Answer = { questionId: string; answers: string[] };
type Response = { version: 1; answers: Answer[] };

const option = Type.Object(
  {
    label: Type.String({ minLength: 1, maxLength: 200 }),
    description: Type.Optional(Type.String({ minLength: 1, maxLength: 1_000 })),
  },
  { additionalProperties: false },
);

const question = Type.Object(
  {
    id: Type.String({ minLength: 1, maxLength: 100 }),
    header: Type.String({ minLength: 1, maxLength: 200 }),
    question: Type.String({ minLength: 1, maxLength: 4_000 }),
    type: StringEnum(["single", "multi", "confirm", "text", "editor"] as const),
    options: Type.Optional(Type.Array(option, { minItems: 1, maxItems: 50 })),
  },
  { additionalProperties: false },
);

const parameters = Type.Object(
  { questions: Type.Array(question, { minItems: 1, maxItems: 8 }) },
  { additionalProperties: false },
);

type AskUserParams = {
  questions: Array<{
    id: string;
    header: string;
    question: string;
    type: "single" | "multi" | "confirm" | "text" | "editor";
    options?: Array<{ label: string; description?: string }>;
  }>;
};

export default function wakuAskUser(pi: ExtensionAPI) {
  async function request(
    ctx: { ui: Pick<ExtensionUIContext, "input"> },
    questions: unknown[],
    signal?: AbortSignal,
  ) {
    return ctx.ui.input(MARKER, JSON.stringify({ version: 1, questions }), {
      signal,
    });
  }

  const tool = {
    name: "ask_user",
    label: "Ask User",
    description:
      "Ask the user 1–8 related structured questions in Waku. Supports single-select, multi-select, Yes/No confirmation, option descriptions, Other answers, free-form text, and long-form/editor answers.",
    promptGuidelines: [
      "Use ask_user when a decision or missing requirement blocks useful progress.",
      "Group only related questions in one ask_user call and keep the batch short.",
    ],
    parameters,
    executionMode: "sequential" as const,
    async execute(_id, rawParams, signal, _onUpdate, ctx) {
      const params = rawParams as AskUserParams;
      const ids = new Set<string>();
      for (const question of params.questions) {
        const id = question.id.trim();
        if (!id || ids.has(id)) {
          throw new Error("Ask User question ids must be unique and non-empty");
        }
        ids.add(id);
        if (question.type === "single" || question.type === "multi") {
          if (!question.options?.length) {
            throw new Error(`${question.type} questions require options`);
          }
          const labels = new Set<string>();
          for (const option of question.options) {
            const label = option.label.trim();
            if (!label || labels.has(label)) {
              throw new Error("Ask User option labels must be unique and non-empty");
            }
            labels.add(label);
          }
        }
      }
      const payload = JSON.stringify({ version: 1, questions: params.questions });
      if (Buffer.byteLength(payload, "utf8") > 64 * 1024) {
        throw new Error("Ask User question batch is too large");
      }
      const value = await ctx.ui.input(MARKER, payload, { signal });
      if (!value) {
        return {
          content: [{ type: "text" as const, text: "The user cancelled the questions." }],
          details: { version: 1, answers: [], cancelled: true },
        };
      }

      let response: Response;
      try {
        response = JSON.parse(value) as Response;
      } catch {
        throw new Error("Waku returned an invalid Ask User response");
      }
      if (response.version !== 1 || !Array.isArray(response.answers)) {
        throw new Error("Waku returned an unsupported Ask User response");
      }

      const summary = response.answers
        .map(({ questionId, answers }) => `${questionId}: ${answers.join(", ")}`)
        .join("\n");
      return {
        content: [{ type: "text" as const, text: summary || "The user submitted no answers." }],
        details: response,
      };
    },
  } satisfies Parameters<ExtensionAPI["registerTool"]>[0];

  pi.on("session_start", () => {
    if (!pi.getAllTools().some(({ name }) => name === "ask_user")) {
      pi.registerTool(tool);
    }
  });

  if (process.env.WAKU_ASK_USER_SMOKE === "1") {
    pi.registerCommand("waku-ask-user-smoke", {
      description: "Exercise Waku's bundled Ask User bridge",
      async handler(_args, ctx) {
        if (!pi.getAllTools().some(({ name }) => name === "ask_user")) {
          throw new Error("Waku Ask User tool was not registered");
        }
        const value = await request(ctx, [
          {
            id: "choice",
            header: "Choice",
            question: "Pick a letter",
            type: "single",
            options: [
              { label: "Alpha", description: "The first letter" },
              { label: "Beta", description: "The second letter" },
            ],
          },
          {
            id: "notes",
            header: "Notes",
            question: "Add long-form notes",
            type: "editor",
          },
        ]);
        if (!value) throw new Error("Waku Ask User smoke test was cancelled");
        const response = JSON.parse(value);
        if (
          response.version !== 1 ||
          response.answers?.[0]?.questionId !== "choice" ||
          response.answers?.[0]?.answers?.[0] !== "Beta" ||
          response.answers?.[1]?.questionId !== "notes" ||
          response.answers?.[1]?.answers?.[0] !== "Ship it"
        ) {
          throw new Error(`Unexpected Waku Ask User response: ${value}`);
        }
        await ctx.ui.confirm("__waku_ask_user_smoke_ok__", "Passed");
      },
    });
  }
}
