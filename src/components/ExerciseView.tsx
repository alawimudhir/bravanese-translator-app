import { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import type { Exercise } from '../lib/exercises';
import type { Answer } from '../lib/grade';
import { shuffle } from '../lib/random';
import { colors } from '../lib/theme';
import { Card, Choice } from './ui';

type Props = {
  exercise: Exercise;
  locked: boolean; // true once the answer has been checked
  onAnswer: (answer: Answer | null) => void;
  onMatchDone: (mistakes: number) => void;
  onSubmit: () => void;
};

export function ExerciseView({ exercise: ex, locked, onAnswer, onMatchDone, onSubmit }: Props) {
  switch (ex.kind) {
    case 'intro':
      return <Intro ex={ex} />;
    case 'pickMeaning':
      return <Pick title="What does this mean?" prompt={ex.word.cm} big choices={ex.choices} locked={locked} onAnswer={onAnswer} />;
    case 'pickWord':
      return <Pick title="Choose the Chimini for" prompt={ex.word.en} choices={ex.choices} locked={locked} onAnswer={onAnswer} />;
    case 'plural':
      return (
        <Pick title="Which is the plural?" prompt={`one ${ex.word.cm} → many …`} big choices={ex.choices} locked={locked} onAnswer={onAnswer} />
      );
    case 'reply':
      return (
        <Pick title="Someone greets you:" prompt={`“${ex.prompt}”`} subtitle="What do you answer?" big choices={ex.choices} locked={locked} onAnswer={onAnswer} />
      );
    case 'sentenceMeaning':
      return <Pick title="What does this mean?" prompt={ex.sentence.cm} big choices={ex.choices} locked={locked} onAnswer={onAnswer} />;
    case 'typeIt':
      return <TypeIt key={ex.word.ascii} prompt={ex.word.en} locked={locked} onAnswer={onAnswer} onSubmit={onSubmit} />;
    case 'build':
      return <Build key={ex.sentence.cm} prompt={ex.sentence.en} tiles={ex.tiles} locked={locked} onAnswer={onAnswer} />;
    case 'match':
      return <Match key={ex.pairs.map((p) => p.cm).join('|')} pairs={ex.pairs} onDone={onMatchDone} />;
  }
}

function Title({ children }: { children: string }) {
  return <Text style={styles.title}>{children}</Text>;
}

function Intro({ ex }: { ex: Extract<Exercise, { kind: 'intro' }> }) {
  const w = ex.word;
  return (
    <View>
      <Title>New word</Title>
      <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
        <Text style={styles.big}>{w.cm}</Text>
        <Text style={styles.meaning}>{w.en}</Text>
        {w.pl ? <Text style={styles.detail}>plural: {w.pl}</Text> : null}
        {w.comm ? (
          <Text style={styles.detail}>
            community spelling: {w.comm}
            {w.commPl ? ` / ${w.commPl}` : ''}
          </Text>
        ) : null}
        {w.cls ? <Text style={styles.detail}>noun class {w.cls}</Text> : null}
        {w.note ? <Text style={[styles.detail, { marginTop: 10, textAlign: 'center' }]}>{w.note}</Text> : null}
      </Card>
      {w.page ? <Text style={styles.source}>Dictionary (2019 edition), PDF page {w.page}</Text> : null}
    </View>
  );
}

function Pick(props: {
  title: string;
  prompt: string;
  subtitle?: string;
  big?: boolean;
  choices: string[];
  locked: boolean;
  onAnswer: (a: Answer | null) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <View>
      <Title>{props.title}</Title>
      <Text style={props.big ? styles.big : styles.meaning}>{props.prompt}</Text>
      {props.subtitle ? <Text style={styles.detail}>{props.subtitle}</Text> : null}
      <View style={{ marginTop: 18 }}>
        {props.choices.map((c) => (
          <Choice
            key={c}
            label={c}
            selected={picked === c}
            disabled={props.locked}
            onPress={() => {
              setPicked(c);
              props.onAnswer(c);
            }}
          />
        ))}
      </View>
    </View>
  );
}

function TypeIt({ prompt, locked, onAnswer, onSubmit }: { prompt: string; locked: boolean; onAnswer: (a: Answer | null) => void; onSubmit: () => void }) {
  const [text, setText] = useState('');
  return (
    <View>
      <Title>Type this in Chimini</Title>
      <Text style={styles.meaning}>{prompt}</Text>
      <TextInput
        style={styles.input}
        value={text}
        editable={!locked}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
        placeholder="Type here"
        placeholderTextColor={colors.muted}
        onChangeText={(t) => {
          setText(t);
          onAnswer(t.trim() ? t : null);
        }}
        onSubmitEditing={onSubmit}
      />
      <Text style={styles.source}>Accents and ʰ are optional. The community spelling works too.</Text>
    </View>
  );
}

function Build({ prompt, tiles, locked, onAnswer }: { prompt: string; tiles: string[]; locked: boolean; onAnswer: (a: Answer | null) => void }) {
  // Tiles are tracked by index so repeated words work.
  const [chosen, setChosen] = useState<number[]>([]);
  const update = (next: number[]) => {
    setChosen(next);
    onAnswer(next.length ? next.map((i) => tiles[i]) : null);
  };
  return (
    <View>
      <Title>Translate into Chimini</Title>
      <Text style={styles.meaning}>{prompt}</Text>
      <View style={styles.answerLine}>
        {chosen.map((i) => (
          <Choice key={i} compact label={tiles[i]} disabled={locked} onPress={() => update(chosen.filter((c) => c !== i))} />
        ))}
      </View>
      <View style={styles.tileBank}>
        {tiles.map((t, i) => (
          <Choice key={i} compact label={t} state={chosen.includes(i) ? 'done' : undefined} disabled={locked || chosen.includes(i)} onPress={() => update([...chosen, i])} />
        ))}
      </View>
    </View>
  );
}

function Match({ pairs, onDone }: { pairs: { cm: string; en: string }[]; onDone: (mistakes: number) => void }) {
  const left = useMemo(() => shuffle(pairs.map((p) => p.cm), Math.random), [pairs]);
  const right = useMemo(() => shuffle(pairs.map((p) => p.en), Math.random), [pairs]);
  const [sel, setSel] = useState<{ cm?: string; en?: string }>({});
  const [done, setDone] = useState<string[]>([]);
  const [bad, setBad] = useState<string[]>([]);
  const [mistakes, setMistakes] = useState(0);

  const tryPair = (next: { cm?: string; en?: string }) => {
    if (next.cm && next.en) {
      const ok = pairs.some((p) => p.cm === next.cm && p.en === next.en);
      if (ok) {
        const d = [...done, next.cm];
        setDone(d);
        if (d.length === pairs.length) onDone(mistakes);
      } else {
        setMistakes((m) => m + 1);
        setBad([next.cm, next.en]);
        setTimeout(() => setBad([]), 500);
      }
      setSel({});
    } else {
      setSel(next);
    }
  };
  const matchedEn = (en: string) => pairs.some((p) => p.en === en && done.includes(p.cm));

  return (
    <View>
      <Title>Tap the matching pairs</Title>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
        <View style={{ flex: 1 }}>
          {left.map((cm) => (
            <Choice key={cm} label={cm} selected={sel.cm === cm} state={done.includes(cm) ? 'done' : bad.includes(cm) ? 'bad' : undefined} disabled={done.includes(cm)} onPress={() => tryPair({ ...sel, cm })} />
          ))}
        </View>
        <View style={{ flex: 1 }}>
          {right.map((en) => (
            <Choice key={en} label={en} selected={sel.en === en} state={matchedEn(en) ? 'done' : bad.includes(en) ? 'bad' : undefined} disabled={matchedEn(en)} onPress={() => tryPair({ ...sel, en })} />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 15, fontWeight: '700', color: colors.muted, marginBottom: 12, textTransform: 'uppercase', letterSpacing: 0.6 },
  big: { fontSize: 32, fontWeight: '800', color: colors.ink },
  meaning: { fontSize: 22, color: colors.ink, marginTop: 4 },
  detail: { fontSize: 16, color: colors.muted, marginTop: 6 },
  source: { fontSize: 13, color: colors.muted, marginTop: 10, textAlign: 'center' },
  input: {
    marginTop: 20,
    borderWidth: 2,
    borderColor: colors.line,
    borderRadius: 14,
    backgroundColor: colors.card,
    fontSize: 22,
    padding: 14,
    color: colors.ink,
  },
  answerLine: {
    minHeight: 64,
    marginTop: 20,
    borderBottomWidth: 2,
    borderColor: colors.line,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    paddingBottom: 6,
  },
  tileBank: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: 24 },
});
