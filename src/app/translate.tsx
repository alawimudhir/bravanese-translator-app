import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Page } from '../components/Page';
import { Button, Card } from '../components/ui';
import { loadIndex, translateWithAi, type AiResponse } from '../lib/dictionary-data';
import { colors, radius } from '../lib/theme';
import { findExamples, translateWords, type Chunk, type Direction, type Example, type Index } from '../lib/translate';

type AiState = { status: 'idle' } | { status: 'loading' } | { status: 'done'; data: AiResponse } | { status: 'error'; message: string };

const SOURCE_LABEL = { d: 'word list', k: 'Kisseberth 2019' } as const;
const BASIS = {
  dictionary: { label: 'dictionary', color: colors.good },
  example: { label: 'example', color: colors.sea },
  inferred: { label: 'inferred', color: colors.sandDark },
} as const;

export default function Translator() {
  const [index, setIndex] = useState<Index | null>(null);
  const [dir, setDir] = useState<Direction>('en-cm');
  const [text, setText] = useState('');
  const [query, setQuery] = useState<{ text: string; dir: Direction } | null>(null);
  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [examples, setExamples] = useState<Example[]>([]);
  const [ai, setAi] = useState<AiState>({ status: 'idle' });
  const aborter = useRef<AbortController | null>(null);

  useEffect(() => {
    loadIndex().then(setIndex);
    return () => aborter.current?.abort();
  }, []);

  const from = dir === 'en-cm' ? 'English' : 'Chimini';
  const to = dir === 'en-cm' ? 'Chimini' : 'English';

  function translate() {
    const t = text.trim();
    if (!t || !index) return;
    setQuery({ text: t, dir });
    setChunks(translateWords(index, t, dir));
    setExamples(findExamples(index, t, dir, 6));
    aborter.current?.abort();
    const ctl = new AbortController();
    aborter.current = ctl;
    setAi({ status: 'loading' });
    translateWithAi(t, dir, ctl.signal)
      .then((data) => setAi({ status: 'done', data }))
      .catch((err: Error) => {
        if (err.name !== 'AbortError') setAi({ status: 'error', message: err.message });
      });
  }

  function swap() {
    setDir(dir === 'en-cm' ? 'cm-en' : 'en-cm');
    if (ai.status === 'done') setText(ai.data.result.translation);
  }

  return (
    <Page>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} hitSlop={12}>
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
        <Text style={styles.title}>Translator</Text>
        <View style={{ width: 56 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48, gap: 14 }} keyboardShouldPersistTaps="handled">
        <View style={styles.dirRow}>
          <Text style={styles.lang}>{from}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Swap languages" onPress={swap} style={styles.swap}>
            <Text style={styles.swapText}>⇄</Text>
          </Pressable>
          <Text style={styles.lang}>{to}</Text>
        </View>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={dir === 'en-cm' ? 'Type English, e.g. "my child is at home"' : 'Type Chimini, e.g. "Mwaana nakuja"'}
          placeholderTextColor={colors.muted}
          multiline
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={dir === 'en-cm'}
          onSubmitEditing={translate}
          submitBehavior="blurAndSubmit"
          returnKeyType="go"
          maxLength={600}
        />
        <Button label={index ? 'Translate' : 'Loading dictionary…'} onPress={translate} disabled={!index || !text.trim()} />

        {query ? (
          <>
            <Card>
              <Text style={styles.section}>AI translation</Text>
              {ai.status === 'loading' ? (
                <View style={styles.row}>
                  <ActivityIndicator color={colors.sea} />
                  <Text style={styles.muted}>Reading the dictionary and example sentences…</Text>
                </View>
              ) : ai.status === 'error' ? (
                <Text style={styles.muted}>{ai.message} The dictionary results below still work offline.</Text>
              ) : ai.status === 'done' ? (
                <AiView data={ai.data} />
              ) : null}
            </Card>

            <Card>
              <Text style={styles.section}>Dictionary, word by word</Text>
              {chunks.map((c, i) => (
                <View key={i} style={styles.chunk}>
                  <Text style={[styles.chunkWord, c.skipped && { color: colors.muted }]}>{c.text}</Text>
                  {c.skipped ? (
                    <Text style={styles.muted}>(usually not a separate word in Chimini)</Text>
                  ) : c.matches.length ? (
                    c.matches.map((m, j) => (
                      <Text key={j} style={styles.match}>
                        <Text style={styles.matchMain}>{query.dir === 'en-cm' ? m.entry.cm : m.entry.en}</Text>
                        {query.dir === 'en-cm' ? <Text style={styles.muted}> {m.entry.en}</Text> : <Text style={styles.muted}> ← {m.entry.cm}</Text>}
                        {m.entry.pl ? <Text style={styles.muted}> · plural {m.entry.pl}</Text> : null}
                        <Text style={styles.tag}>
                          {'  '}
                          {SOURCE_LABEL[m.entry.src]}
                          {m.how === 'stem' ? ' · from the word’s root' : m.how === 'close' ? ' · similar spelling' : m.how === 'plural' ? ' · plural form' : ''}
                        </Text>
                      </Text>
                    ))
                  ) : (
                    <Text style={styles.muted}>Not in the dictionary</Text>
                  )}
                </View>
              ))}
            </Card>

            {examples.length ? (
              <Card>
                <Text style={styles.section}>Example sentences</Text>
                {examples.map(([cm, en], i) => (
                  <View key={i} style={styles.example}>
                    <Text style={styles.exCm}>{cm}</Text>
                    <Text style={styles.exEn}>{en}</Text>
                  </View>
                ))}
              </Card>
            ) : null}
          </>
        ) : (
          <Text style={styles.footer}>
            Words come from the community word list and Charles Kisseberth’s Chimiini Lexicon (2019). The AI translation uses them, plus
            the lexicon’s example sentences, to translate whole sentences and marks anything it had to infer.
          </Text>
        )}
      </ScrollView>
    </Page>
  );
}

