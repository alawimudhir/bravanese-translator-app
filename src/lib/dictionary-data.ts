import type { AiResult } from './ai-prompt';
import { buildIndex, type Entry, type Example, type Index } from './translate';

let loading: Promise<Index> | null = null;

/** Loads the 4 MB dictionary and example sentences only when the translator opens. */
export function loadIndex(): Promise<Index> {
  loading ??= Promise.all([import('../data/dictionary.json'), import('../data/examples.json')]).then(([d, x]) =>
    buildIndex((d.default ?? d) as Entry[], (x.default ?? x) as Example[]),
  );
  return loading;
}

export type AiResponse = { result: AiResult; sources: { entries: Entry[]; examples: Example[] } };

export async function translateWithAi(text: string, dir: 'en-cm' | 'cm-en', signal?: AbortSignal): Promise<AiResponse> {
  let res: Response;
  try {
    res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, dir }),
      signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new Error('Could not reach the AI translator. Check your connection.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.result) throw new Error(data?.error ?? `The AI translator is unavailable (${res.status}).`);
  return data as AiResponse;
}
