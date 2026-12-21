import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ExerciseView } from '../../components/ExerciseView';
import { Page } from '../../components/Page';
import { Button, ProgressBar } from '../../components/ui';
import { allLessons, allWords, findLesson } from '../../lib/course';
import { buildLesson, buildPractice, type Exercise, wordsIn } from '../../lib/exercises';
import { type Answer, type Grade, grade } from '../../lib/grade';
import { useProgress } from '../../lib/progress';
import { weakestWords } from '../../lib/progress-core';
import { colors } from '../../lib/theme';

const HEARTS = 5;

export default function LessonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { progress, review, finish } = useProgress();
  const isPractice = id === 'practice';
  const found = isPractice ? undefined : findLesson(String(id));

  // Build the exercise list once per visit.
  const [initial] = useState<Exercise[]>(() => {
    if (isPractice) {
      const met = allWords.filter((w) => progress.words[w.ascii]);
      const pick = new Set(weakestWords(progress, met.map((w) => w.ascii), 8, Date.now()));
      return buildPractice(allWords.filter((w) => pick.has(w.ascii)), met, Math.random, allLessons.flatMap((l) => l.gaps ?? []));
    }
    if (!found) return [];
    // Answer options only use words from this lesson and the ones before it.
    const sofar = allLessons.slice(0, found.index + 1);
    const seenBefore = (progress.completed[found.lesson.id] ?? 0) > 0;
    // The first lesson of a unit opens with how the unit's grammar works.
    const firstInUnit = found.unit.lessons[0].id === found.lesson.id;
    const teach = firstInUnit && !seenBefore && found.unit.teach ? { title: found.unit.title, points: found.unit.teach } : undefined;
    return buildLesson(
      found.lesson,
      sofar.flatMap((l) => l.words),
      sofar.flatMap((l) => l.sentences),
      Math.random,
      { intros: !seenBefore, teach },
    );
  });

  const [queue, setQueue] = useState<Exercise[]>(initial);
  const [pos, setPos] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [result, setResult] = useState<Grade | null>(null);
  const [hearts, setHearts] = useState(HEARTS);
  const [correctCount, setCorrectCount] = useState(0);
  const [finished, setFinished] = useState<null | 'won' | 'lost'>(null);
  const [earned, setEarned] = useState(0);

  const ex = queue[pos];
  const gradedCount = initial.filter((e) => e.kind !== 'intro' && e.kind !== 'teach').length;

  const advance = useCallback(() => {
    setAnswer(null);
    setResult(null);
    if (hearts <= 0) {
      setFinished('lost');
      return;
    }
    if (pos + 1 >= queue.length) {
      const xp = correctCount + (isPractice ? 5 : 10);
      setEarned(xp);
      finish(isPractice ? 'practice' : String(id), xp);
      setFinished('won');
    } else {
      setPos(pos + 1);
    }
  }, [pos, queue.length, correctCount, isPractice, id, finish, hearts]);

  const check = useCallback(() => {
    if (!ex || answer === null || result) return;
    const g = grade(ex, answer);
    setResult(g);
    for (const w of wordsIn(ex)) review(w, g.correct);
    if (g.correct) {
      setCorrectCount((c) => c + 1);
    } else {
      // Missed exercises come back at the end of the lesson.
      setQueue((q) => [...q, ex]);
      setHearts((h) => h - 1);
    }
  }, [ex, answer, result, review]);

  if (!isPractice && !found) {
    return (
      <Page>
        <View style={styles.center}>
          <Text style={styles.endTitle}>Lesson not found</Text>
          <Button label="Back" onPress={() => router.replace('/')} />
        </View>
      </Page>
    );
  }

  if (finished) {
    const won = finished === 'won';
    return (
      <Page>
        <View style={styles.center}>
          <Text style={styles.endEmoji}>{won ? '🎉' : '💔'}</Text>
          <Text style={styles.endTitle}>{won ? 'Lesson complete!' : 'Out of hearts'}</Text>
          <Text style={styles.endText}>
            {won ? `+${earned} XP · ${correctCount} correct answers` : 'Have another go. Every try helps the words stick.'}
          </Text>
          <Button label={won ? 'Continue' : 'Back to lessons'} onPress={() => router.replace('/')} style={{ alignSelf: 'stretch', marginTop: 24 }} />
        </View>
      </Page>
    );
  }

  if (!ex) {
    return (
      <Page>
        <View style={styles.center}>
          <Text style={styles.endText}>Nothing to practise yet. Finish a lesson first.</Text>
          <Button label="Back" onPress={() => router.replace('/')} style={{ marginTop: 20 }} />
        </View>
      </Page>
    );
  }

  const isIntro = ex.kind === 'intro' || ex.kind === 'teach';
  const hint = found?.unit.hint;
  const isMatch = ex.kind === 'match';
  const doneGraded = queue.slice(0, pos).filter((e) => e.kind !== 'intro' && e.kind !== 'teach').length;

  return (
    <Page>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quit lesson" onPress={() => router.replace('/')} hitSlop={12}>
          <Text style={styles.close}>✕</Text>
        </Pressable>
        <ProgressBar value={Math.min(1, doneGraded / Math.max(1, gradedCount))} />
        <Text style={styles.hearts} accessibilityLabel={`${hearts} hearts left`}>
          ❤️ {hearts}
        </Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        <ExerciseView
          key={pos}
          exercise={ex}
          locked={!!result}
          onAnswer={setAnswer}
          onMatchDone={() => {
            setCorrectCount((c) => c + 1);
            setResult({ correct: true, solution: '' });
          }}
          onSubmit={() => (result ? advance() : check())}
        />
      </ScrollView>
      <View style={[styles.footer, result && { backgroundColor: result.correct ? colors.goodBg : colors.badBg }]}>
        {result ? (
          <View style={{ marginBottom: 12 }}>
            <Text style={[styles.verdict, { color: result.correct ? colors.good : colors.bad }]}>
              {result.correct ? (result.typo ? 'Nearly! Watch the spelling:' : 'Correct!') : 'Correct answer:'}
            </Text>
            {result.solution && (!result.correct || result.typo) ? <Text style={styles.solution}>{result.solution}</Text> : null}
            {!result.correct && hint ? <Text style={styles.hint}>💡 {hint}</Text> : null}
          </View>
        ) : null}
        {isIntro ? (
          <Button label="Continue" onPress={advance} />
        ) : result ? (
          <Button label="Continue" tone={result.correct ? 'good' : 'bad'} onPress={advance} testID="continue" />
        ) : isMatch ? null : (
          <Button label="Check" disabled={answer === null} onPress={check} testID="check" />
        )}
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12 },
  close: { fontSize: 24, color: colors.muted, fontWeight: '700' },
  hearts: { fontSize: 18, fontWeight: '800', color: colors.bad },
  footer: { padding: 16, borderTopWidth: 2, borderColor: colors.line },
  verdict: { fontSize: 20, fontWeight: '900' },
  solution: { fontSize: 18, color: colors.ink, marginTop: 4 },
  hint: { fontSize: 15, color: colors.ink, marginTop: 8, lineHeight: 21 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  endEmoji: { fontSize: 64 },
  endTitle: { fontSize: 28, fontWeight: '900', color: colors.ink, marginTop: 12, marginBottom: 8 },
  endText: { fontSize: 18, color: colors.muted, textAlign: 'center' },
});
