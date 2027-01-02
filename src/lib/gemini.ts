import { GoogleGenAI } from "@google/genai";

export interface ILAWGenerateInput {
  competencyStandards: string;
  learningArea?: string;
  gradeSection?: string;
  gradeLevel?: string;
  term?: string;
  week?: string;
  language: "en" | "fil";
  flowSequence?: string;
  flowSequenceLabel?: string;
  flowSequenceStructure?: string;
  sessionCount: number;
  targetSessionNumber?: number;
  sessionFocus?: string;
  teacherContext?: string;
  includeSharedFields?: boolean;
  includeReflection?: boolean;
}

export interface ILAWGeneratedSession {
  lessonSubtitleTitle: string;
  title: string;
  competencyStandards: string;
  objectives: string;
  learnerContext: string;
  preLesson: string;
  flowSequence: string;
  flow: string;
  assessment: string;
  learningResources: string;
  extendedLearning: string;
  waysForward: string;
  reflection: string;
}

export interface ILAWGeneratedPlan {
  references: string;
  integration: string;
  aiDeclaration: string;
  sessions: ILAWGeneratedSession[];
}

export class GeminiRouteError extends Error {
  status: number;
  code?: string;
  billingUrl?: string;
  constructor(status: number, message: string, code?: string, billingUrl?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.billingUrl = billingUrl;
  }
}

export const AI_STUDIO_BILLING_URL = "https://aistudio.google.com/projects";

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new GeminiRouteError(
      503,
      "The Gemini API key is not configured yet. Please add or select your API key in the Settings > Secrets panel and try again."
    );
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

function asCleanText(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter(Boolean)
      .join("\n");
  }
  return fallback;
}

function mapGeminiError(error: unknown): GeminiRouteError {
  if (error instanceof GeminiRouteError) return error;
  const errObj = error as { status?: number; statusCode?: number; message?: string; code?: string; error?: { status?: string; code?: number; message?: string } } | undefined;
  const rawMessage = String(errObj?.message || errObj?.error?.message || error || "");
  const status = Number(errObj?.status || errObj?.statusCode || errObj?.error?.code || 0);
  const upper = `${rawMessage} ${String(errObj?.code || "")} ${String(errObj?.error?.status || "")}`.toUpperCase();

  if (
    status === 429 ||
    upper.includes("RESOURCE_EXHAUSTED") ||
    upper.includes("QUOTA") ||
    upper.includes("BILLING") ||
    upper.includes("ADDING FUNDS") ||
    upper.includes("ADD FUNDS") ||
    upper.includes("AISTUDIO.GOOGLE.COM/PROJECTS") ||
    upper.includes("HIGHER TIER") ||
    upper.includes("RATE LIMIT") ||
    upper.includes("SPENDING CAP") ||
    upper.includes("PREPAYMENT") ||
    upper.includes("INSUFFICIENT") ||
    upper.includes("PAYMENT")
  ) {
    return new GeminiRouteError(
      429,
      "Your AI Studio project has reached its usage limit or needs billing funds added to continue. Open Google AI Studio to manage billing or add funds, then try again.",
      "BILLING_OR_QUOTA",
      AI_STUDIO_BILLING_URL
    );
  }

  if (
    status === 403 ||
    upper.includes("PERMISSION_DENIED") ||
    upper.includes("API_KEY_INVALID") ||
    upper.includes("API KEY NOT VALID") ||
    (status === 400 && upper.includes("API_KEY"))
  ) {
    return new GeminiRouteError(
      status === 403 ? 403 : 400,
      "Your Gemini API key could not be verified. Please check or select a valid key in the Settings > Secrets panel and try again.",
      "API_KEY_ERROR",
      AI_STUDIO_BILLING_URL
    );
  }

  if (status === 404 || upper.includes("NOT_FOUND")) {
    return new GeminiRouteError(
      404,
      "The selected AI model is currently unavailable. Please try again in a moment."
    );
  }

  if (status === 400) {
    return new GeminiRouteError(
      400,
      "The lesson plan request could not be processed. Please check your competency text and try again."
    );
  }

  return new GeminiRouteError(
    502,
    rawMessage
      ? `Unable to generate the lesson plan right now: ${rawMessage}`
      : "Unable to generate the lesson plan right now. Please try again."
  );
}

