import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { BetaContentBlockParam, BetaMessage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { claudeProgram } from "./claude-path";

const MODEL = process.env.CHAT_MODEL ?? "sonnet";
/** The model used with a visitor's own API key. */
const API_MODEL = process.env.CHAT_API_MODEL ?? "claude-opus-5-5";
const LIMIT = 120_000;
const PROGRAM = claudeProgram(process.env, process.platform === "win32", existsSync);

/**
 * Asks Claude and gives its words as they arrive: through the Claude API with `key` when one is given, otherwise
 * through the `claude` program on this computer, which must be logged in.
 * The program gets no tools, no settings and an empty folder, so all it can do is write an answer.
 */
export async function* askClaude(rules: string, prompt: string, signal: AbortSignal, key?: string): AsyncGenerator<string> {
  if (key) {
    yield* askApi(rules, prompt, signal, key);
    return;
  }
  const empty = await mkdtemp(path.join(tmpdir(), "crime-chat-"));
  const child = spawn(PROGRAM, ["-p", "--safe-mode", "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--no-chrome", "--model", MODEL, "--effort", "low",
    "--output-format", "stream-json", "--include-partial-messages", "--verbose", "--system-prompt", rules],
  { cwd: empty, stdio: ["pipe", "pipe", "ignore"], signal: AbortSignal.any([signal, AbortSignal.timeout(LIMIT)]) });
  const failed = new Promise<Error | null>((done) => {
    child.on("error", (e: NodeJS.ErrnoException) => done(e.code === "ENOENT" ? new Error("The claude program is not installed on this computer.") : e));
    child.on("close", () => done(null));
  });
  child.stdin.on("error", () => { /* It stopped before reading everything. The reason comes from `failed`. */ });
  child.stdin.end(prompt);
  let finished = false;
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      let e;
      try { e = JSON.parse(line); } catch { continue; }
      if (e.type === "stream_event" && e.event?.delta?.type === "text_delta") yield e.event.delta.text;
      if (e.type === "result") {
        if (e.is_error) throw new Error(typeof e.result === "string" && e.result ? e.result : "Claude could not answer.");
        finished = true;
      }
    }
    const error = await failed;
    if (!finished) throw error ?? new Error("Claude gave no answer. Run `claude` in a terminal to check that it is logged in.");
  } finally {
    child.kill();
    await rm(empty, { recursive: true, force: true });
  }
}

/**
 * Asks the `claude` program to look at the pictures in `folder` and answer once. It may only read files, and runs in
 * that folder, so the pictures are all it can see.
 */
export async function lookAtStills(rules: string, prompt: string, folder: string, signal: AbortSignal, key?: string): Promise<string> {
  if (key) return lookApi(rules, prompt, folder, signal, key);
  const child = spawn(PROGRAM, ["-p", "--safe-mode", "--tools", "Read", "--strict-mcp-config", "--no-session-persistence", "--no-chrome", "--model", MODEL, "--effort", "medium",
    "--output-format", "json", "--system-prompt", rules],
  { cwd: folder, stdio: ["pipe", "pipe", "ignore"], signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]) });
  const failed = new Promise<Error | null>((done) => {
    child.on("error", (e: NodeJS.ErrnoException) => done(e.code === "ENOENT" ? new Error("The claude program is not installed on this computer.") : e));
    child.on("close", () => done(null));
  });
  child.stdin.on("error", () => { /* It stopped before reading everything. The reason comes from `failed`. */ });
  child.stdin.end(prompt);
  let out = "";
  for await (const chunk of child.stdout) out += chunk;
  const error = await failed;
  let result;
  try { result = JSON.parse(out); } catch { throw error ?? new Error("Claude gave no answer. Run `claude` in a terminal to check that it is logged in."); }
  if (result.is_error || typeof result.result !== "string") throw new Error(typeof result.result === "string" && result.result ? result.result : "Claude could not answer.");
  return result.result;
}

/** One client per request: the key is the visitor's, and is not kept after the answer. */
const clientFor = (key: string) => new Anthropic({ apiKey: key, maxRetries: 1 });

/** What the API asks for on every request: the model, and another model if this one declines. */
const common = () => ({ model: API_MODEL, max_tokens: 16000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const });

async function* askApi(rules: string, prompt: string, signal: AbortSignal, key: string): AsyncGenerator<string> {
  try {
    const stream = clientFor(key).beta.messages.stream(
      { ...common(), output_config: { effort: "low" }, system: rules, messages: [{ role: "user", content: prompt }] },
      { signal: AbortSignal.any([signal, AbortSignal.timeout(LIMIT)]) },
    );
    for await (const e of stream) if (e.type === "content_block_delta" && e.delta.type === "text_delta") yield e.delta.text;
    checkStop(await stream.finalMessage());
  } catch (e) {
    throw apiProblem(e);
  }
}

/** The pictures in `folder`, each after its file name, then the request. There is no Read tool here. */
async function lookApi(rules: string, prompt: string, folder: string, signal: AbortSignal, key: string): Promise<string> {
  const files = (await readdir(folder)).filter((f) => f.endsWith(".jpg")).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const content: BetaContentBlockParam[] = [];
  for (const file of files) {
    content.push({ type: "text", text: `Sheet ${file}:` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: (await readFile(path.join(folder, file))).toString("base64") } });
  }
  const READ = "Read every sheet with the Read tool before answering.";
  const SEE = "Every sheet is attached above, after its file name. Look at each one before answering.";
  content.push({ type: "text", text: prompt.includes(READ) ? prompt.replace(READ, SEE) : `${SEE}\n\n${prompt}` });
  try {
    const answer = await clientFor(key).beta.messages.stream(
      { ...common(), output_config: { effort: "medium" }, system: rules, messages: [{ role: "user", content }] },
      { signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]) },
    ).finalMessage();
    checkStop(answer);
    return answer.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  } catch (e) {
    throw apiProblem(e);
  }
}

function checkStop(answer: BetaMessage) {
  if (answer.stop_reason === "refusal") throw new Error("Claude declined to answer this.");
  if (answer.stop_reason === "max_tokens") throw new Error("Claude's answer was too long and was cut off. Try again.");
}

/** Plain words for what went wrong. Never repeats the key. */
function apiProblem(e: unknown): Error {
  if (e instanceof Anthropic.AuthenticationError) return new Error("That API key was not accepted. Check it under API key in the side panel.");
  if (e instanceof Anthropic.PermissionDeniedError) return new Error("That API key may not use this model. Check its workspace in the Claude Console.");
  if (e instanceof Anthropic.RateLimitError) return new Error("That API key has reached its rate limit. Try again in a minute.");
  if (e instanceof Anthropic.BadRequestError && /credit|billing|balance/i.test(e.message)) return new Error("That API key's account is out of credit. Add credit in the Claude Console.");
  if (e instanceof Anthropic.APIUserAbortError) return Object.assign(new Error("Stopped."), { name: "AbortError" });
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new Error("Claude took too long to answer.");
  if (e instanceof Anthropic.APIConnectionError) return new Error("The Claude API could not be reached.");
  if (e instanceof Anthropic.APIError) return new Error(`The Claude API answered with an error (${e.status ?? "no status"}). Try again.`);
  return e instanceof Error ? e : new Error("Claude could not answer.");
}
