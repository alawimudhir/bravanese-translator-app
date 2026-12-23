# Chimini Translator for iPhone

An iPhone and iPad app that translates between English and Chimini without internet.
It is only the translator; the learning course stays in the web app one folder up.

- **Sentences** are translated on the phone by the two trained models from `ml/translator`.
- **Words and short phrases** the dictionary has are answered from the dictionary.
- Under each translation: every word looked up, and real example sentences from the lexicon.

## Put it on your iPhone

You need a Mac with [Xcode](https://apps.apple.com/app/xcode/id497799835) 26.4 or later and
[Node.js](https://nodejs.org) 22.13 or later, and an iPhone on iOS 16.4 or later. A free Apple ID is enough.

1. Add the model files (they are too big for git). Skip this if `assets/model/` already has
   them, as in the `chimini-translator-iphone-app.zip` download. Either unzip `chimini-iphone-model.zip`
   into `assets/model/`, or make them from the exported models:

   ```bash
   pip install onnx sentencepiece numpy
   python scripts/prepare_model.py --en-cm path/to/en-cm-onnx --cm-en path/to/cm-en-onnx
   ```

2. Create the Xcode project:

   ```bash
   npm install
   npx expo prebuild --platform ios
   open ios/*.xcworkspace
   ```

3. In Xcode, select the project, open **Signing & Capabilities** and choose your Apple ID
   under **Team**. This is only needed once.
4. Connect the iPhone with a cable, turn on **Settings > Privacy & Security > Developer
   Mode** on it, and run `npm run iphone`.
5. The first time, allow the app on the phone under **Settings > General > VPN & Device
   Management**.

With a free Apple ID the app stops opening after 7 days; run `npm run iphone` again to
renew it. TestFlight and the App Store need a paid Apple Developer account.

To try it without a phone, `npm run ios` opens it in the iPhone simulator.
It can't run in Expo Go, because the models need native code.

## How it works

```
src/TranslatorScreen.tsx   the screen
src/lib/load.ts            opens the bundled models and dictionary
src/lib/tokenizer.ts       SentencePiece tokenizer
src/lib/beam.ts            runs the model, one word piece at a time (ONNX Runtime)
src/lib/engine.ts          dictionary-backed translation, a port of ml/translator/translate.py
scripts/prepare_model.py   shrinks the exported models for the phone
../src/lib/translate.ts    dictionary search, shared with the web app
```

`prepare_model.py` cuts the two models from 212 MB to 157 MB without changing the trained
weights. On the 1,000 held-out test sentences (beam 4, no dictionary help) this code scores
the same as the original models:

| | English → Chimini | Chimini → English |
|---|---|---|
| Original export | chrF++ 47.5, BLEU 16.8 | chrF++ 47.2, BLEU 28.5 |
| This app's code | chrF++ 47.7, BLEU 16.9 | chrF++ 47.1, BLEU 28.5 |

Two fixes for the packages underneath, both safe to drop once upstream catches up:

- `plugins/onnxruntime-c` takes ONNX Runtime from Microsoft's NuGet package, because the
  usual CocoaPods download has a [broken certificate](https://github.com/microsoft/onnxruntime/issues/34408).
- `patches/` makes `onnxruntime-react-native` 1.24.3 build with React Native 0.88.

## Checks

`npm run lint`, `npm run typecheck` and `npm test`. On pull requests, GitHub also builds the
app and translates with it on an iPhone simulator (`ci/smoke.yaml`). The trained models are
not in git, so that run uses the public Swahili models they started from.
