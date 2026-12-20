import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { emptyProgress, finishLesson, type Progress, reviewWord } from './progress-core.ts';

const KEY = 'chimini.progress.v1';

type Ctx = {
  progress: Progress;
  ready: boolean;
  review: (ascii: string, correct: boolean) => void;
  finish: (lessonId: string, xp: number) => void;
  reset: () => void;
};

const ProgressContext = createContext<Ctx | null>(null);

export function ProgressProvider({ children }: { children: ReactNode }) {
  const [progress, setProgress] = useState<Progress>(emptyProgress);
  const [ready, setReady] = useState(false);
  const loaded = useRef(false);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (raw) setProgress({ ...emptyProgress, ...JSON.parse(raw) });
      })
      .catch(() => {})
      .finally(() => {
        loaded.current = true;
        setReady(true);
      });
  }, []);

  useEffect(() => {
    if (loaded.current) AsyncStorage.setItem(KEY, JSON.stringify(progress)).catch(() => {});
  }, [progress]);

  const review = useCallback((ascii: string, correct: boolean) => {
    setProgress((p) => reviewWord(p, ascii, correct, Date.now()));
  }, []);
  const finish = useCallback((lessonId: string, xp: number) => {
    setProgress((p) => finishLesson(p, lessonId, xp, new Date()));
  }, []);
  const reset = useCallback(() => setProgress(emptyProgress), []);

  return (
    <ProgressContext.Provider value={{ progress, ready, review, finish, reset }}>{children}</ProgressContext.Provider>
  );
}

export function useProgress(): Ctx {
  const ctx = useContext(ProgressContext);
  if (!ctx) throw new Error('useProgress must be used inside ProgressProvider');
  return ctx;
}
