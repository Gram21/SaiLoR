// [impl->req~llm-350~1]
// [impl->req~llm-600~1]
// [impl->req~llm-721~1]
import type { ResolvedDef } from '../model/schema'
import type { Paper } from '../model/project'
import type { FieldTarget } from './fields'
import type { Delivery } from './prompt'
import { buildAgentSystemPrompt } from './prompt'
import type { PromptOverrides } from '../model/promptOverrides'
import type {
  LlmConfig,
  LlmHttpRequest,
  LlmHttpResponse,
  LlmAnswer,
  Suggestion,
  JudgeVerdict,
  WebFetchResult,
} from './types'
import { PROVIDERS, extractError, type PaperPart } from './providers'
import { buildChatRequest, parseChatResponse, type ChatMessage, type ChatResponse, type ToolCall, type ToolDef } from './chat'
import { INPUT_TRUNCATED_MESSAGE } from './ollama'
import { abortError } from './retry'
import { AGENT_TOOLS, executeTool, parseSubmitArgs, type SubmitPayload } from './tools'
import { checkSubmission, type CheckFailure } from './verify'
import {
  buildJudgeSystemPrompt,
  buildJudgeUserMessage,
  parseJudgeReply,
  type JudgeProposal,
} from './judge'
import { parseAnswer, parseSchemaRemarks } from './parse'

/**
 * Agent mode's orchestration loop: a tool-using agent proposes values, a
 * separate judge critiques them, the agent reads the critique and redoes what
 * needs redoing, repeated until the judge accepts everything (or budgets run
 * out). See docs/requirements/llm-annotation.md REQ-LLM-330..370.
 */

const DEFAULT_MAX_ROUNDS = 3
const DEFAULT_MAX_TOOL_CALLS_PER_ROUND = 12

export interface AgentDeps {
  callLlm(req: LlmHttpRequest, signal?: AbortSignal): Promise<LlmHttpResponse>
  fetchWeb(url: string, signal?: AbortSignal): Promise<WebFetchResult>
}

export interface AgentEvent {
  round: number
  kind: 'tool' | 'submit' | 'check' | 'judge' | 'revise' | 'done'
  message: string
}

export interface AgentInput {
  config: LlmConfig
  // [impl->req~llm-480~1]
  /** Target the judge runs on; defaults to the agent's own `config`. */
  judgeConfig?: LlmConfig
  schema: ResolvedDef[]
  targets: FieldTarget[]
  paper: Paper
  paperText: string
  delivery: Delivery
  pdfBase64?: string
  pdfFilename?: string
  maxRounds?: number
  maxToolCallsPerRound?: number
  signal?: AbortSignal
  onEvent?: (e: AgentEvent) => void
  // [impl->req~llm-450~1]
  /** Pre-built few-shot block (see fewshot.ts). Goes into the agent's own
   *  system prompt only — the judge must not see the reviewer's examples. */
  examples?: string
  // [impl->req~llm-620~1]
  /** Enable the annotator provider's built-in web search (see `supportsWebSearch`); default off. */
  webSearch?: boolean
  // [impl->req~llm-792~1]
  promptOverrides?: PromptOverrides
}

export interface AgentResult {
  answer: LlmAnswer
  rounds: number
  // [impl->req~llm-370~1]
  /** Combined agent+judge totals — see `judgeUsage` for the judge-call share
   *  alone, used to price the two targets separately when they differ. */
  /** `webSearches` is always set by `runAgent`; optional so hand-built results stay valid. */
  usage: { inputTokens: number; outputTokens: number; calls: number; webSearches?: number }
  judgeUsage: { inputTokens: number; outputTokens: number; calls: number }
  log: AgentEvent[]
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError()
}

function parseResponseJson(provider: LlmConfig['provider'], body: string): unknown {
  try {
    return JSON.parse(body)
  } catch {
    const label = PROVIDERS[provider]?.label ?? provider
    const preview = body.trim().replace(/\s+/g, ' ').slice(0, 120)
    throw new Error(`${label}: invalid JSON in HTTP 200 response${preview ? ` — ${preview}` : ''}`)
  }
}

function fieldSignature(f: { value: unknown; evidence: string; source?: string }): string {
  return JSON.stringify([f.value, f.evidence, f.source ?? null])
}

