import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDownToLine, ArrowLeft, ArrowRight, BookOpen, Bookmark, Check, ChevronRight, Clock3, FileText, Flower2, Headphones, Home, Library, Search, Settings2, Sparkles, Upload, Volume2, X } from 'lucide-react';
import type { Entry, Lesson, Quiz, Source, ThemePreference } from './types';
import { useLibrary, updateSettings, toggleFavorite, saveNote, setLessonProgress, completeLesson, startSession, rateCard, endSession, startQuizSession, updateQuizSession, endQuizSession, submitAnswer, importContentPack, exportBackup, restoreBackup, undoRestore, normalizeSearch, seedBundledPack, setEntryMastered, satisfiesPack, SHOGAKUKAN_BOOK_ID } from './store';
import { speak, saveDownload, getVoiceStatus } from './platform';
import { studyContent } from './study-content';
import { useStudyNavigation } from './study-navigation';
import { buildStudyPlan } from './study-plan';
import { buildReviewExampleIndex, reviewVocabularyExample } from './review-example';
import { buildSearchIndex, searchEntries, searchReading, paginateSearch, SEARCH_PAGE_SIZE } from './search-index';
import { unambiguousTerms } from './content-links';
import { buildReferenceLevelIndex, entryReferenceLevels } from './reference-levels';

type SearchStatus = 'all' | 'mastered' | 'unmastered' | 'favorites';
const labels = { searchable: '待校对', learnable: '可学习', verified: '已校对' };
const selectedBookId = (id: string) => id === 'red' || id === 'blue';
const isLevelGroup = (lesson: Lesson) => /^N[1-5]\s/.test(lesson.title);
const lessonNumberLabel = (lesson: Lesson) => isLevelGroup(lesson) ? lesson.title.slice(0, 2) : String(lesson.number).padStart(2, '0');
const sourcePageLabel = (source: Source) => source.bookId === SHOGAKUKAN_BOOK_ID
  ? `电子书数据块 ${source.pdfPage}` : `PDF ${source.pdfPage}`;
