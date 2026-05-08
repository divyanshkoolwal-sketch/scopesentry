import Anthropic from "@anthropic-ai/sdk";

export interface ScopeItemText {
  id: string;
  kind: "DELIVERABLE" | "OUT_OF_SCOPE" | "ASSUMPTION";
  description: string;
}

export interface DriftAnalysisResult {
  driftScore: number;
  nearestScopeItemId: string | null;
  nearestOutOfScopeId?: string;
  forceExpansion: boolean;
}

const analyzeDriftTool: Anthropic.Tool = {
  name: "analyze_drift",
  description: "Analyze whether a client Slack message represents scope drift relative to the agreed project scope",
  input_schema: {
    type: "object" as const,
    properties: {
      driftScore: {
        type: "number",
        minimum: 0,
        maximum: 1,
        description:
          "Drift score 0.0–1.0. Use 0.0–0.3 for clearly in-scope messages, 0.4–0.6 for borderline/ambiguous, 0.7–1.0 for clear scope expansion or explicitly out-of-scope requests.",
      },
      nearestScopeItemId: {
        type: "string",
        description: "ID of the scope item (deliverable or out-of-scope) most closely related to this message",
      },
      nearestOutOfScopeId: {
        type: "string",
        description: "ID of the out-of-scope item this message most closely matches, if applicable",
      },
      forceExpansion: {
        type: "boolean",
        description: "True if the message explicitly requests something listed as out-of-scope",
      },
    },
    required: ["driftScore", "nearestScopeItemId", "forceExpansion"],
  },
};

let anthropicClient: Anthropic | null = null;

function getAnthropic(): Anthropic {
  if (!anthropicClient) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY environment variable is required");
    anthropicClient = new Anthropic({ apiKey });
  }
  return anthropicClient;
}

export async function analyzeDrift(
  messageText: string,
  scopeItems: ScopeItemText[]
): Promise<DriftAnalysisResult> {
  if (scopeItems.length === 0) {
    return { driftScore: 0.5, nearestScopeItemId: null, forceExpansion: false };
  }

  const client = getAnthropic();

  const deliverables = scopeItems.filter((s) => s.kind === "DELIVERABLE");
  const outOfScope = scopeItems.filter((s) => s.kind === "OUT_OF_SCOPE");

  const scopeContext = [
    deliverables.length > 0
      ? `IN-SCOPE DELIVERABLES:\n${deliverables.map((s) => `- [ID:${s.id}] ${s.description}`).join("\n")}`
      : "",
    outOfScope.length > 0
      ? `EXPLICITLY OUT OF SCOPE:\n${outOfScope.map((s) => `- [ID:${s.id}] ${s.description}`).join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 512,
    system:
      "You are a scope drift analyzer for freelance projects. Given a client Slack message and the project scope, determine if the message represents scope drift — i.e. the client is asking for work beyond or different from the agreed contract. Be conservative: casual check-ins, status updates, and clarification questions about existing deliverables are NOT drift.",
    tools: [analyzeDriftTool],
    tool_choice: { type: "any" },
    messages: [
      {
        role: "user",
        content: `Project Scope:\n${scopeContext}\n\nClient Message:\n"${messageText}"\n\nAnalyze whether this message represents scope drift.`,
      },
    ],
  });

  const toolUse = response.content.find(
    (block): block is Anthropic.ToolUseBlock => block.type === "tool_use"
  );

  if (!toolUse) {
    return { driftScore: 0.3, nearestScopeItemId: scopeItems[0]?.id ?? null, forceExpansion: false };
  }

  const result = toolUse.input as {
    driftScore: number;
    nearestScopeItemId: string;
    nearestOutOfScopeId?: string;
    forceExpansion: boolean;
  };

  return {
    driftScore: Math.min(1, Math.max(0, result.driftScore)),
    nearestScopeItemId: result.nearestScopeItemId || scopeItems[0]?.id || null,
    nearestOutOfScopeId: result.nearestOutOfScopeId,
    forceExpansion: result.forceExpansion,
  };
}