function sameSubmission(a: SubmitPayload, b: SubmitPayload): boolean {
  const sortedFields = (p: SubmitPayload) => [...p.fields].sort((x, y) => x.path.localeCompare(y.path))
  const sortedSkipped = (p: SubmitPayload) => [...p.skipped].sort((x, y) => x.path.localeCompare(y.path))
  const fa = sortedFields(a)
  const fb = sortedFields(b)
  if (fa.length !== fb.length) return false
  for (let i = 0; i < fa.length; i++) {
    if (fa[i].path !== fb[i].path || fieldSignature(fa[i]) !== fieldSignature(fb[i])) return false
  }
  const sa = sortedSkipped(a)
  const sb = sortedSkipped(b)
  if (sa.length !== sb.length) return false
  for (let i = 0; i < sa.length; i++) {
    if (sa[i].path !== sb[i].path || sa[i].reason !== sb[i].reason) return false
  }
  return true
}

function describeToolCall(call: ToolCall): string {
  const a = (call.args ?? {}) as Record<string, unknown>
  switch (call.name) {
    case 'search_paper':
      return `Searching the paper for "${String(a.query ?? '')}"`
    case 'read_pages':
      return `Reading pages ${String(a.from ?? '?')}-${String(a.to ?? '?')}`
    case 'scholarly_search':
      return `Searching OpenAlex for "${String(a.query ?? '')}"`
    case 'lookup_doi':
      return `Looking up DOI ${String(a.doi ?? '')}`
    case 'fetch_url':
      return `Fetching ${String(a.url ?? '')}`
    default:
      return `Calling ${call.name}`
  }
}

interface UsageTotals {
  inputTokens: number
  outputTokens: number
  calls: number
}

/** Shared LLM invocation for both agent turns and judge rounds: builds the
 *  request, enforces HTTP/JSON/truncation checks, and accounts token usage. */
async function invokeChat(
  cfg: LlmConfig,
  system: string,
  messages: ChatMessage[],
  tools: ToolDef[],
  opts: { paper?: PaperPart; webSearch?: boolean },
  deps: AgentDeps,
  usage: UsageTotals,
  signal?: AbortSignal,
  extraUsage?: UsageTotals,
): Promise<ChatResponse> {
  const req = buildChatRequest(cfg, system, messages, tools, opts)
  const res = await deps.callLlm(req, signal)
  if (!res.ok) throw new Error(extractError(cfg.provider, res.status, res.body))
  const json = parseResponseJson(cfg.provider, res.body)
  const parsed = parseChatResponse(cfg.provider, json, req)
  if (parsed.inputTruncated) throw new Error(INPUT_TRUNCATED_MESSAGE)
  usage.inputTokens += parsed.usage.inputTokens
  usage.outputTokens += parsed.usage.outputTokens
  usage.calls++
  if (extraUsage) {
    extraUsage.inputTokens += parsed.usage.inputTokens
    extraUsage.outputTokens += parsed.usage.outputTokens
    extraUsage.calls++
  }
  return parsed
}

interface AgentLoopContext {
  input: AgentInput
  deps: AgentDeps
  judgeConfig: LlmConfig
  paperPart: PaperPart
  textAvailable: boolean
  system: string
  maxToolCallsPerRound: number
  messages: ChatMessage[]
  usage: { inputTokens: number; outputTokens: number; calls: number; webSearches: number }
  judgeUsage: UsageTotals
  fetchedUrls: Set<string>
  searchResultUrls: Set<string>
  fetchedExcerpts: Map<string, string>
  verdictByPath: Map<string, JudgeVerdict>
  signatureByPath: Map<string, string>
  emit: (e: AgentEvent) => void
}

async function runToolCall(ctx: AgentLoopContext, call: ToolCall, round: number): Promise<string> {
  ctx.emit({ round, kind: 'tool', message: describeToolCall(call) })
  const result = await executeTool(
    call.name,
    call.args,
    {
      paperText: ctx.input.paperText,
      textAvailable: ctx.textAvailable,
      fetchWeb: (url, sig) => ctx.deps.fetchWeb(url, sig),
    },
    ctx.input.signal,
  )
  if (call.name === 'fetch_url') {
    const args = (call.args ?? {}) as Record<string, unknown>
    const url = typeof args.url === 'string' ? args.url.trim() : ''
    if (url && result.startsWith('Fetched ')) {
      ctx.fetchedUrls.add(url)
      ctx.fetchedExcerpts.set(url, result)
    }
  }
  return result
}

