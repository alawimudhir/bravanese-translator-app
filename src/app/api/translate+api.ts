import Anthropic from '@anthropic-ai/sdk';
import dictionary from '../../data/dictionary.json';
import examples from '../../data/examples.json';
import { AI_SCHEMA, buildUserPrompt, SYSTEM_PROMPT, type AiResult } from '../../lib/ai-prompt';
import { buildIndex, gatherContext, type Direction, type Entry, type Example } from '../../lib/translate';

const MAX_CHARS = 600;
const index = buildIndex(dictionary as Entry[], examples as Example[]);
let client: Anthropic | null = null;

/**
 * POST /api/translate  { text, dir: "en-cm" | "cm-en" }
 * Translates with Claude, grounded in the dictionary entries and lexicon example
 * sentences that match the text. Needs ANTHROPIC_API_KEY on the server.
 */
export async function POST(request: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: 'The AI translator is not set up on this server yet (ANTHROPIC_API_KEY is missing).' }, { status: 503 });
  }
  let body: { text?: unknown; dir?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Send JSON: { "text": "...", "dir": "en-cm" }' }, { status: 400 });
  }
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const dir: Direction = body.dir === 'cm-en' ? 'cm-en' : 'en-cm';
  if (!text) return Response.json({ error: 'Type something to translate.' }, { status: 400 });
  if (text.length > MAX_CHARS) return Response.json({ error: `Keep it under ${MAX_CHARS} characters.` }, { status: 400 });

  const context = gatherContext(index, text, dir);
  client ??= new Anthropic();
  try {
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: AI_SCHEMA } },
      system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: buildUserPrompt(text, dir, context.entries, context.examples) }],
    });
    if (response.stop_reason === 'refusal') {
      return Response.json({ error: 'The AI declined to translate this text.' }, { status: 422 });
    }
    const out = response.content.find((b) => b.type === 'text');
    if (!out || out.type !== 'text') throw new Error('No text in the response');
    const result = JSON.parse(out.text) as AiResult;
    return Response.json({ result, sources: { entries: context.entries.slice(0, 12), examples: context.examples.slice(0, 6) } });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      return Response.json({ error: 'Too many translations right now. Try again in a minute.' }, { status: 429 });
    }
    if (err instanceof Anthropic.AuthenticationError) {
      return Response.json({ error: 'The server’s Claude API key was rejected.' }, { status: 502 });
    }
    if (err instanceof Anthropic.APIError) {
      return Response.json({ error: `The AI service returned an error (${err.status ?? 'network'}).` }, { status: 502 });
    }
    return Response.json({ error: 'The AI translation could not be read. Try again.' }, { status: 502 });
  }
}
