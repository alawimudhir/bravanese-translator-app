import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Page } from '../components/Page';
import { Button, Card } from '../components/ui';
import { allLessons, course } from '../lib/course';
import { useProgress } from '../lib/progress';
import { currentStreak } from '../lib/progress-core';
import { colors, radius } from '../lib/theme';

export default function Home() {
  const { progress, ready } = useProgress();
  const [tipFor, setTipFor] = useState<string | null>(null);
  const done = (id: string) => (progress.completed[id] ?? 0) > 0;
  const firstOpen = allLessons.findIndex((l) => !done(l.id));
  const practiceReady = Object.keys(progress.words).length >= 4;
  let n = -1;

  return (
    <Page>
      <View style={styles.header}>
        <Text style={styles.brand}>Chimini</Text>
        <View style={styles.stats}>
          <Text style={styles.stat} accessibilityLabel={`${currentStreak(progress, new Date())} day streak`}>
            🔥 {currentStreak(progress, new Date())}
          </Text>
          <Text style={styles.stat} accessibilityLabel={`${progress.xp} XP`}>
            ⭐ {progress.xp}
          </Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
        <Button label="Translator" tone="plain" onPress={() => router.push('/translate')} style={{ marginBottom: 12 }} />
        {practiceReady ? (
          <Button label="Practise weak words" tone="sand" onPress={() => router.push('/lesson/practice')} style={{ marginBottom: 20 }} />
        ) : null}
        {course.units.map((unit, ui) => (
          <View key={unit.id} style={{ marginBottom: 28 }}>
            <View style={styles.unitHead}>
              <View style={{ flex: 1 }}>
                <Text style={styles.unitNo}>Unit {ui + 1}</Text>
                <Text style={styles.unitTitle}>{unit.title}</Text>
              </View>
              <Pressable accessibilityRole="button" onPress={() => setTipFor(tipFor === unit.id ? null : unit.id)} style={styles.tipBtn}>
                <Text style={styles.tipBtnText}>{tipFor === unit.id ? 'Hide tips' : 'Tips'}</Text>
              </Pressable>
            </View>
            {tipFor === unit.id ? (
              <Card style={{ marginBottom: 12 }}>
                <Text style={styles.tip}>{unit.tip}</Text>
              </Card>
            ) : null}
            {unit.lessons.map((lesson) => {
              n++;
              const isDone = done(lesson.id);
              const open = ready && (isDone || n <= firstOpen || firstOpen === -1);
              const current = n === firstOpen;
              return (
                <Pressable
                  key={lesson.id}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !open }}
                  disabled={!open}
                  onPress={() => router.push(`/lesson/${lesson.id}`)}
                  style={[styles.lesson, current && styles.lessonCurrent, !open && styles.lessonLocked]}
                >
                  <View style={[styles.dot, { backgroundColor: isDone ? colors.good : open ? colors.sea : colors.locked }]}>
                    <Text style={styles.dotText}>{isDone ? '✓' : open ? '▶' : '🔒'}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.lessonTitle}>{lesson.title}</Text>
                    <Text style={styles.lessonWords} numberOfLines={1}>
                      {lesson.words.map((w) => w.cm).join(' · ')}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
        <Text style={styles.footer}>Words and sentences from {course.course.source}.</Text>
      </ScrollView>
    </Page>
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
  brand: { fontSize: 26, fontWeight: '900', color: colors.sea },
  stats: { flexDirection: 'row', gap: 16 },
  stat: { fontSize: 18, fontWeight: '800', color: colors.ink },
  unitHead: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.sea,
    borderRadius: radius,
    padding: 16,
    marginBottom: 12,
  },
  unitNo: { color: '#CDEBEE', fontWeight: '700', fontSize: 13, textTransform: 'uppercase' },
  unitTitle: { color: '#fff', fontWeight: '900', fontSize: 22 },
  tipBtn: { borderWidth: 2, borderColor: '#CDEBEE', borderRadius: 12, paddingVertical: 6, paddingHorizontal: 12 },
  tipBtnText: { color: '#fff', fontWeight: '800' },
  tip: { fontSize: 16, lineHeight: 23, color: colors.ink },
  lesson: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.card,
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: colors.line,
    borderRadius: radius,
    padding: 14,
    marginBottom: 10,
  },
  lessonCurrent: { borderColor: colors.sand },
  lessonLocked: { opacity: 0.55 },
  dot: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  dotText: { color: '#fff', fontSize: 18, fontWeight: '900' },
  lessonTitle: { fontSize: 18, fontWeight: '800', color: colors.ink },
  lessonWords: { fontSize: 14, color: colors.muted, marginTop: 2 },
  footer: { fontSize: 12, color: colors.muted, textAlign: 'center', marginTop: 8 },
});