/** One round: run the tool-using agent until it calls `submit_annotations`. */
async function runAgentTurn(
  ctx: AgentLoopContext,
  round: number,
  prevSubmission: SubmitPayload | null,
): Promise<SubmitPayload> {
  let toolCallsUsed = 0
  // Slack beyond the tool-call cap for the forced-submit reminder round-trips.
  const maxIterations = ctx.maxToolCallsPerRound + 4

  for (let iter = 0; iter < maxIterations; iter++) {
    throwIfAborted(ctx.input.signal)
    const parsed = await invokeChat(
      ctx.input.config,
      ctx.system,
      ctx.messages,
      AGENT_TOOLS,
      { paper: ctx.paperPart, webSearch: ctx.input.webSearch },
      ctx.deps,
      ctx.usage,
      ctx.input.signal,
    )
    if (parsed.webSearches > 0) {
      ctx.usage.webSearches += parsed.webSearches
      ctx.emit({ round, kind: 'tool', message: 'Searching the web…' })
    }
    for (const c of parsed.citations) ctx.searchResultUrls.add(c.url)

    // Server-tool loop paused: replay the turn verbatim (incl. encrypted
    // search content) so the provider continues it; costs an iteration.
    if (parsed.paused && parsed.toolCalls.length === 0) {
      ctx.messages.push({ role: 'assistant', content: parsed.text || undefined, raw: parsed.raw })
      continue
    }

    if (parsed.toolCalls.length === 0) {
      // Plain-text fallback: the model answered directly instead of using
      // submit_annotations. Accept it if it parses as the prompt-mode JSON shape.
      if (parsed.text.trim()) {
        const answer = parseAnswer(ctx.input.schema, parsed.text)
        if (answer.fields.length > 0 || answer.skipped.length > 0) {
          return {
            fields: answer.fields.map((f) => ({
              path: f.path,
              value: f.value,
              evidence: f.evidence,
              source: 'paper',
              confidence: f.confidence ?? undefined,
            })),
            skipped: answer.skipped,
            schemaRemarks: answer.schemaRemarks,
          }
        }
      }
      // Providers reject an empty assistant turn; replay `raw` only when it has blocks.
      const r = parsed.raw as { content?: unknown; tool_calls?: unknown } | unknown[] | undefined
      const emptyRaw = Array.isArray(r) ? r.length === 0 : !!r && typeof r === 'object' && !r.content && !r.tool_calls
      ctx.messages.push({ role: 'assistant', content: parsed.text || '(empty reply)', raw: emptyRaw ? undefined : parsed.raw })
      ctx.messages.push({
        role: 'user',
        content: 'Call submit_annotations to finish this round — it is required.',
      })
      continue
    }

    ctx.messages.push({
      role: 'assistant',
      content: parsed.text || undefined,
      toolCalls: parsed.toolCalls,
      raw: parsed.raw,
    })

    const submitCall = parsed.toolCalls.find((c) => c.name === 'submit_annotations')
    const otherCalls = parsed.toolCalls.filter((c) => c.name !== 'submit_annotations')

    for (const call of otherCalls) {
      throwIfAborted(ctx.input.signal)
      toolCallsUsed++
      const result =
        toolCallsUsed > ctx.maxToolCallsPerRound
          ? 'Error: tool call budget exceeded for this round. Call submit_annotations now with what you have.'
          : await runToolCall(ctx, call, round)
      ctx.messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: result })
    }

    if (submitCall) {
      // Every tool call needs a result before the next turn, or a revision
      // round's request is rejected (Anthropic/OpenAI require the pairing).
      ctx.messages.push({ role: 'tool', toolCallId: submitCall.id, name: submitCall.name, content: 'Submission recorded.' })
      return parseSubmitArgs(submitCall.args)
    }

    if (toolCallsUsed >= ctx.maxToolCallsPerRound) {
      ctx.messages.push({
        role: 'user',
        content: 'Tool call budget for this round is used up. Call submit_annotations now with what you have.',
      })
    }
  }

  // Never submitted despite every nudge — proceed with nothing new rather than hang.
  return prevSubmission ?? { fields: [], skipped: [] }
}

