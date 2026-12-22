import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius } from '../../src/lib/theme';
import { findExamples, translateWords, type Chunk, type Direction, type Example, type Index, type Match } from '../../src/lib/translate';
import type { Translation } from './lib/engine';
import { hasModel, loadIndex, loadTranslator, prepareExamples } from './lib/load';

type Result = {
  dir: Direction;
  translation: Translation | null;
  error: string | null;
  /** The technical reason, so a problem can be reported */
  detail?: string;
  chunks: Chunk[];
  examples: Example[] | null;
};

const NAMES = { en: 'English', cm: 'Chimini' };
const HOW: Partial<Record<Match['how'], string>> = {
  stem: 'from the word’s root',
  close: 'similar spelling',
  plural: 'plural form',
};
const TRY: Record<Direction, string[]> = {
  'en-cm': ['My child is at home.', 'I like chocolate', 'thank you'],
  'cm-en': ['Mbwa mnumiiló', 'Mi hupeenda chakulaata', 'nuumba'],
};

export function TranslatorScreen() {
  const [index, setIndex] = useState<Index | null>(null);
  const [dir, setDir] = useState<Direction>('en-cm');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [copied, setCopied] = useState(false);
  const request = useRef(0);

  useEffect(() => {
    loadIndex().then((ix) => {
      setIndex(ix);
      void prepareExamples(ix);
    });
  }, []);

  // Open the model for the chosen direction early, so the first translation is quick.
  // A failure is reported when the user translates.
  useEffect(() => {
    if (hasModel(dir)) loadTranslator(dir).catch(() => {});
  }, [dir]);

  const [from, to] = dir === 'en-cm' ? [NAMES.en, NAMES.cm] : [NAMES.cm, NAMES.en];

  async function translate(input = text, direction = dir) {
    const t = input.trim();
    if (!t || !index) return;
    Keyboard.dismiss();
    const id = ++request.current;
    const stale = () => request.current !== id;
    const update = (part: Partial<Result>) => {
      if (!stale()) setResult((r) => (r ? { ...r, ...part } : r));
    };
    setCopied(false);
    setBusy(true);
    setResult({ dir: direction, translation: null, error: null, chunks: translateWords(index, t, direction), examples: null });
    if (hasModel(direction)) {
      try {
        const translator = await loadTranslator(direction);
        update({ translation: await translator.translate(t, stale) });
      } catch (err) {
        console.warn(err);
        update({
          error: 'This could not be translated. The dictionary results are below.',
          detail: err instanceof Error ? err.message : String(err),
        });
      }
    } else {
      update({ error: 'Sentence translation is not included in this build. The dictionary results are below.' });
    }
    if (stale()) return;
    setBusy(false);
    await prepareExamples(index);
    if (!stale()) update({ examples: findExamples(index, t, direction, 5) });
  }

  function swap() {
    const next = dir === 'en-cm' ? 'cm-en' : 'en-cm';
    const carry = result?.dir === dir ? result.translation?.text : undefined;
    request.current++;
    setBusy(false);
    setDir(next);
    setResult(null);
    if (carry) setText(carry);
  }

  function clear() {
    request.current++;
    setBusy(false);
    setText('');
    setResult(null);
  }

  async function copy(value: string) {
    await Clipboard.setStringAsync(value);
    setCopied(true);
  }

  const ready = index !== null;
  const translation = result?.translation;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
      >
        <Text style={styles.title} accessibilityRole="header">
          Chimini Translator
        </Text>

        <View style={styles.languages}>
          <Text style={styles.language}>{from}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Swap languages" onPress={swap} hitSlop={8} style={styles.swap}>
            <Text style={styles.swapText}>⇄</Text>
          </Pressable>
          <Text style={styles.language}>{to}</Text>
        </View>

        <View style={styles.inputBox}>
          <TextInput
            testID="input"
            accessibilityLabel={`${from} text`}
            value={text}
            onChangeText={setText}
            placeholder={`Type ${from}`}
            placeholderTextColor={colors.muted}
            multiline
            style={styles.input}
            autoCapitalize={dir === 'en-cm' ? 'sentences' : 'none'}
            autoCorrect={dir === 'en-cm'}
            spellCheck={dir === 'en-cm'}
            onSubmitEditing={() => translate()}
            submitBehavior="blurAndSubmit"
            returnKeyType="go"
            maxLength={600}
          />
          {text ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Clear text" onPress={clear} hitSlop={12} style={styles.clear}>
              <Text style={styles.clearText}>✕</Text>
            </Pressable>
          ) : null}
        </View>

        <Pressable
          testID="translate"
          accessibilityRole="button"
          accessibilityState={{ disabled: !ready || !text.trim(), busy }}
          disabled={!ready || !text.trim()}
          onPress={() => translate()}
          style={({ pressed }) => [styles.button, (!ready || !text.trim()) && styles.buttonOff, pressed && styles.pressed]}
        >
          <Text style={[styles.buttonText, (!ready || !text.trim()) && { color: colors.muted }]}>
            {ready ? 'Translate' : 'Opening dictionary…'}
          </Text>
        </Pressable>

        {result ? (
          <>
            <View style={[styles.card, styles.answer]}>
              {translation ? (
                <>
                  <Text testID="translation" style={styles.translation} selectable>
                    {translation.text}
                  </Text>
                  {translation.alternatives.length ? (
                    <Text style={styles.also} selectable>
                      Also: {translation.alternatives.join(' · ')}
                    </Text>
                  ) : null}
                  <View style={styles.answerFoot}>
                    <Text style={styles.note}>
                      {translation.source === 'dictionary' ? 'From the dictionary' : 'Automatic translation. It can be wrong.'}
                    </Text>
                    <Pressable accessibilityRole="button" onPress={() => copy(translation.text)} hitSlop={10}>
                      <Text style={styles.copy}>{copied ? 'Copied' : 'Copy'}</Text>
                    </Pressable>
                  </View>
                </>
              ) : result.error ? (
                <>
                  <Text style={styles.answerMessage}>{result.error}</Text>
                  {result.detail ? (
                    <Text testID="error-detail" style={styles.also} selectable numberOfLines={8}>
                      {result.detail}
                    </Text>
                  ) : null}
                </>
              ) : (
                <View style={styles.busy}>
                  <ActivityIndicator color="#fff" />
                  <Text style={styles.answerMessage}>Translating…</Text>
                </View>
              )}
            </View>

            <Section title="Word by word">
              {result.chunks.map((c, i) => (
                <Word key={i} chunk={c} dir={result.dir} />
              ))}
            </Section>

            {result.examples?.length ? (
              <Section title="Example sentences">
                {result.examples.map(([cm, en], i) => (
                  <View key={i} style={styles.item}>
                    <Text style={styles.word} selectable>
                      {cm}
                    </Text>
                    <Text style={styles.muted}>{en}</Text>
                  </View>
                ))}
              </Section>
            ) : null}
          </>
        ) : (
          <>
            <View style={styles.tryRow}>
              {TRY[dir].map((t) => (
                <Pressable
                  key={t}
                  accessibilityRole="button"
                  disabled={!ready}
                  onPress={() => {
                    setText(t);
                    void translate(t);
                  }}
                  style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
                >
                  <Text style={styles.chipText}>{t}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.footer}>
              Works without internet, and nothing you type leaves your phone. Words and example sentences come from the community word
              list and Charles Kisseberth’s Chimiini Lexicon (2019).
            </Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.section} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

function Word({ chunk, dir }: { chunk: Chunk; dir: Direction }) {
  return (
    <View style={styles.item}>
      <Text style={[styles.word, chunk.skipped && { color: colors.muted }]}>{chunk.text}</Text>
      {chunk.skipped ? (
        <Text style={styles.muted}>Usually not a separate word in Chimini</Text>
      ) : chunk.matches.length ? (
        chunk.matches.map(({ entry, how }, i) => (
          <Text key={i} style={styles.match} selectable>
            <Text style={styles.matchMain}>{dir === 'en-cm' ? entry.cm : entry.en}</Text>
            <Text style={styles.muted}>
              {'  '}
              {[dir === 'en-cm' ? entry.en : entry.cm, entry.pl && `plural ${entry.pl}`, HOW[how]].filter(Boolean).join(' · ')}
            </Text>
          </Text>
        ))
      ) : (
        <Text style={styles.muted}>Not in the dictionary</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 48, gap: 14, width: '100%', maxWidth: 640, alignSelf: 'center' },
  title: { fontSize: 28, fontWeight: '800', color: colors.ink },
  languages: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  language: { flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '700', color: colors.ink },
  swap: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  swapText: { fontSize: 22, fontWeight: '800', color: colors.sea },
  inputBox: { backgroundColor: colors.card, borderRadius: radius, borderWidth: 1, borderColor: colors.line },
  input: { minHeight: 110, padding: 16, paddingTop: 14, paddingRight: 44, fontSize: 20, lineHeight: 27, color: colors.ink, textAlignVertical: 'top' },
  clear: { position: 'absolute', top: 14, right: 14 },
  clearText: { fontSize: 17, color: colors.muted },
  button: { backgroundColor: colors.sea, borderRadius: radius, paddingVertical: 16, alignItems: 'center' },
  buttonOff: { backgroundColor: colors.line },
  buttonText: { fontSize: 18, fontWeight: '700', color: '#fff' },
  pressed: { opacity: 0.75 },
  card: { backgroundColor: colors.card, borderRadius: radius, borderWidth: 1, borderColor: colors.line, padding: 16 },
  answer: { backgroundColor: colors.seaDark, borderColor: colors.seaDark },
  translation: { fontSize: 26, lineHeight: 34, fontWeight: '700', color: '#fff' },
  also: { fontSize: 16, lineHeight: 22, color: '#D5EBED', marginTop: 8 },
  answerFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 14 },
  note: { flex: 1, fontSize: 13, color: '#D5EBED' },
  copy: { fontSize: 16, fontWeight: '700', color: '#fff' },
  answerMessage: { fontSize: 16, lineHeight: 22, color: '#fff' },
  busy: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  section: { fontSize: 18, fontWeight: '700', color: colors.ink, marginBottom: 8 },
  item: { paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.locked },
  word: { fontSize: 17, lineHeight: 23, fontWeight: '700', color: colors.sea },
  match: { fontSize: 16, lineHeight: 23, color: colors.ink },
  matchMain: { fontWeight: '600' },
  muted: { fontSize: 15, lineHeight: 21, color: colors.muted },
  tryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { backgroundColor: colors.card, borderRadius: 20, borderWidth: 1, borderColor: colors.line, paddingVertical: 10, paddingHorizontal: 14 },
  chipText: { fontSize: 16, color: colors.sea },
  footer: { fontSize: 14, lineHeight: 20, color: colors.muted },
});