function AiView({ data }: { data: AiResponse }) {
  const r = data.result;
  const conf = r.confidence === 'high' ? colors.good : r.confidence === 'medium' ? colors.sandDark : colors.bad;
  return (
    <View style={{ gap: 10 }}>
      <Text style={styles.translation} selectable>
        {r.translation}
      </Text>
      <Text style={[styles.badge, { color: conf, borderColor: conf }]}>{r.confidence} confidence</Text>
      {r.alternatives.length ? <Text style={styles.muted}>Also: {r.alternatives.join(' · ')}</Text> : null}
      {r.breakdown.length ? (
        <View style={styles.pieces}>
          {r.breakdown.map((b, i) => (
            <View key={i} style={[styles.piece, { borderColor: BASIS[b.basis]?.color ?? colors.line }]}>
              <Text style={styles.pieceTarget}>{b.target}</Text>
              <Text style={styles.pieceSource}>{b.source}</Text>
              <Text style={[styles.pieceBasis, { color: BASIS[b.basis]?.color ?? colors.muted }]}>{BASIS[b.basis]?.label ?? b.basis}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <Text style={styles.explain}>{r.explanation}</Text>
      <Text style={styles.tag}>AI translations can be wrong, especially anything marked “inferred”. Check with a speaker.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderColor: colors.line,
  },
  back: { fontSize: 17, fontWeight: '800', color: colors.sea, width: 56 },
  title: { fontSize: 22, fontWeight: '900', color: colors.ink },
  dirRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  lang: { flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '800', color: colors.ink },
  swap: { borderWidth: 2, borderColor: colors.line, borderRadius: 22, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  swapText: { fontSize: 20, fontWeight: '900', color: colors.sea },
  input: {
    minHeight: 110,
    backgroundColor: colors.card,
    borderWidth: 2,
    borderColor: colors.line,
    borderRadius: radius,
    padding: 14,
    fontSize: 18,
    color: colors.ink,
    textAlignVertical: 'top',
  },
  section: { fontSize: 13, fontWeight: '800', color: colors.muted, textTransform: 'uppercase', marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  muted: { fontSize: 15, color: colors.muted, lineHeight: 21 },
  translation: { fontSize: 24, fontWeight: '800', color: colors.ink, lineHeight: 32 },
  badge: { alignSelf: 'flex-start', borderWidth: 2, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, fontSize: 13, fontWeight: '800' },
  pieces: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  piece: { borderWidth: 2, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: colors.bg },
  pieceTarget: { fontSize: 16, fontWeight: '800', color: colors.ink },
  pieceSource: { fontSize: 13, color: colors.muted },
  pieceBasis: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', marginTop: 2 },
  explain: { fontSize: 15, color: colors.ink, lineHeight: 22 },
  chunk: { paddingVertical: 8, borderTopWidth: 1, borderColor: colors.line },
  chunkWord: { fontSize: 17, fontWeight: '800', color: colors.sea, marginBottom: 2 },
  match: { fontSize: 16, color: colors.ink, lineHeight: 23 },
  matchMain: { fontWeight: '700' },
  tag: { fontSize: 12, color: colors.muted },
  example: { paddingVertical: 8, borderTopWidth: 1, borderColor: colors.line },
  exCm: { fontSize: 16, fontWeight: '700', color: colors.ink },
  exEn: { fontSize: 15, color: colors.muted, marginTop: 2 },
  footer: { fontSize: 14, color: colors.muted, lineHeight: 20, textAlign: 'center', marginTop: 8 },
});