function isTransientError(error: unknown): boolean {
  const errObj = error as { status?: number; statusCode?: number; message?: string } | undefined;
  const status = Number(errObj?.status || errObj?.statusCode || 0);
  const msg = String(errObj?.message || "").toLowerCase();
  return (
    status === 500 ||
    status === 503 ||
    status === 504 ||
    msg.includes("timeout") ||
    msg.includes("econnreset") ||
    msg.includes("fetch failed")
  );
}

const ILAW_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    references: {
      type: "string",
      description:
        "Relevant, realistic DepEd-friendly references such as Curriculum Guide, MATATAG/MELC guide, learner's module, textbooks, and open educational resources (newline-separated). Do not invent fake URLs or ISBNs.",
    },
    integration: {
      type: "string",
      description:
        "Meaningful cross-curricular links to other learning areas, 21st-century skills, values/GMRC, literacy/numeracy, or practical technology use.",
    },
    aiDeclaration: {
      type: "string",
      description:
        "A concise, honest Declaration of AI Use aligned with DepEd DO 3, s. 2026, Annex A describing how AI helped draft this lesson plan and noting that the teacher will review and adapt it.",
    },
    sessions: {
      type: "array",
      description: "Generated ILAW lesson plan sessions matching the requested sessionCount.",
      items: {
        type: "object",
        properties: {
          lessonSubtitleTitle: {
            type: "string",
            description: "Concise, engaging lesson title for this session.",
          },
          title: {
            type: "string",
            description: "Session focus and suggested time allotment, e.g., 'Guided Exploration — 45 minutes'.",
          },
          competencyStandards: {
            type: "string",
            description: "The learning competency and curriculum standards addressed by this specific session.",
          },
          objectives: {
            type: "string",
            description: "2–4 observable, measurable SMART learning objectives aligned with Bloom's taxonomy (newline-separated numbered list).",
          },
          learnerContext: {
            type: "string",
            description: "Practical learner context note covering expected prior knowledge, strengths, interests, and possible barriers/scaffolds for this session.",
          },
          preLesson: {
            type: "string",
            description: "Step-by-step Pre-Lesson activities matching the selected lesson sequence format (numbered list, newline-separated).",
          },
          flow: {
            type: "string",
            description: "Detailed, engaging, ready-to-teach Lesson Proper / Flow matching the exact phases and names of the selected Lesson Plan Sequence, including suggested minutes, teacher moves, learner actions, and sample prompts/questions (newline-separated numbered steps, plain text without HTML tags).",
          },
          assessment: {
            type: "string",
            description: "Actionable Formative Assessment aligned with objectives: concrete questions or short task, success criteria, evidence of learning, and quick differentiation/support notes (plain text without HTML tags).",
          },
          learningResources: {
            type: "string",
            description: "Inclusive classroom materials plus low-tech/offline alternatives for limited connectivity or emergencies.",
          },
          extendedLearning: {
            type: "string",
            description: "Optional practice, enrichment, or home-link extension task beyond the session.",
          },
          waysForward: {
            type: "string",
            description: "Practical next steps: targeted reteaching/remediation idea, enrichment option, and formative follow-up plan.",
          },
          reflection: {
            type: "string",
            description: "Short starter teacher reflection prompt (or empty string if reflections are omitted).",
          },
        },
        required: [
          "lessonSubtitleTitle",
          "title",
          "competencyStandards",
          "objectives",
          "learnerContext",
          "preLesson",
          "flow",
          "assessment",
          "learningResources",
          "extendedLearning",
          "waysForward",
          "reflection",
        ],
      },
    },
  },
  required: ["references", "integration", "aiDeclaration", "sessions"],
} as const;