/** Run the judge over new/changed proposals that passed deterministic checks. */
async function runJudgeRound(
  ctx: AgentLoopContext,
  answer: LlmAnswer,
  failedPaths: Set<string>,
  round: number,
  lastMissed: { path: string; feedback: string }[],
): Promise<{ path: string; feedback: string }[]> {
  const toJudge: JudgeProposal[] = []
  for (const s of answer.fields) {
    if (failedPaths.has(s.path)) continue
    const sig = fieldSignature(s)
    if (ctx.signatureByPath.get(s.path) === sig && ctx.verdictByPath.has(s.path)) continue
    toJudge.push({
      path: s.path,
      value: s.value,
      evidence: s.evidence,
      source: s.source,
      webExcerpt: s.source && ctx.fetchedExcerpts.has(s.source) ? ctx.fetchedExcerpts.get(s.source) : undefined,
      webUnverified: s.webUnverified,
    })
    ctx.signatureByPath.set(s.path, sig)
    // An old verdict must not survive a changed value; the judge has to rule again.
    ctx.verdictByPath.delete(s.path)
  }

  if (toJudge.length === 0 && round !== 1) return lastMissed

  throwIfAborted(ctx.input.signal)
  const judgeSystem = buildJudgeSystemPrompt(
    ctx.input.schema,
    ctx.input.targets,
    ctx.input.delivery,
    ctx.input.promptOverrides,
  )
  const judgeUser = buildJudgeUserMessage(toJudge)
  const jparsed = await invokeChat(
    ctx.judgeConfig,
    judgeSystem,
    [{ role: 'user', content: judgeUser }],
    [],
    { paper: ctx.paperPart },
    ctx.deps,
    ctx.usage,
    ctx.input.signal,
    ctx.judgeUsage,
  )
  const reply = parseJudgeReply(jparsed.text)
  for (const v of reply.verdicts) {
    ctx.verdictByPath.set(v.path, { verdict: v.verdict, feedback: v.feedback })
  }
  const accepted = reply.verdicts.filter((v) => v.verdict === 'accept').length
  ctx.emit({
    round,
    kind: 'judge',
    message: `Judge: ${accepted} accepted, ${reply.verdicts.length - accepted} to revise, ${reply.missed.length} missed field(s) noted.`,
  })
  return reply.missed
}

function buildRevisionFeedback(
  answer: LlmAnswer,
  failures: CheckFailure[],
  verdictByPath: Map<string, JudgeVerdict>,
  failedPaths: Set<string>,
  missed: { path: string; feedback: string }[],
): { count: number; content: string } {
  const feedbackLines: string[] = []
  for (const f of failures) feedbackLines.push(`- ${f.path}: ${f.reason}`)
  for (const [path, verdict] of verdictByPath) {
    if (verdict.verdict !== 'accept' && !failedPaths.has(path) && answer.fields.some((s) => s.path === path)) {
      feedbackLines.push(`- ${path}: [${verdict.verdict}] ${verdict.feedback}`)
    }
  }
  for (const m of missed) feedbackLines.push(`- ${m.path} (not yet answered): ${m.feedback}`)

  return {
    count: feedbackLines.length,
    content:
      'Review feedback on your last submission:\n' +
      feedbackLines.join('\n') +
      '\n\nFor each flagged field, either fix it (re-investigate with your tools), drop it ' +
      '(move it to "skipped" with a reason), or keep it unchanged and justify that in "notes" ' +
      '(evidence must stay a verbatim quote). ' +
      'Then call submit_annotations again with the COMPLETE updated set of fields and skipped fields.',
  }
}