export default function App() {
  const { content: libraryContent, profile, packs, ready } = useLibrary();
  const { theme } = profile.settings;
  useLayoutEffect(() => {
    const root = document.documentElement;
    const themeColor = document.querySelector('meta[name="theme-color"]');
    const darkMode = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      root.dataset.theme = theme === 'system' ? (darkMode.matches ? 'dark' : 'light') : theme;
      themeColor?.setAttribute('content', getComputedStyle(root).backgroundColor);
    };
    applyTheme();
    if (theme === 'system') {
      darkMode.addEventListener('change', applyTheme);
      return () => darkMode.removeEventListener('change', applyTheme);
    }
  }, [theme]);
  const content = useMemo(() => studyContent(libraryContent), [libraryContent]);
  const referenceLevels = useMemo(() => buildReferenceLevelIndex(content.lessons), [content.lessons]);
  const searchIndex = useMemo(() => buildSearchIndex(content), [content]);
  const entryLevels = (entry: Entry, bookId?: string) => entryReferenceLevels(entry, referenceLevels, bookId);
  const { view, pushView, replaceView, goBack } = useStudyNavigation();
  const { tab, lessonId, bookId, section, entryId } = view;
  const setTab = (nextTab: typeof tab) => {
    if (nextTab === tab) return;
    if (nextTab === 'books' && lessonId) replaceView({ tab: nextTab, scrollY: 0 });
    else replaceView({ tab: nextTab });
  };
  const setSection = (index: number) => replaceView({ section: index });
  const setBookId = (id: string) => replaceView({ bookId: id });
  const openEntry = (entry: Entry) => pushView({ entryId: entry.id });
  const [bookSectionId, setBookSectionId] = useState('');
  const [searchPage, setSearchPage] = useState(0);
  const searchHeading = useRef<HTMLDivElement>(null);
  const changeSearchPage = (page: number) => { setSearchPage(page); searchHeading.current?.scrollIntoView({ block: 'start' }); };
  const [query, setQueryValue] = useState('');
  const [filterBook, setFilterBookValue] = useState('');
  const [filterLevel, setFilterLevelValue] = useState('');
  const [filterType, setFilterTypeValue] = useState('');
  const [filterStatus, setFilterStatusValue] = useState<SearchStatus>('all');
  const setQuery = (value: string) => { setQueryValue(value); setSearchPage(0); };
  const setFilterBook = (value: string) => { setFilterBookValue(value); setSearchPage(0); };
  const setFilterLevel = (value: string) => { setFilterLevelValue(value); setSearchPage(0); };
  const setFilterType = (value: string) => { setFilterTypeValue(value); setSearchPage(0); };
  const setFilterStatus = (value: SearchStatus) => { setFilterStatusValue(value); setSearchPage(0); };
  const [minutes, setMinutes] = useState(5);
  const [path, setPath] = useState<'course' | 'jlpt'>('course');
  const [reviewing, setReviewing] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [showQuiz, setShowQuiz] = useState(false);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [voice, setVoice] = useState('正在检查设备语音…');
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [myView, setMyView] = useState('settings');
  const [initialPacks, setInitialPacks] = useState<{ id: string; version: string }[] | null>(null);
  const notify = (message: string) => setToast(message);
  const run = async (action: () => Promise<unknown>, success?: string) => { setBusy(true); try { await action(); if (success) notify(success); } catch (error) { notify(error instanceof Error ? error.message : String(error)); } finally { setBusy(false); } };
  const favoriteButton = (entry: Entry, label = '收藏') => {
    const favorited = profile.favorites.includes(entry.id);
    return <button type="button" className={`icon-button ${favorited ? 'favorited' : ''}`} disabled={busy}
      aria-label={label} aria-pressed={favorited} title={favorited ? '取消收藏' : '收藏'}
      onClick={() => run(() => toggleFavorite(entry.id))}>
      <Bookmark size={21} fill={favorited ? 'currentColor' : 'none'} aria-hidden="true"/>
    </button>;
  };
  useEffect(() => { seedBundledPack().then(setInitialPacks).catch(e => {notify(String(e));setInitialPacks([]);}); getVoiceStatus().then(v => setVoice(v.message)).catch(() => setVoice('未能检查语音，请在系统设置中安装离线日语语音。')); }, []);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 6000); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => { if (ready) setMinutes(profile.settings.defaultMinutes); }, [ready, profile.settings.defaultMinutes]);
  const lesson = content.lessons.find(l => l.id === lessonId);
  const bookSections = (content.bookSections || []).filter(section => !selectedBookId(section.bookId));
  const bookSection = bookSections.find(s => s.id === bookSectionId);
  const selectedBook = bookId || content.books[0]?.id || '';
  const selectedBookIsReference = selectedBookId(selectedBook);
  const sourceBooks = searchIndex.sourceBooks;
  // Lookup tables rebuilt only when installed content changes (not on profile writes or typing).
  const lookup = useMemo(() => {
    const entryCountByBook = new Map<string, number>();
    for (const entry of content.entries) {
      for (const id of new Set(entry.sourceIds.map(sourceId => sourceBooks.get(sourceId)))) if (id) entryCountByBook.set(id, (entryCountByBook.get(id) ?? 0) + 1);
    }
    return {
      books: new Map(content.books.map(b => [b.id, b])),
      sources: new Map(content.sources.map(s => [s.id, s])),
      entries: new Map(content.entries.map(e => [e.id, e])),
      lessonIds: new Set(content.lessons.map(l => l.id)),
      quizIds: new Set(content.quizzes.map(q => q.id)),
      entryCountByBook,
    };
  }, [content, sourceBooks]);
  const entry = lookup.entries.get(entryId);
  // A dictionary-only homograph must not make an existing textbook link ambiguous.
  const linkableEntries = useMemo(() => content.entries.filter(entry => !entry.sourceIds.length
    || entry.sourceIds.some(id => sourceBooks.get(id) !== SHOGAKUKAN_BOOK_ID)), [content.entries, sourceBooks]);
  const termLinks = useMemo(() => new Map<string, { expression: RegExp; byTerm: Map<string, Entry> } | null>(), [linkableEntries]);
  const bookEntryCount = (id: string) => lookup.entryCountByBook.get(id) ?? 0;
  const currentSession = profile.session;
  const reviewEntry = currentSession ? lookup.entries.get(currentSession.entryIds[currentSession.index]) : undefined;
  const reviewExampleIndex = useMemo(() => buildReviewExampleIndex(content, libraryContent), [content, libraryContent]);
  const reviewExample = useMemo(() => reviewVocabularyExample(reviewEntry, reviewExampleIndex), [reviewEntry, reviewExampleIndex]);
  const masteredIds = new Set(profile.masteredEntryIds || []);
  const remainingSessionCount = currentSession?.entryIds.slice(currentSession.index).filter(id => !masteredIds.has(id)).length || 0;
  useEffect(() => {setRevealed(false);},[reviewEntry?.id]);
  const quizSession = profile.quizSession;
  const quizIndex = quizSession?.index || 0;
  const quiz = content.quizzes.find(q => q.id === quizSession?.quizIds[quizIndex]);
  const result = quizSession?.result ?? null;
  // Keep a pending draft in this tab across reloads while debouncing IndexedDB writes.
  const [draftAnswer, setDraftAnswer] = useState('');
  const [composingAnswer, setComposingAnswer] = useState(false);
  // The input owns IME composition until the browser commits the text.
  const answerInput = useRef<HTMLInputElement>(null);
  const draftTimer = useRef<number | undefined>(undefined);
  const quizKey = quizSession ? `${quizSession.quizIds.join('\n')}#${quizIndex}#${String(result)}` : '';
  const draftKey = `hiyori:quiz-draft:${quizKey}`;
  const cancelDraftWrite = () => {
    window.clearTimeout(draftTimer.current);
    draftTimer.current = undefined;
  };
  const persistDraft = (value: string) => {
    cancelDraftWrite();
    return updateQuizSession({ answer: value }).then(() => {
      if (sessionStorage.getItem(draftKey) === value) sessionStorage.removeItem(draftKey);
    });
  };
  const scheduleDraftWrite = (value: string) => {
    cancelDraftWrite();
    draftTimer.current = window.setTimeout(() => {
      persistDraft(value).catch(error => notify(error instanceof Error ? error.message : String(error)));
    }, 400);
  };
  useEffect(() => {
    const pending = quizKey && result === null ? sessionStorage.getItem(draftKey) : null;
    const restoredAnswer = pending ?? quizSession?.answer ?? '';
    setDraftAnswer(restoredAnswer);
    setComposingAnswer(false);
    if (answerInput.current) answerInput.current.value = restoredAnswer;
    if (pending !== null) scheduleDraftWrite(pending);
    return cancelDraftWrite;
  }, [quizKey]);
  const answer = draftAnswer;
  const setAnswer = (value: string) => {
    setDraftAnswer(value);
    sessionStorage.setItem(draftKey, value);
    scheduleDraftWrite(value);
  };
  const closeQuiz = () => {
    setComposingAnswer(false);
    const pending = sessionStorage.getItem(draftKey);
    if (pending === null) setShowQuiz(false);
    else run(async () => { await persistDraft(pending); setShowQuiz(false); });
  };
  const chooseAnswer = (value: string) => { cancelDraftWrite(); setDraftAnswer(value); run(() => updateQuizSession({answer:value})); };
  const now = Date.now();
  const availableEntries = useMemo(() => {
    const mastered = new Set(profile.masteredEntryIds || []);
    return content.entries.filter(e => e.status === 'verified' && !mastered.has(e.id) && (path === 'course' || entryReferenceLevels(e, referenceLevels).some(level => Number(level.slice(1)) >= Number(profile.settings.targetLevel.slice(1)))));
  }, [content.entries, profile.masteredEntryIds, path, referenceLevels, profile.settings.targetLevel]);
  const availableIds = new Set(availableEntries.map(e => e.id));
  const due = profile.cards.filter(c => !c.archived && availableIds.has(c.entryId) && new Date(c.card.due).getTime() <= now).length;
  const studied = new Set(profile.cards.filter(c => !c.archived).map(c => c.entryId));
  const newCount = availableEntries.filter(e => !studied.has(e.id)).length;
  const studyPlan = buildStudyPlan(minutes,availableEntries,profile);
  const unfinishedSession = !!currentSession && remainingSessionCount > 0;
  const planReason = studyPlan.limitation === 'daily-limit'
    ? studyPlan.entryIds.length ? '本轮按今日新卡上限安排，剩余时间不额外加卡。' : '今日新卡剩余额度为 0，且暂无到期复习；可稍后再来或调整每日上限。'
    : studyPlan.limitation === 'available-content'
      ? '当前可安排内容不足，本路径能安排的卡片已全部列出；可等待复习到期或补充内容包。'
      : '按时间预算安排，其余内容留到下一轮。';
  const unavailableEntries = [...new Set([...profile.favorites, ...Object.keys(profile.notes), ...profile.cards.filter(c => !c.archived).map(c => c.entryId), ...(profile.session?.entryIds || []), ...masteredIds])].filter(id => !lookup.entries.has(id));
  const unavailableLessons = Object.keys(profile.lessonProgress).filter(id => !lookup.lessonIds.has(id));
  const unavailableQuizzes = [...new Set([...profile.answers.map(a => a.quizId), ...(quizSession?.quizIds || [])])].filter(id => !lookup.quizIds.has(id));
  const requiredMissing = (profile.requiredPacks || []).filter(required => !satisfiesPack(packs, required));
  const lastLesson = content.lessons.find(l => l.id === Object.keys(profile.lessonProgress).filter(id => !profile.lessonProgress[id].completed).at(-1)) || content.lessons.find(l => l.id === profile.settings.startLessonId) || content.lessons[0];
  const openLesson = (l: Lesson, index = profile.lessonProgress[l.id]?.section ?? 0) => {
    const reading = { tab: 'books' as const, lessonId: l.id, bookId: l.bookId, section: index, scrollY: 0 };
    if (tab === 'books' && !lessonId) pushView(reading);
    else pushView({ tab: 'books', lessonId: '', bookId: l.bookId, scrollY: 0 }, reading);
  };
  const beginReview = (ids?: string[]) => run(async () => { await startSession(minutes, ids); setRevealed(false); setReviewing(true); });
  const beginQuiz = (quizzes: Quiz[]) => run(async () => {
    cancelDraftWrite();
    await startQuizSession(quizzes.filter(q => q.status === 'verified').map(q => q.id));
    sessionStorage.removeItem(draftKey);
    setDraftAnswer('');
    setShowQuiz(true);
  });
  const markMastered = (id: string, mastered: boolean) => run(async () => {await setEntryMastered(id,mastered);setRevealed(false);},mastered ? '已标记掌握，已移出复习安排' : '已恢复参与复习');
  const sources = (ids: string[]) => <div className="sources">{ids.map(id => {
    const source = lookup.sources.get(id);
    if (!source) return null;
    const book = lookup.books.get(source.bookId);
    return <span key={id}><FileText size={14} />{book?.title || '来源'} · {sourcePageLabel(source)}{source.printedPage ? ` / 书页 ${source.printedPage}` : ''}</span>;
  })}</div>;
  const bookSectionList = () => {
    const dictionary = selectedBook === SHOGAKUKAN_BOOK_ID;
    const sections = bookSections.filter(section => section.bookId === selectedBook);
    if (dictionary && !sections.length) return null;
    return <div className="book-section-library">
      <div className="section-heading"><h2>{dictionary ? '附录' : '教材栏目'}</h2>{!dictionary && <span className="muted">前言、目录与单元内容</span>}</div>
      <div className="lesson-list">{sections.map(section => <button key={section.id} onClick={() => setBookSectionId(section.id)}>
        <FileText size={19}/><span><strong>{section.title}</strong><small>{labels[section.status]} · {section.sourceIds.flatMap(id => {
          const source = lookup.sources.get(id);
          return source ? [sourcePageLabel(source)] : [];
        }).join('、')}</small></span><ChevronRight size={19}/>
      </button>)}</div>
      {!sections.length && <p className="muted">本书其他栏目尚待整理或导入。</p>}
    </div>;
  };
  const entryHeading = (word: Entry) => <div className="section-heading">
    <span className="badge">{word.type === 'grammar' ? '语法' : '词汇'} · {labels[word.status]} {entryLevels(word).join(' / ')}</span>
    {favoriteButton(word)}
  </div>;
  const entryContent = (word: Entry) => {
    const blocks = word.textbookContents ?? [];
    const blockSources = new Set(blocks.flatMap(block => block.sourceIds));
    const otherSources = word.sourceIds.filter(id => !blockSources.has(id));
    const examples = (rows: Entry['examples'], label: string) => rows.map((example, index) => <div className="example" key={index}>
      <div lang="ja">{example.japanese}<button className="icon-button" aria-label={label} onClick={() => run(() => speak(example.japanese))}><Volume2 size={16}/></button></div>
      <small>{example.chinese}</small>
    </div>);
    return <>
      <h3>{blocks.length ? '综合说明' : '讲解'}</h3>
      <h3>{word.meaning}</h3>
      {word.explanation && <p className="detail-explanation">{word.explanation}</p>}
      {word.level && word.levelSource && <p className="muted">等级来源：{word.levelSource}</p>}
      {examples(word.examples, '朗读例句')}
      {blocks.length > 0 && <div className="textbook-contents">{blocks.map(block => {
        const book = lookup.books.get(block.bookId);
        const blockLesson = content.lessons.find(lesson => lesson.id === block.lessonId);
        const blockLevels = selectedBookId(block.bookId) ? entryLevels(word, block.bookId).join(' / ') : '';
        return <section className="textbook-content" key={block.id} aria-label={book?.title || '教材内容'}>
          <div className="section-heading"><h3>{book?.title}</h3><span className="badge">{labels[block.status]}{blockLevels && ` · ${blockLevels}`}</span></div>
          {blockLesson && <p className="muted">第 {blockLesson.number} 课 · {blockLesson.title}</p>}
          {block.reading && <div className="reading">{block.reading}</div>}
          <h4>{block.meaning}</h4>
          {block.explanation && <p className="detail-explanation">{block.explanation}</p>}
          {examples(block.examples, '朗读教材例句')}
          <h4>{block.bookId === SHOGAKUKAN_BOOK_ID ? '词典出处' : '教材出处'}</h4>{sources(block.sourceIds)}
        </section>;
      })}</div>}
      {(otherSources.length > 0 || !blocks.length) && <><h4>{blocks.length ? '其他教材出处' : '教材出处'}</h4>{sources(otherSources)}</>}
      {requiredMissing.length > 0 && <p className="textbook-pending warning">备份所需内容包尚未齐备：{requiredMissing.map(pack => pack.title || pack.id).join('、')}。</p>}
    </>;
  };
  const entryRow = (e: Entry) => <button className="entry-row" key={e.id} onClick={() => openEntry(e)}><span><strong lang="ja">{e.term}</strong>{profile.settings.furigana && e.reading && <small>{e.reading}</small>}</span><span className="entry-meaning">{e.meaning}</span><span className="badge">{masteredIds.has(e.id) ? '已掌握' : entryLevels(e, tab === 'search' ? filterBook : undefined).join(' / ') || (e.type === 'grammar' ? '语法' : '词汇')}</span><ChevronRight size={17}/></button>;
  const richText = (text: string): ReactNode => {
    let links = termLinks.get(text);
    if (links === undefined) {
      const terms = unambiguousTerms(text,linkableEntries);
      links = terms.length ? { expression: new RegExp(`(${terms.map(e => e.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g'), byTerm: new Map(terms.map(e => [e.term, e])) } : null;
      termLinks.set(text, links);
    }
    if (!links) return text;
    const { byTerm } = links;
    return text.split(links.expression).map((part, i) => { const e = byTerm.get(part); return e ? <button className="inline-term" key={i} onClick={() => openEntry(e)}>{part}</button> : part; });
  };
  const wrongIds = new Set(profile.answers.filter(a => !a.correct).map(a => a.quizId));
  const entryHits = useMemo(() => searchEntries(searchIndex, { query, book: filterBook, level: filterLevel, type: filterType }), [searchIndex, query, filterBook, filterLevel, filterType]);
  const hits = useMemo(() => {
    if (filterStatus === 'all') return entryHits;
    const ids = new Set(filterStatus === 'favorites' ? profile.favorites : profile.masteredEntryIds);
    return entryHits.filter(entry => ids.has(entry.id) !== (filterStatus === 'unmastered'));
  }, [entryHits, filterStatus, profile.masteredEntryIds, profile.favorites]);
  const searchResultsPage = useMemo(() => paginateSearch(hits, searchPage), [hits, searchPage]);
  const readingHits = useMemo(() => searchReading(searchIndex, query, filterBook), [searchIndex, query, filterBook]);
  const bodyHits = readingHits.bodies;
  const bookSectionHits = readingHits.sections;
  const openBodyHit = (l: Lesson, index: number) => { openLesson(l, index); run(() => setLessonProgress(l.id,index)); };
  const nav = [{ id: 'today' as const, icon: Home, title: '今日学习' }, { id: 'books' as const, icon: BookOpen, title: '我的教材' }, { id: 'search' as const, icon: Search, title: '知识检索' }, { id: 'me' as const, icon: Settings2, title: '我的' }];
  if (!ready || initialPacks === null || initialPacks.some(target => !satisfiesPack(packs, target))) return <div className="loading"><Flower2 size={40}/><h2>日和</h2><p>正在打开你的自习室…</p>{toast && <p role="alert">{toast}</p>}</div>;
  return <div className="app-shell">
    <aside className="sidebar"><a className="brand" href="#" onClick={e => { e.preventDefault(); setTab('today'); }}><span className="brand-mark">日</span><span>日和<small>日语自习室</small></span></a><p className="nav-label">每天一点，日语渐长。</p><nav>{nav.map(n => <button key={n.id} className={tab === n.id ? 'active' : ''} onClick={() => setTab(n.id)}><n.icon size={21}/><span>{n.title}</span>{tab === n.id && <span className="nav-dot"/>}</button>)}</nav><div className="sidebar-foot"><span className="offline-dot"/> 本地学习 · 离线可用<p>把零碎的时间，<br/>留给一点点进步。</p><span className="tiny">日和 / HIYORI</span></div></aside>
    <main><header className="topbar"><span>わたしの日本語ノート</span><span className="local-pill"><span className="offline-dot"/> 数据保存在此设备</span></header>
      {(unavailableEntries.length + unavailableLessons.length + unavailableQuizzes.length + requiredMissing.length > 0) && <div className="warning missing-content" role="status">部分记录对应的教材尚未安装：{requiredMissing.length > 0 && <>需要内容包 {requiredMissing.map(p => `${p.title || p.id} ≥ ${p.version}`).join('、')}；</>}{unavailableEntries.length} 个知识条目、{unavailableLessons.length} 课进度、{unavailableQuizzes.length} 道题。记录已保留。<button className="text-button" onClick={() => {setTab('me');setMyView('data');}}>前往导入内容包 <ArrowRight size={14}/></button></div>}
      {tab === 'today' && <><div className="page-heading"><div><div className="eyebrow">小さな一歩、毎日。</div><h1>今天，也学一点日语。</h1><p>不必一口气学完。留出几分钟，让记忆慢慢生根。</p></div><div className="date-block"><span>{new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric'}).format(new Date())}</span><small>{new Intl.DateTimeFormat('zh-CN',{weekday:'long'}).format(new Date())}</small></div></div>
        <div className="study-path"><div className="path-switch" aria-label="学习路径"><button className={path === 'course' ? 'selected' : ''} onClick={() => setPath('course')}>课程复习</button><button className={path === 'jlpt' ? 'selected' : ''} onClick={() => setPath('jlpt')}>JLPT 查漏</button></div>{path === 'jlpt' ? <label>目标 <select aria-label="复习目标等级" value={profile.settings.targetLevel} onChange={e => run(() => updateSettings({targetLevel:e.target.value}))}>{['N5','N4','N3','N2','N1'].map(l => <option key={l}>{l}</option>)}</select><small>包含更基础等级；未标级条目可在课程中复习</small></label> : <span className="muted">按已校对教材知识复习</span>}</div>
        <section className="hero"><div className="hero-copy"><span className="kicker"><Sparkles size={15}/> 碎片时间，刚刚好</span><h2>留出 {minutes} 分钟学日语</h2><p>先回忆，再揭晓。把学过的内容<br className="desktop-break"/>变成真正记得的知识。</p><div className="minute-select">{[3,5,10].map(m => <button key={m} className={minutes === m ? 'selected' : ''} aria-pressed={minutes === m} onClick={() => {setMinutes(m); run(() => updateSettings({defaultMinutes:m}));}}>{m} 分钟</button>)}</div><div className="study-plan" aria-live="polite"><div className="plan-counts">复习 <strong>{studyPlan.reviewCount}</strong> 张 <span>·</span> 新学 <strong>{studyPlan.newCount}</strong> 张</div><div className="plan-estimate">预计 {formatDuration(studyPlan.estimatedSeconds)} <span>／ {minutes} 分钟预算</span></div><div className="plan-quota">今日还可新学 {studyPlan.dailyNewRemaining} 张</div><p className="plan-reason">{planReason}</p><small>按复习 20 秒／张、新卡 45 秒／张估算；不计时，不强制结束。</small></div><button className="primary light" disabled={busy || !studyPlan.entryIds.length} onClick={() => beginReview(availableEntries.map(e => e.id))}>{unfinishedSession ? '开始新一轮复习' : '开始今日复习'} <ArrowRight size={18}/></button>{unfinishedSession && <><p className="replace-session-note">新安排会替换未完成队列，已提交记录保留。</p><button className="hero-resume" onClick={() => {setRevealed(false);setReviewing(true);}}>继续未完成的卡片 · {currentSession!.minutes} 分钟预算 · 剩余 {remainingSessionCount} 张</button></>}{quizSession && quizSession.index < quizSession.quizIds.length && <button className="hero-resume" onClick={() => setShowQuiz(true)}>继续未完成的测验 · {quizSession.index}/{quizSession.quizIds.length}</button>}</div><div className="hero-art" aria-hidden="true"><span className="art-circle"/><span className="vertical-ja">少しずつ、<br/>自分のペースで。</span><div className="art-card"><span>きょうのことば</span><strong>学ぶ</strong><small>まなぶ</small><hr/><span>让学习成为日常</span></div><Flower2 className="art-flower" size={88} strokeWidth={0.8}/></div></section>
        <div className="stat-grid"><div className="stat"><span><Clock3 size={18}/> 到期复习</span><strong>{due}<small> 张</small></strong><p>与旧知识再见一面</p></div><div className="stat"><span><Library size={18}/> 可学新卡</span><strong>{newCount}<small> 张</small></strong><p>每日上限 {profile.settings.dailyNewLimit} 张</p></div><div className="stat"><span><Check size={18}/> 已完成复习</span><strong>{profile.reviews.length}<small> 次</small></strong><p>每一次回忆都算数</p></div></div>
        <div className="section-heading"><h2>接着上次的脚步</h2><button className="text-button" onClick={() => setTab('books')}>全部教材 <ArrowRight size={15}/></button></div>{lastLesson ? <button className="continue-card" onClick={() => openLesson(lastLesson)}><div className="book-mini">日本語<small>{String(lastLesson.number).padStart(2,'0')}</small></div><div><span className="eyebrow">{content.books.find(b => b.id === lastLesson.bookId)?.title}</span><h3>第 {lastLesson.number} 课 · {lastLesson.title}</h3><p>{`${lastLesson.sections.length} 个学习栏目 · ${labels[lastLesson.status]}`}</p></div><span className="circle-arrow"><ArrowRight size={21}/></span></button> : <Empty title="你的教材正在等待入席" text="在「我的」中导入内容包，就能开始逐课学习。"/>}
        <div className="gentle-note"><Flower2 size={21}/><span>今日一语</span><p lang="ja">継続は力なり。<small>坚持会成为力量。</small></p></div></>}
      {tab === 'books' && <><PageHeading eyebrow="LIBRARY / 教材书架" title={lesson ? (isLevelGroup(lesson) ? lesson.title : `第 ${lesson.number} 课`) : '把教材，读成自己的。'} text={lesson ? lesson.title : '从一课开始，按自己的节奏向前。'}/>{lesson ? <><button className="text-button back" onClick={goBack}><ArrowLeft size={16}/>返回教材目录</button><div className="lesson-info"><span className="badge">{labels[lesson.status]}</span></div><div className="section-tabs">{lesson.sections.map((s,i) => <button key={s.id} className={i === section ? 'active' : ''} onClick={() => { setSection(i); run(() => setLessonProgress(lesson.id,i)); }}>{s.title}</button>)}</div>{lesson.sections[section] && <article className="reading-paper"><div className="section-heading"><h2>{lesson.sections[section].title}</h2><button className="icon-button" aria-label="朗读本节" onClick={() => run(() => speak(lesson.sections[section].text))}><Volume2 size={20}/></button></div><div className="reading-text" lang="ja">{richText(lesson.sections[section].text)}</div>{sources(lesson.sections[section].sourceIds)}</article>}<div className="section-heading"><h2>本课知识</h2><button className="text-button" disabled={busy} onClick={() => beginReview(lesson.entryIds)}>复习本课 <ArrowRight size={16}/></button></div><div className="entry-list">{(ids => content.entries.filter(e => ids.has(e.id)))(new Set(lesson.entryIds)).map(entryRow)}</div>{(lesson.quizIds.length > 0 || lesson.sections.length > 0) && <div className="lesson-actions"><button className="secondary" onClick={() => beginQuiz(content.quizzes.filter(q => lesson.quizIds.includes(q.id)))}>本课小测验</button><button className="primary" disabled={busy} onClick={() => run(() => completeLesson(lesson.id, section),'本课已完成，词汇和语法已标为掌握')}>标记学完 <Check size={17}/></button></div>}</> : <><div className="book-grid">{content.books.map((b,i) => <button key={b.id} className={`book-card ${selectedBook === b.id ? 'selected' : ''} color-${i%4}`} onClick={() => setBookId(b.id)}><span className="book-number">{String(i+1).padStart(2,'0')}</span><BookOpen size={24}/><h3>{b.title}</h3><small>{b.id === SHOGAKUKAN_BOOK_ID ? '电子词典' : <>{content.lessons.filter(l => l.bookId === b.id).length} {selectedBookId(b.id) ? '个等级' : '课'}</>} · {bookEntryCount(b.id)} 个词条{b.id !== SHOGAKUKAN_BOOK_ID && ` · ${b.pageCount} 页原书`}</small></button>)}</div>{selectedBook === SHOGAKUKAN_BOOK_ID ? <><section className="panel reference-library"><h2>已收录 {bookEntryCount(selectedBook)} 个词条</h2><button className="secondary" onClick={() => {setFilterBook(selectedBook);setQuery('');setFilterLevel('');setFilterType('');setFilterStatus('all');setTab('search');}}>查看词典词条 <ArrowRight size={16}/></button></section>{bookSectionList()}</> : <>{!selectedBookIsReference && bookSectionList()}<div className="section-heading"><h2>{selectedBookIsReference ? 'JLPT 等级目录' : '课次目录'}</h2><span className="muted">已整理内容如实展示</span></div><div className="lesson-list">{content.lessons.filter(l => l.bookId === selectedBook && !l.id.startsWith('organized-')).map(l => <button key={l.id} onClick={() => openLesson(l)}><span className="lesson-number">{lessonNumberLabel(l)}</span><span><strong>{l.title}</strong><small>{labels[l.status]}</small></span>{profile.lessonProgress[l.id]?.completed ? <Check size={19}/> : <ChevronRight size={19}/>}</button>)}</div>{!content.lessons.some(l => l.bookId === selectedBook && !l.id.startsWith('organized-')) && (bookEntryCount(selectedBook) > 0 ? <section className="panel reference-library"><h2>已整理 {bookEntryCount(selectedBook)} 个参考词条</h2><p className="muted">词汇和语法按独立词条整理，可查看讲解、例句与页码出处。当前只覆盖已导入批次。</p><button className="secondary" onClick={() => {setFilterBook(selectedBook);setQuery('');setFilterLevel('');setFilterType('');setFilterStatus('all');setTab('search');}}>查看本书词条 <ArrowRight size={16}/></button></section> : !bookSections.some(s => s.bookId === selectedBook) ? <Empty title="这本教材还在整理中" text="原书已登记，尚无可以学习的课次或参考词条。请留意后续内容包。"/> : null)}</>}</>}</>}
      {tab === 'search' && <><PageHeading eyebrow="KNOWLEDGE / 随手查一查" title="把不熟悉，变成熟悉。" text="词汇、语法与例句，从不同教材找到彼此的联系。"/><div className="search-box"><Search size={22}/><input aria-label="搜索词汇或语法" placeholder="输入日文、假名或中文释义…" value={query} onChange={e => setQuery(e.target.value)}/>{query && <button aria-label="清空搜索" className="icon-button" onClick={() => setQuery('')}><X size={18}/></button>}</div><div className="filter-row"><select aria-label="教材筛选" value={filterBook} onChange={e => setFilterBook(e.target.value)}><option value="">全部教材</option>{content.books.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}</select><select aria-label="等级筛选" value={filterLevel} onChange={e => setFilterLevel(e.target.value)}><option value="">全部等级</option>{['N5','N4','N3','N2','N1'].map(l => <option key={l}>{l}</option>)}</select><select aria-label="类型筛选" value={filterType} onChange={e => setFilterType(e.target.value)}><option value="">词汇与语法</option><option value="vocabulary">词汇</option><option value="grammar">语法</option></select><select aria-label="学习状态筛选" value={filterStatus} onChange={e => setFilterStatus(e.target.value as SearchStatus)}><option value="all">全部</option><option value="mastered">已掌握</option><option value="unmastered">未掌握</option><option value="favorites">收藏</option></select></div>{(() => { return <><div className="section-heading" ref={searchHeading}><h2>{query ? '检索结果' : '知识索引'}</h2><span className="muted search-result-count">{hits.length} 个条目</span></div><div className="entry-list">{searchResultsPage.entries.map(e => <div className="entry-result" key={e.id}>{entryRow(e)}<div className="entry-result-actions">{favoriteButton(e, `收藏：${e.term}`)}<button className={`mastery-shortcut ${masteredIds.has(e.id) ? 'is-mastered' : ''}`} disabled={busy} aria-label={`${masteredIds.has(e.id) ? '撤销已掌握' : '标为已掌握'}：${e.term}`} onClick={() => markMastered(e.id,!masteredIds.has(e.id))}>{masteredIds.has(e.id) ? <><Check size={15}/>撤销已掌握</> : '标为已掌握'}</button></div></div>)}</div>{hits.length > SEARCH_PAGE_SIZE && <div className="button-row search-pagination" role="navigation" aria-label="检索分页"><button className="secondary" disabled={searchResultsPage.page === 0} onClick={() => changeSearchPage(searchResultsPage.page - 1)}>上一页</button><span role="status">第 {searchResultsPage.page + 1} / {searchResultsPage.pages} 页 · 显示 {searchResultsPage.start}–{searchResultsPage.end} / {searchResultsPage.total} 个条目</span><button className="secondary" disabled={searchResultsPage.page + 1 === searchResultsPage.pages} onClick={() => changeSearchPage(searchResultsPage.page + 1)}>下一页</button></div>}{!hits.length && <Empty title={filterStatus === 'mastered' ? '暂无符合条件的已掌握词条' : filterStatus === 'unmastered' ? '暂无符合条件的未掌握词条' : filterStatus === 'favorites' ? '暂无符合条件的收藏词条' : '暂时没有找到'} text={filterStatus === 'all' ? '试试假名、中文释义，或者放宽筛选条件。部分教材仍在整理中。' : '可以切换到「全部」，或调整关键词和筛选条件。'}/>}</>; })()}{filterStatus === 'all' && normalizeSearch(query) && <><div className="section-heading"><h2>教材正文</h2><span className="muted">{bodyHits.length === 30 ? '前 30' : bodyHits.length} 个段落</span></div><p className="muted">按教材筛选，覆盖课文与练习；正文尚无统一 JLPT 等级或词条类型标记。</p><div className="body-hits">{bodyHits.map(hit => <button key={`${hit.lesson.id}-${hit.section.id}`} onClick={() => openBodyHit(hit.lesson,hit.index)}><span className="eyebrow">{content.books.find(b => b.id === hit.lesson.bookId)?.title} · 第 {hit.lesson.number} 课</span><strong>{hit.lesson.title} / {hit.section.title}</strong><p lang="ja">{searchSnippet(hit.section.text,query)}</p><span className="text-button">打开这一段 <ArrowRight size={14}/></span></button>)}</div>{bookSectionHits.length > 0 && <><div className="section-heading"><h2>教材栏目</h2><span className="muted">{bookSectionHits.length === 30 ? '前 30' : bookSectionHits.length} 个栏目</span></div><div className="body-hits book-section-hits">{bookSectionHits.map(s => <button key={s.id} onClick={() => setBookSectionId(s.id)}><span className="eyebrow">{content.books.find(b => b.id === s.bookId)?.title} · 教材栏目</span><strong>{s.title}</strong><p lang="ja">{searchSnippet(s.text,query)}</p><span className="text-button">打开这一段 <ArrowRight size={14}/></span></button>)}</div></>}{!bodyHits.length && !bookSectionHits.length && <p className="muted">已整理教材正文中暂无匹配段落。</p>}</>}</>}
      {tab === 'me' && <><PageHeading eyebrow="MY SPACE / 我的学习角落" title="每一点进步，都留在这里。" text="收藏灵感，照顾记忆，也为学习记录留一份备份。"/><div className="section-tabs">{[['settings','学习设置'],['favorites','收藏与笔记'],['mistakes','错题本'],['data','内容与备份']].map(([id,label]) => <button key={id} className={myView === id ? 'active' : ''} onClick={() => setMyView(id)}>{label}</button>)}</div>
        {myView === 'settings' && <section className="panel settings-panel">
          <h2>按自己的节奏学习</h2>
          <label>外观模式
            <select value={theme} onChange={e => {
              const nextTheme = e.target.value as ThemePreference;
              run(() => updateSettings({ theme: nextTheme }));
            }}>
              <option value="light">白天模式</option>
              <option value="dark">黑夜模式</option>
              <option value="system">跟随系统</option>
            </select>
          </label>
          <label>每日新卡上限<input type="number" min="0" max="100" value={profile.settings.dailyNewLimit} onChange={e => { const v = Number(e.target.value); if(Number.isInteger(v) && v >= 0 && v <= 100) run(() => updateSettings({dailyNewLimit:v})); }}/></label>
          <label>目标等级<select value={profile.settings.targetLevel} onChange={e => run(() => updateSettings({targetLevel:e.target.value}))}>{['N5','N4','N3','N2','N1'].map(l => <option key={l}>{l}</option>)}</select></label>
          <label>起始课次<select value={profile.settings.startLessonId || ''} onChange={e => run(() => updateSettings({startLessonId:e.target.value}))}><option value="">从第一课开始</option>{content.lessons.filter(l => !selectedBookId(l.bookId) || !l.id.startsWith('organized-')).map(l => <option key={l.id} value={l.id}>{content.books.find(b => b.id === l.bookId)?.title} · 第{l.number}课</option>)}</select></label>
          <label>显示词汇读音<input type="checkbox" checked={profile.settings.furigana} onChange={e => run(() => updateSettings({furigana:e.target.checked}))}/></label>
          <div className="voice-note"><Headphones size={20}/><p>{voice}<small>离线点读需在系统「文字转语音」设置中安装日语离线语音包。</small></p></div>
        </section>}
        {myView === 'favorites' && <><div className="entry-list">{content.entries.filter(e => profile.favorites.includes(e.id) || profile.notes[e.id]).map(entryRow)}</div>{!content.entries.some(e => profile.favorites.includes(e.id) || profile.notes[e.id]) && <Empty title="留住想再看一眼的知识" text="打开任一知识条目，点击收藏或记下你的理解。"/>}</>}
        {myView === 'mistakes' && <section className="panel"><div className="section-heading"><h2>错题重练</h2><button className="primary" disabled={!wrongIds.size} onClick={() => beginQuiz(content.quizzes.filter(q => wrongIds.has(q.id)))}>开始重练 <ArrowRight size={16}/></button></div><p className="muted">测验只记录答题结果，不改变卡片记忆状态。</p>{content.quizzes.filter(q => wrongIds.has(q.id)).map(q => <div className="mistake" key={q.id}>{q.prompt}</div>)}{!wrongIds.size && <Empty title="还没有错题" text="完成课后小测验后，需要再练的题目会保存在这里。"/>}</section>}
        {myView === 'data' && <><section className="panel"><div className="section-heading"><h2>已安装内容包</h2><label className="secondary file-button"><Upload size={16}/> 导入内容包<input type="file" accept=".zip,.hiyori" disabled={busy} onChange={e => { const f=e.target.files?.[0]; if(f) run(async () => {notify(await importContentPack(f));setMissing([]);}); e.target.value=''; }}/></label></div><p className="muted">先校验再安装。校验失败时保留现有内容与学习记录。</p>{packs.map(p => <div className="pack" key={p.id}><BookOpen size={20}/><div><strong>{p.title}</strong><small>{p.id} · v{p.version}</small></div><span className="badge">已安装</span></div>)}{!packs.length && <p className="muted">尚未安装内容包。</p>}{missing.length > 0 && <p className="warning">备份所需内容包尚未安装：{missing.join('、')}。学习记录已保留。</p>}</section><section className="panel"><h2>学习记录备份</h2><p className="muted">备份收藏、笔记、进度和复习记录。内容包需另行保存。恢复会覆盖此设备当前记录，恢复前自动保留快照。</p><div className="button-row"><button className="secondary" disabled={busy} onClick={() => run(async () => saveDownload(await exportBackup(),`日和-学习备份-${new Date().toISOString().slice(0,10)}.zip`),'备份已导出')}><ArrowDownToLine size={16}/>导出备份</button><label className="secondary file-button"><Upload size={16}/>恢复备份<input type="file" accept=".zip" disabled={busy} onChange={e => {setRestoreFile(e.target.files?.[0] || null); e.target.value='';}}/></label><button className="text-button" disabled={busy} onClick={() => run(() => undoRestore(),'已恢复到覆盖前的记录')}>撤销最近一次恢复</button></div></section></>}
      </>}
      <footer className="page-footer"><Flower2 size={14}/><span>日和 · 按自己的节奏，学会每一句。</span></footer>
    </main><nav className="bottom-nav">{nav.map(n => <button key={n.id} className={tab === n.id ? 'active' : ''} onClick={() => setTab(n.id)}><n.icon size={21}/><span>{n.title}</span></button>)}</nav>
    {bookSection && <Modal title={bookSection.bookId === SHOGAKUKAN_BOOK_ID ? '词典附录' : '教材栏目'} onClose={() => setBookSectionId('')}><article className="reading-paper book-section-reading"><div className="section-heading"><h2>{bookSection.title}</h2><button className="icon-button" aria-label="朗读教材栏目" onClick={() => run(() => speak(bookSection.text))}><Volume2 size={20}/></button></div><p className="muted">{content.books.find(b => b.id === bookSection.bookId)?.title} · {labels[bookSection.status]}</p><div className="reading-text" lang="ja">{richText(bookSection.text)}</div>{sources(bookSection.sourceIds)}</article></Modal>}
    {entry && <Modal title="知识手记" onClose={goBack}>
      <div className="entry-detail">
        {entryHeading(entry)}
        <h2 lang="ja">{entry.term}<button className="icon-button" aria-label="朗读词语" onClick={() => run(() => speak(entry.term))}><Volume2 size={22}/></button></h2>
        {entry.reading && <div className="reading">{entry.reading}</div>}
        <div className="detail-mastery">
          <span className={masteredIds.has(entry.id) ? 'mastery-state' : 'muted'}>{masteredIds.has(entry.id) ? '已掌握 · 不再参与复习' : '未标记掌握'}</span>
          <button className="secondary" disabled={busy} onClick={() => markMastered(entry.id,!masteredIds.has(entry.id))}>{masteredIds.has(entry.id) ? '撤销已掌握' : '标为已掌握'}</button>
        </div>
        {entryContent(entry)}
        <h4>我的笔记</h4>
        <textarea aria-label="我的笔记" key={entry.id} defaultValue={profile.notes[entry.id] || ''} placeholder="写下你的联想、理解或易错点…" onBlur={e => run(() => saveNote(entry.id,e.target.value),'笔记已保存')}/>
        <small className="muted">离开输入框时自动保存</small>
      </div>
    </Modal>}
    {reviewing && currentSession && <Modal key={currentSession.index} title="专注复习" onClose={() => setReviewing(false)}
      footer={revealed && reviewEntry?.status === 'verified' && <div className="review-feedback">
        <p className="muted">这次回忆感觉如何？</p>
        <div className="rating-grid">{(['忘记','困难','记得','轻松'] as const).map((rating, index) => <button key={rating} disabled={busy} className={`rating rating-${index}`} onClick={() => run(async () => { await rateCard(reviewEntry.id,(index+1) as 1|2|3|4); setRevealed(false); })}>{rating}</button>)}</div>
      </div>}
    >{reviewEntry?.status === 'verified' ? <div className="review-card">
      <div className="section-heading"><span className="muted">{currentSession.index + 1} / {currentSession.entryIds.length}</span><span className="badge">{currentSession.minutes} 分钟预算</span></div>
      {currentSession.planned && <div className="session-plan">本轮安排：复习 {currentSession.planned.reviewCount} 张 · 新学 {currentSession.planned.newCount} 张<br/><span>预计 {formatDuration(currentSession.planned.estimatedSeconds)}，不计时，不强制结束</span></div>}
      <div className="progress-track"><i style={{width:`${(currentSession.index + 1) / currentSession.entryIds.length * 100}%`}}/></div>
      <p className="eyebrow">试着回忆它的意思</p>
      <h2 lang="ja">{reviewEntry.term}</h2>
      {reviewEntry.type === 'vocabulary' && <div className="review-example">
        {reviewExample ? <>
          <p lang="ja">{reviewExample.japanese}</p>
          {revealed && reviewExample.chinese && <p className="muted">{reviewExample.chinese}</p>}
        </> : <p className="muted">暂无对应教材例句</p>}
      </div>}
      {revealed ? <>
        {reviewEntry.reading && <p className="reading" lang="ja">{reviewEntry.reading}</p>}
        <button className="text-button" onClick={() => run(() => speak(reviewEntry.term))}><Volume2 size={17}/>听一听</button>
        <div className="entry-detail review-answer">
          {entryHeading(reviewEntry)}
          {entryContent(reviewEntry)}
          {profile.notes[reviewEntry.id] && <><h4>我的笔记</h4><p className="detail-explanation">{profile.notes[reviewEntry.id]}</p></>}
        </div>
      </> : <>
        <p className="muted">先在心里说出答案，再揭晓。</p>
        <button className="primary reveal" onClick={() => setRevealed(true)}>揭晓答案</button>
      </>}
      <button className="secondary mastered-review" disabled={busy} onClick={() => markMastered(reviewEntry.id,true)}><Check size={17}/>已掌握，不再复习</button>
      <button className="text-button finish" onClick={() => run(async () => { await endSession(); setReviewing(false); })}>结束本次学习</button>
    </div> : currentSession.entryIds.length === 0 ? <Empty title="本轮没有安排卡片" text="返回首页查看当前可安排的任务；空队列不计作完成。"/> : currentSession.index < currentSession.entryIds.length ? <MissingStudyContent onClose={() => setReviewing(false)} onImport={() => {setReviewing(false);setTab('me');setMyView('data');}}/> : <div className="session-done"><Flower2 size={48}/><h2>这一小步，完成了。</h2><p>让记忆休息一下，下次再见。</p><button className="primary" onClick={() => run(async () => {await endSession(); setReviewing(false);})}>回到自习室 <Check size={18}/></button></div>}</Modal>}
    {showQuiz && <Modal title="练习一下" onClose={closeQuiz}>{quiz && quiz.status === 'verified' ? <div className="quiz"><span className="eyebrow">{quizIndex+1} / {(quizSession?.quizIds.length || 0)} · {quiz.type === 'choice' ? '选择题' : '填空题'}</span>{quiz.supplemental && <p className="muted">补充练习 · 答案已校对</p>}<h2 lang="ja">{quiz.prompt}</h2>{quiz.type === 'choice' ? <div className="quiz-options">{quiz.options?.map((o,i) => <button key={i} disabled={result !== null} className={answer === o ? 'chosen' : ''} onClick={() => chooseAnswer(o)}><span>{String.fromCharCode(65+i)}</span>{o}</button>)}</div> : <input key={quizKey} ref={answerInput} aria-label="填写答案" className="cloze-input" defaultValue={answer}
      disabled={result !== null} placeholder="输入你的答案" autoCorrect="off" autoCapitalize="none" spellCheck={false}
      onCompositionStart={() => { cancelDraftWrite(); setComposingAnswer(true); }}
      onCompositionEnd={e => { setComposingAnswer(false); setAnswer(e.currentTarget.value); }}
      onChange={e => {
        if (!composingAnswer && !(e.nativeEvent as InputEvent).isComposing) setAnswer(e.currentTarget.value);
      }}/>} {result === null ? <button className="primary" disabled={composingAnswer || !answer.trim() || busy} onClick={() => { cancelDraftWrite(); run(async () => { await submitAnswer(quiz.id,answer); sessionStorage.removeItem(draftKey); }); }}>检查答案 <Check size={17}/></button> : <><div className={`answer-result ${result ? 'correct' : ''}`}><strong>{result ? '答对了，记得很清楚。' : '再看一眼，下一次会更熟悉。'}</strong><p>答案：{quiz.answers.join(' / ')}</p>{quiz.explanation && <p>{quiz.explanation}</p>}</div><button className="primary" disabled={busy} onClick={() => { cancelDraftWrite(); run(() => updateQuizSession({index:quizIndex+1,answer:'',result:null})); }}>下一题 <ArrowRight size={17}/></button></>}{sources(quiz.sourceIds)}</div> : quizSession && quizIndex < quizSession.quizIds.length ? <MissingStudyContent onClose={() => setShowQuiz(false)} onImport={() => {setShowQuiz(false);setTab('me');setMyView('data');}}/> : <div className="session-done"><Check size={40}/><h2>{(quizSession?.quizIds.length || 0) ? '练习完成' : '暂无可自动评分的题目'}</h2><p>{(quizSession?.quizIds.length || 0) ? '答题结果已保存，错题可以随时重练。' : '仅已核对题目和答案会进入练习。'}</p><button className="primary" onClick={() => { cancelDraftWrite(); run(async () => {await endQuizSession();setShowQuiz(false);}); }}>返回学习</button></div>}</Modal>}
    {restoreFile && <Modal title="覆盖恢复学习记录" onClose={() => setRestoreFile(null)}><p>将从「{restoreFile.name}」恢复记录，覆盖此设备的进度、收藏、笔记及复习状态。当前数据会先保存为可回滚快照。</p><div className="button-row"><button className="secondary" onClick={() => setRestoreFile(null)}>取消</button><button className="primary" disabled={busy} onClick={() => run(async () => {const r=await restoreBackup(restoreFile); setMissing(r.missingPacks); setRestoreFile(null); notify(r.missingPacks.length ? '记录已恢复，请补装缺少的内容包' : '学习记录已恢复');})}>确认覆盖恢复</button></div></Modal>}
    {toast && <div className="toast" role="status">{toast}<button className="icon-button" aria-label="关闭提示" onClick={() => setToast('')}><X size={17}/></button></div>}
    {busy && <div className="busy-indicator" role="status">正在处理，请稍候…</div>}
  </div>;
}
function formatDuration(seconds: number) {
  const minutes=Math.floor(seconds/60), remainder=seconds%60;
  return `${minutes} 分 ${remainder} 秒`;
}
function MissingStudyContent({onClose,onImport}:{onClose:()=>void;onImport:()=>void}) {
  return <div className="session-done"><BookOpen size={42}/><h2>这一步的教材内容暂不可用</h2><p>可能缺少内容包，或该条目正在重新校对。当前位置与已提交结果已保留，补装内容后可以继续。</p><div className="button-row"><button className="secondary" onClick={onClose}>保留进度并返回</button><button className="primary" onClick={onImport}>前往导入内容包 <ArrowRight size={16}/></button></div></div>;
}
function searchSnippet(text: string, query: string) {
  const match = normalizeSearch(text).indexOf(normalizeSearch(query));
  let low=0, high=text.length;
  while(low < high){const middle=Math.floor((low+high)/2);if(normalizeSearch(text.slice(0,middle)).length < match)low=middle+1;else high=middle;}
  const start=Math.max(0,low-28), end=Math.min(text.length,low+query.length+95);
  return `${start ? '…' : ''}${text.slice(start,end).replace(/\s+/g,' ')}${end < text.length ? '…' : ''}`;
}
function PageHeading({eyebrow,title,text}:{eyebrow:string;title:string;text:string}) { return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{text}</p></div></div>; }
function Empty({title,text}:{title:string;text:string}) { return <div className="empty"><BookOpen size={30} strokeWidth={1.3}/><h3>{title}</h3><p>{text}</p></div>; }
function Modal({title,onClose,children,footer,wide=false}:{title:string;onClose:()=>void;children:ReactNode;footer?:ReactNode;wide?:boolean}) {
  const node = useRef<HTMLElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const old=document.body.style.overflow; const previous=document.activeElement as HTMLElement | null;
    document.body.style.overflow='hidden'; node.current?.focus();
    const keyboard=(e:KeyboardEvent)=>{
      if(e.isComposing) return;
      if(e.key==='Escape'){e.stopImmediatePropagation();close.current();}
      if(e.key==='Tab'){
        const items=Array.from(node.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]') || []).filter(el => el.offsetParent !== null);
        const first=items[0], last=items.at(-1);
        if(!first){e.preventDefault();return;}
        if(e.shiftKey && (document.activeElement===first || document.activeElement===node.current)){e.preventDefault();last?.focus();}
        else if(!e.shiftKey && (document.activeElement===last || document.activeElement===node.current)){e.preventDefault();first.focus();}
      }
    };
    node.current?.addEventListener('keydown',keyboard);
    const dialog=node.current;
    return()=>{document.body.style.overflow=old;dialog?.removeEventListener('keydown',keyboard);previous?.focus({ preventScroll: true });};
  },[]);
  return <div className="modal-overlay" onClick={onClose}><section ref={node} tabIndex={-1} className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}><header><span>{title}</span><button className="icon-button" aria-label="关闭" onClick={onClose}><X size={22}/></button></header><div className="modal-body">{children}</div>{footer}</section></div>;
}