export async function generateILAWLessonPlan(input: ILAWGenerateInput): Promise<ILAWGeneratedPlan> {
  const ai = getGeminiClient();
  const isFilipino = input.language === "fil";
  const count = Math.max(1, Math.min(5, Math.floor(input.sessionCount || 1)));
  const sequenceKey = input.flowSequence?.trim() || "ilaw";
  const sequenceLabel =
    input.flowSequenceLabel?.trim() ||
    (isFilipino
      ? "ILAW Format: Ihanda / Balikan / Iugnay / Linangin / Aktibong Pagsasanay"
      : "ILAW Format: Ihanda / Balikan / Iugnay / Linangin / Aktibong Pagsasanay");

  const systemInstruction = [
    "You are an experienced, encouraging DepEd (Philippines) Master Teacher and instructional designer specializing in the ILAW Lesson Plan framework and the MATATAG Curriculum.",
    "Your job is to create joyful, practical, classroom-ready lesson plans that save teachers time and genuinely spark student engagement.",
    isFilipino
      ? "Write ALL content in natural, clear, classroom-appropriate Filipino (Tagalog) suitable for Philippine public/private schools (keep official acronyms like ILAW, MATATAG, MELC, DepEd, DO 3, s. 2026 intact where natural)."
      : "Write ALL content in clear, warm, classroom-appropriate English suitable for Philippine schools.",
    "Return plain, cleanly formatted text inside every JSON string field (NO HTML tags, NO markdown bold asterisks like **text**; use clean numbered lines and line breaks).",
    "Strictly follow the requested Lesson Plan Sequence phases in preLesson, flow, and assessment so the teacher sees an authentic, ready-to-teach progression.",
    count > 1
      ? `Generate exactly ${count} DISTINCT, coherent, progressive sessions (from initial concept/exploration to guided/collaborative practice, application, and mastery check). Do not repeat the exact same activities across sessions.`
      : "Generate exactly 1 complete, thorough session tailored to the competency and session focus.",
    "Include inclusive, practical Filipino classroom context, low-cost materials, and offline/limited-connectivity alternatives.",
    "Do NOT invent fake URLs, DOIs, or fake textbook ISBNs in references; cite general DepEd curriculum documents, guides, and resource types accurately.",
    input.includeReflection
      ? "Provide brief, thoughtful starter reflection prompts (labeled clearly as prompts to fill in after teaching)."
      : "Set reflection to an empty string so the teacher can write their own reflection after delivering the lesson.",
    "For aiDeclaration, write a concise, transparent statement citing DepEd DO 3, s. 2026, Annex A.",
  ].join("\n\n");

  const userPrompt = [
    `Learning Competency and Curriculum Standards:\n${input.competencyStandards.trim()}`,
    input.learningArea?.trim() ? `Learning Area / Subject: ${input.learningArea.trim()}` : null,
    input.gradeLevel?.trim() ? `Grade Level: ${input.gradeLevel.trim()}` : null,
    input.gradeSection?.trim() ? `Grade Level & Section: ${input.gradeSection.trim()}` : null,
    input.term?.trim() ? `Term / Quarter: Term ${input.term.trim()}` : null,
    input.week?.trim() ? `Week: Week ${input.week.trim()}` : null,
    `Requested Language: ${isFilipino ? "Filipino" : "English"}`,
    `Number of Sessions to Generate: ${count}${count === 1 && input.targetSessionNumber ? ` (for Session ${input.targetSessionNumber})` : ""}`,
    `Lesson Plan Sequence: ${sequenceLabel} (key: ${sequenceKey})`,
    input.flowSequenceStructure?.trim()
      ? `Sequence Outline to Follow:\n${input.flowSequenceStructure.trim()}`
      : null,
    input.sessionFocus?.trim() ? `Session Focus / Duration: ${input.sessionFocus.trim()}` : "Suggested Duration: 45 minutes per session",
    input.teacherContext?.trim()
      ? `Teacher Notes / Learner Needs / Local Context:\n${input.teacherContext.trim()}`
      : null,
    input.includeSharedFields === false
      ? "Keep references and integration brief (the teacher may keep existing shared fields)."
      : "Also craft practical shared References and Opportunities for Integration for the whole plan.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const modelAttempts: Array<{ model: string; thinkingLevel: "minimal" | "low" }> = [
    { model: "gemini-3.5-flash-lite", thinkingLevel: "minimal" },
    { model: "gemini-helium", thinkingLevel: "minimal" },
  ];

  let interaction;
  let lastError: unknown;
  for (const candidate of modelAttempts) {
    let shouldTryNextModel = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        interaction = await ai.interactions.create({
          model: candidate.model,
          system_instruction: systemInstruction,
          input: userPrompt,
          store: false,
          generation_config: {
            thinking_level: candidate.thinkingLevel,
          },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: ILAW_RESPONSE_SCHEMA,
          },
        });
        lastError = undefined;
        break;
      } catch (err) {
        lastError = err;
        const mapped = mapGeminiError(err);
        if (mapped.code === "API_KEY_ERROR") {
          throw mapped;
        }
        if (attempt === 0 && isTransientError(err)) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          continue;
        }
        if (mapped.status === 429 || mapped.status === 404) {
          shouldTryNextModel = true;
        }
        break;
      }
    }
    if (interaction && !lastError) break;
    if (!shouldTryNextModel) break;
  }

  if (lastError || !interaction) {
    throw mapGeminiError(lastError);
  }

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new GeminiRouteError(
      502,
      "The AI did not return lesson plan content. Please try again with a clearer learning competency."
    );
  }

  let parsed: any;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new GeminiRouteError(
      502,
      "The AI response could not be formatted properly. Please try generating again."
    );
  }

  const rawSessions: any[] = Array.isArray(parsed?.sessions) ? parsed.sessions : [];
  if (rawSessions.length === 0) {
    throw new GeminiRouteError(
      502,
      "The AI response did not include session details. Please try again."
    );
  }

  const defaultAiDeclaration = isFilipino
    ? "Ginamit ang AI upang tumulong sa paggawa ng paunang draft at pag-oorganisa ng banghay-aralin mula sa mga kasanayang pampagkatuto ng guro. Sinuri, binago, at inangkop ng guro ang nilalaman para sa katumpakan, konteksto ng mga mag-aaral, at pagkakahanay sa kurikulum alinsunod sa DO 3, s. 2026, Annex A."
    : "AI was used to assist in drafting and organizing this ILAW lesson plan based on the teacher's learning competencies. The teacher reviewed, edited, and adapted all parts for accuracy, learner context, and curriculum alignment in accordance with DO 3, s. 2026, Annex A.";

  const sessions: ILAWGeneratedSession[] = rawSessions.slice(0, count).map((item) => ({
    lessonSubtitleTitle: asCleanText(item?.lessonSubtitleTitle),
    title: asCleanText(item?.title, input.sessionFocus?.trim() || "45 minutes"),
    competencyStandards: asCleanText(item?.competencyStandards, input.competencyStandards.trim()),
    objectives: asCleanText(item?.objectives),
    learnerContext: asCleanText(item?.learnerContext),
    preLesson: asCleanText(item?.preLesson),
    flowSequence: sequenceKey,
    flow: asCleanText(item?.flow),
    assessment: asCleanText(item?.assessment),
    learningResources: asCleanText(item?.learningResources),
    extendedLearning: asCleanText(item?.extendedLearning),
    waysForward: asCleanText(item?.waysForward),
    reflection: input.includeReflection ? asCleanText(item?.reflection) : "",
  }));

  return {
    references: asCleanText(parsed?.references),
    integration: asCleanText(parsed?.integration),
    aiDeclaration: asCleanText(parsed?.aiDeclaration, defaultAiDeclaration),
    sessions,
  };
}
