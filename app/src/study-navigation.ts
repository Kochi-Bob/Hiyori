import { useLayoutEffect, useRef, useState } from 'react';

type StudyView = {
  tab: 'today' | 'books' | 'search' | 'me';
  bookId: string;
  lessonId: string;
  section: number;
  entryId: string;
  scrollY: number;
};

const initialView: StudyView = { tab: 'today', bookId: '', lessonId: '', section: 0, entryId: '', scrollY: 0 };

function writeView(method: 'pushState' | 'replaceState', view: StudyView) {
  window.history[method]({ ...window.history.state, hiyoriView: view }, '');
}

export function useStudyNavigation() {
  const [view, setView] = useState(initialView);
  const current = useRef(view);

  useLayoutEffect(() => {
    const { history } = window;
    const previousRestoration = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    writeView('replaceState', current.current);
    const onPopState = (event: PopStateEvent) => {
      const next = event.state?.hiyoriView as StudyView | undefined;
      if (!next) return;
      if (current.current.entryId !== next.entryId && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      current.current = next;
      setView(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      history.scrollRestoration = previousRestoration;
    };
  }, []);

  useLayoutEffect(() => {
    window.scrollTo({ top: view.scrollY, behavior: 'instant' });
  }, [view]);

  function pushView(...steps: Partial<StudyView>[]) {
    let next = { ...current.current, scrollY: window.scrollY };
    writeView('replaceState', next);
    for (const step of steps) {
      next = { ...next, ...step };
      writeView('pushState', next);
    }
    current.current = next;
    setView(next);
  }

  function replaceView(change: Partial<StudyView>) {
    const next = { ...current.current, scrollY: window.scrollY, ...change };
    writeView('replaceState', next);
    current.current = next;
    setView(next);
  }

  return { view, pushView, replaceView, goBack: () => window.history.back() };
}
