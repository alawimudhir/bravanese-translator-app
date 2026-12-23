# Chimini

A Duolingo-style web app for learning Chimini (Chimiini, Bravanese), built on the
dictionary data in [bravanese-translator](https://github.com/abduln611/bravanese-translator).

It's an Expo app. It runs as a website today and can be built as an iPhone and
Android app later from the same code.

## What's in it

- 5 units and 11 lessons: greetings, family, numbers, food and drink, at home.
  That's 45 words and 10 example sentences, all taken from the dictionary.
  Lessons only use words you have already been taught: answer options come from
  this and earlier lessons, and an example sentence is used only if every word
  in it has been taught.
- Exercise types: new word cards, pick the meaning, choose the Chimini word,
  match pairs, pick the reply to a greeting, pick the plural, sentence meaning,
  build a sentence from tiles, and type the word. Typed answers ignore accents,
  and one typo in a longer word still counts.
- Hearts (5 per lesson), XP, a daily streak, and a "Practise weak words" lesson
  that brings back the words you missed or haven't seen in a while.
- Progress is saved in the browser. There are no accounts yet.

## iPhone translator

The translator is also a separate iPhone app that works offline: see
[`translator-ios/`](translator-ios/README.md).

## Run it

```bash
npm install
npm run web          # dev server, opens in the browser
npm test             # lesson builder, grading, streak and review rules
npm run typecheck
```

To build the site run `npx expo export --platform web`. That writes
`dist/client` (the pages) and `dist/server` (the AI translator's API route).
`dist/client` alone still works on any static host (Netlify, Vercel, Cloudflare
Pages, GitHub Pages): lessons and the offline dictionary work, and the AI
translation shows a "not set up" note. For the AI part, deploy to a host that
runs Expo Router API routes, such as Expo Hosting (`npx eas-cli@latest deploy`),
and set `ANTHROPIC_API_KEY` as a server environment variable there.

## Translator

The Translator screen (button at the top of the home page) translates English ⇄
Chimini in two layers:

1. **Offline dictionary.** Word-by-word lookup across 9,764 entries and a search
   of 34,056 example sentences. It matches set phrases ("thank you"), English
   plurals and verb forms, Chimini plurals (waana → mwaana), the locative -ni,
   common prefixes and endings, and both spellings (the word list's `Ntratru`,
   `Mbiŕi`, `muntru` and Kisseberth's `tatu`, `mbili`, `muuntʰu`).
2. **AI translation** (`src/app/api/translate+api.ts`). For each request the
   server picks the matching dictionary entries and up to 30 example sentences,
   adds the grammar notes in `src/lib/grammar.ts`, and asks Claude
   (`claude-opus-5-5`) for a translation. It can translate words and sentences
   the sources don't cover directly by following the patterns in the examples,
   and it marks each piece as dictionary, example or inferred, with a
   confidence level. The API key stays on the server.

To try the AI part locally:

```bash
ANTHROPIC_API_KEY=sk-ant-... npm run web
```

The data is built from two sources:

```
content/sources/chimini-dictionary.json   community word list (English → Chimini)
content/build_dictionary.py               merges it with the 2019 Kisseberth lexicon PDF
src/data/dictionary.json, examples.json   the output the translator loads
```

```bash
python3 content/build_dictionary.py --pdf path/to/Kisseberth-Chimiini-Lexicon-2019.pdf
```

The PDF parser is heuristic, so some glosses and example pairs are cut or
merged wrongly. A speaker should spot-check them, and the AI's "inferred" parts.

## Course content

The course is generated, not hand-typed:

```
content/seed.json         which dictionary words go in which lesson, with short learner glosses and unit tips
content/build_course.py   checks words against the lexicon and picks short, clean example sentences
content/review.csv        every picked sentence; set status to "drop" or fill english_fix to correct it
src/data/course.json      the output the app loads
```

To rebuild after editing the seed or the review sheet, clone bravanese-translator
next to this repo and run:

```bash
npm run content      # = python3 content/build_course.py --data ../bravanese-translator
```

To add a lesson, add an entry to `seed.json` using the exact `headword_original`
from `lexicon.json`. The script stops with an error if a headword isn't found.

**Please review before sharing widely.** The dictionary data was extracted
automatically from a PDF. The script filters out broken rows, but a Chimini
speaker should check `review.csv` and the glosses in `seed.json`.

## Code layout

```
src/app/index.tsx            lesson path (home)
src/app/lesson/[id].tsx      lesson player; "practice" is the review lesson
src/components/              exercise screens and shared UI
src/lib/exercises.ts         turns a lesson into a list of exercises
src/lib/grade.ts, answer.ts  checking answers
src/lib/progress-core.ts     XP, streak and spaced-review rules
src/lib/progress.tsx         saves progress on the device
src/app/translate.tsx        translator screen
src/app/api/translate+api.ts AI translation endpoint (server)
src/lib/translate.ts         dictionary lookup, word-by-word and example search
src/lib/grammar.ts, ai-prompt.ts  what the AI is told
```

## Source and credit

Words, glosses and example sentences come from C. W. Kisseberth et al.,
*Chimiini Lexicon and Chrestomathy* (2016). The translator also uses Charles
W. Kisseberth, *Contributions to the Description of Chimiini #1: Chimiini Lexicon
and Chrestomathy* (draft of 12-25-2019) and the community Chimini word list. Confirm the authors' terms before
publishing the app publicly.
