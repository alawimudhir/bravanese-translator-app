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

## Run it

```bash
npm install
npm run web          # dev server, opens in the browser
npm test             # lesson builder, grading, streak and review rules
npm run typecheck
```

To build the static site run `npx expo export --platform web`. That writes `dist/`,
and you can upload it to any static host (Netlify, Vercel, Cloudflare Pages,
GitHub Pages). For hosts that serve deep links like `/lesson/family-1` directly,
copy `dist/index.html` to `dist/404.html` or set up a single-page-app fallback.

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
```

## Source and credit

Words, glosses and example sentences come from C. W. Kisseberth et al.,
*Chimiini Lexicon and Chrestomathy* (2016). Confirm the authors' terms before
publishing the app publicly.