export async function runAgent(input: AgentInput, deps: AgentDeps): Promise<AgentResult> {
  const {
    config,
    schema,
    targets,
    paper,
    paperText,
    delivery,
    signal,
    onEvent,
    maxRounds = DEFAULT_MAX_ROUNDS,
    maxToolCallsPerRound = DEFAULT_MAX_TOOL_CALLS_PER_ROUND,
  } = input

  const paperPart: PaperPart =
    delivery === 'pdf'
      ? { kind: 'pdf', base64: input.pdfBase64 ?? '', filename: input.pdfFilename ?? 'paper.pdf' }
      : { kind: 'text', text: paperText }
  if (delivery === 'pdf' && !input.pdfBase64) {
    throw new Error('Agent mode: PDF delivery requested but no PDF was provided.')
  }

  const authors = paper.authors.length > 0 ? paper.authors.join(', ') : 'unknown authors'
  const caption = `Paper: "${paper.title}" by ${authors}.\n\nExtract the annotations for the fields listed in the schema. Use your tools to search and read the paper, and end each round by calling submit_annotations.`

  const log: AgentEvent[] = []
  const ctx: AgentLoopContext = {
    input,
    deps,
    judgeConfig: input.judgeConfig ?? config,
    paperPart,
    textAvailable: delivery === 'text' ? paperText.trim().length > 0 : true,
    system: buildAgentSystemPrompt(schema, targets, delivery, input.examples, input.webSearch, input.promptOverrides),
    maxToolCallsPerRound,
    messages: [{ role: 'user', content: caption }],
    usage: { inputTokens: 0, outputTokens: 0, calls: 0, webSearches: 0 },
    judgeUsage: { inputTokens: 0, outputTokens: 0, calls: 0 },
    fetchedUrls: new Set<string>(),
    // [impl->req~llm-620~1]
    searchResultUrls: new Set<string>(),
    fetchedExcerpts: new Map<string, string>(),
    verdictByPath: new Map<string, JudgeVerdict>(),
    signatureByPath: new Map<string, string>(),
    emit: (e) => {
      log.push(e)
      onEvent?.(e)
    },
  }

  let prevSubmission: SubmitPayload | null = null
  let lastAnswer: LlmAnswer = { fields: [], skipped: [], rejected: [] }
  let lastFailures: CheckFailure[] = []
  let lastMissed: { path: string; feedback: string }[] = []
  let round = 0

  while (round < maxRounds) {
    round++
    throwIfAborted(signal)

    const submission = await runAgentTurn(ctx, round, prevSubmission)
    ctx.emit({
      round,
      kind: 'submit',
      message: `Submitted ${submission.fields.length} field(s), skipped ${submission.skipped.length}.`,
    })

    const { answer, failures } = checkSubmission(schema, submission, paperText, ctx.fetchedUrls, ctx.searchResultUrls)
    lastAnswer = answer
    lastFailures = failures
    ctx.emit({
      round,
      kind: 'check',
      message: failures.length
        ? `${failures.length} value(s) failed evidence/schema checks.`
        : 'All values passed evidence/schema checks.',
    })

    const failedPaths = new Set(failures.map((f) => f.path))
    for (const f of failures) ctx.verdictByPath.set(f.path, { verdict: 'revise', feedback: f.reason })

    const missed = await runJudgeRound(ctx, answer, failedPaths, round, lastMissed)
    lastMissed = missed

    const allAccepted = answer.fields.every((s) => ctx.verdictByPath.get(s.path)?.verdict === 'accept')
    if (allAccepted && failures.length === 0 && missed.length === 0) {
      ctx.emit({ round, kind: 'done', message: 'All fields accepted; nothing missed.' })
      prevSubmission = submission
      break
    }

    if (round >= maxRounds) {
      ctx.emit({ round, kind: 'done', message: 'Stopping: round budget reached.' })
      prevSubmission = submission
      break
    }

    if (prevSubmission && sameSubmission(prevSubmission, submission)) {
      ctx.emit({ round, kind: 'done', message: 'Stopping: the agent made no further changes.' })
      prevSubmission = submission
      break
    }

    prevSubmission = submission

    const feedback = buildRevisionFeedback(answer, failures, ctx.verdictByPath, failedPaths, missed)
    ctx.messages.push({ role: 'user', content: feedback.content })
    ctx.emit({ round, kind: 'revise', message: `Revising ${feedback.count} flagged field(s).` })
  }

  // Final answer: last submission, annotated with judge verdicts; fields that
  // failed the deterministic check in the final round are moved to rejected.
  const finalFields: Suggestion[] = []
  const finalRejected = [...lastAnswer.rejected]
  for (const s of lastAnswer.fields) {
    const failure = lastFailures.find((f) => f.path === s.path)
    if (failure) {
      finalRejected.push({ path: s.path, raw: s.value, reason: failure.reason })
      continue
    }
    finalFields.push({ ...s, judge: ctx.verdictByPath.get(s.path) })
  }

  // prevSubmission is the last round's submission on every exit path.
  const schemaRemarks = parseSchemaRemarks(schema, prevSubmission?.schemaRemarks)
  return {
    answer: {
      fields: finalFields,
      skipped: lastAnswer.skipped,
      rejected: finalRejected,
      ...(schemaRemarks.length > 0 ? { schemaRemarks } : {}),
    },
    rounds: round,
    usage: ctx.usage,
    judgeUsage: ctx.judgeUsage,
    log,
  }
}
