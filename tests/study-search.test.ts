import { describe, expect, it } from 'vitest';
import { createEmptyCard } from 'ts-fsrs';
import { unambiguousTerms } from '../app/src/content-links';
import { buildReviewExampleIndex, reviewVocabularyExample } from '../app/src/review-example';
import { buildSearchIndex, paginateSearch, searchEntries, searchReading } from '../app/src/search-index';
import { initialProfile } from '../app/src/store';
import { studyContent } from '../app/src/study-content';
import { buildStudyPlan } from '../app/src/study-plan';
import type { ContentDataset, Entry } from '../app/src/types';

const entry = (id: string, fields: Partial<Entry> = {}): Entry => ({
  id, term: id, type: 'vocabulary', meaning: id, status: 'verified', sourceIds: [], examples: [], ...fields,
});

describe('study planning', () => {
  const now = new Date(2026, 10, 25, 12);
  const day = (offset: number) => new Date(2026, 10, 25 + offset, 12);
  const card = (entryId: string, offset: number, archived = false) => ({
    entryId, card: createEmptyCard(day(offset)), archived,
  });

  it('orders due cards, excludes ineligible entries and applies the local daily new-card limit', () => {
    const profile = initialProfile();
    profile.settings.dailyNewLimit = 2;
    profile.masteredEntryIds = ['mastered'];
    profile.cards = [card('due', 0), card('overdue', -1), card('future', 1), card('archived', -1, true), card('mastered', -1), card('missing', -1)];
    profile.reviews = [
      { id: 'today', entryId: 'due', at: day(0).toISOString(), wasNew: true, rating: 3 },
      { id: 'today-review', entryId: 'overdue', at: day(0).toISOString(), wasNew: false, rating: 3 },
      { id: 'yesterday', entryId: 'archived', at: day(-1).toISOString(), wasNew: true, rating: 3 },
    ];
    const entries = ['due', 'fresh', 'overdue', 'fresh-2', 'future', 'archived', 'mastered'].map(id => entry(id));
    entries.push(entry('unchecked', { status: 'learnable' }));
    expect(buildStudyPlan(3, entries, profile, now)).toMatchObject({
      entryIds: ['overdue', 'due', 'fresh'], reviewCount: 2, newCount: 1,
      dueCount: 2, newAvailable: 2, estimatedSeconds: 85, dailyNewRemaining: 1, limitation: 'daily-limit',
    });
  });

  it('spends the time budget on due cards before considering new cards', () => {
    const profile = initialProfile();
    profile.cards = Array.from({ length: 10 }, (_, i) => card(`due-${i}`, -1));
    const entries = [entry('fresh'), ...profile.cards.map(row => entry(row.entryId))];
    expect(buildStudyPlan(3, entries, profile, now)).toMatchObject({
      entryIds: profile.cards.slice(0, 9).map(row => row.entryId),
      dueCount: 10, reviewCount: 9, newCount: 0, estimatedSeconds: 180, limitation: 'budget',
    });
    expect(buildStudyPlan(10, entries, profile, now)).toMatchObject({
      reviewCount: 10, newCount: 1, limitation: 'available-content',
    });
    expect(() => buildStudyPlan(4, entries, profile, now)).toThrow();
  });
});

describe('search and reading links', () => {
  const student = entry('student', {
    term: '学生', reading: 'がくせい', meaning: '学生', level: 'N3', sourceIds: ['course-page'],
    textbookContents: [
      { id: 'red-definition', bookId: 'red', meaning: '在校生', examples: [], status: 'verified', sourceIds: ['red-page'] },
      { id: 'blue-definition', bookId: 'blue', meaning: '学生', examples: [], status: 'verified', sourceIds: ['blue-page'] },
    ],
  });
  const section = { id: 'text', title: '基本课文', kind: 'text' as const, text: '学生です。', sourceIds: ['course-page'] };
  const lesson = { id: 'lesson', bookId: 'beginner-1', number: 1, title: '第1课', status: 'verified' as const, entryIds: ['student'], quizIds: [], sections: [section] };
  const content: ContentDataset = {
    books: [], entries: [student], quizzes: [],
    sources: [
      { id: 'course-page', bookId: 'beginner-1', pdfPage: 1 },
      { id: 'red-page', bookId: 'red', pdfPage: 2 },
      { id: 'blue-page', bookId: 'blue', pdfPage: 3 },
    ],
    lessons: [lesson, { ...lesson, id: 'red-level', bookId: 'red', title: 'N5 词汇' }, { ...lesson, id: 'blue-level', bookId: 'blue', title: 'N4 语法' }],
    bookSections: [{ ...section, id: 'preface', bookId: 'beginner-1', status: 'verified', order: 1 }],
  };
  const index = buildSearchIndex(content);

  it('normalizes kana and width, indexes textbook-specific definitions, and uses the selected book’s level', () => {
    const filters = { book: 'red', level: 'N5', type: 'vocabulary' };
    for (const query of ['学生', 'がくせい', 'ガクセイ', ' ｶﾞｸ ｾｲ ', '在校生']) {
      expect(searchEntries(index, { ...filters, query })).toEqual([student]);
    }
    expect(searchEntries(index, { ...filters, query: '学生', book: 'blue' })).toEqual([]);
    expect(searchEntries(index, { ...filters, query: '学生', book: 'blue', level: 'N4' })).toEqual([student]);
    expect(searchEntries(index, { ...filters, query: '', type: 'grammar' })).toEqual([]);
  });

  it('returns standard textbook passages and preserves the section index for navigation', () => {
    const hits = searchReading(index, '学生', '');
    expect(hits.bodies.map(hit => [hit.lesson.id, hit.section.id, hit.index])).toEqual([['lesson', 'text', 0]]);
    expect(hits.sections.map(hit => hit.id)).toEqual(['preface']);
    expect(searchReading(index, '学生', 'red')).toEqual({ bodies: [], sections: [] });
    expect(searchReading(index, '　', '')).toEqual({ bodies: [], sections: [] });
  });

  it('keeps editorial notes in the source while hiding them from study text and search', () => {
    const note = '【整理说明】仅供整理使用\n延续说明';
    const explanation = `【原书完整条目】原书讲解。${note}\n\n【补充讲解】后续补充讲解。\n\n【原书例文】学生です。\n补充讲解：编者扩写。\n补充：原书扩展内容。`;
    const examples = [{ japanese: '学生です。', chinese: '是学生。' }];
    const raw: ContentDataset = {
      ...content,
      entries: [{ ...student, examples, explanation, textbookContents: student.textbookContents?.map(block => ({ ...block, explanation })) }],
      lessons: [{ ...lesson, sections: [{ ...section, text: `${section.text}\n${note}\n【图意说明（整理补充）】题图描述。\n【原书下一段】続き。` }] }],
      bookSections: content.bookSections?.map(block => ({ ...block, text: `${block.text}\n${note}` })),
    };
    const visible = studyContent(raw);
    const visibleExplanation = '【原书完整条目】原书讲解。\n\n【原书例文】学生です。\n补充：原书扩展内容。';
    expect(visible.entries[0].explanation).toBe(visibleExplanation);
    expect(visible.entries[0].textbookContents?.map(block => block.explanation)).toEqual([visibleExplanation, visibleExplanation]);
    expect(visible.entries[0].examples).toEqual(examples);
    expect(visible.entries[0].sourceIds).toEqual(student.sourceIds);
    expect(visible.lessons[0].sections[0].text).toBe(`${section.text}\n【原书下一段】続き。`);
    expect(visible.bookSections?.[0].text).toBe(section.text);
    expect(raw.entries[0].explanation).toBe(explanation);
    const visibleIndex = buildSearchIndex(visible);
    expect(searchEntries(visibleIndex, { query: '延续说明', book: '', level: '', type: '' })).toEqual([]);
    expect(searchEntries(visibleIndex, { query: '后续补充讲解', book: '', level: '', type: '' })).toEqual([]);
    expect(searchEntries(visibleIndex, { query: '原书扩展内容', book: '', level: '', type: '' })).toEqual(visible.entries);
    expect(searchReading(visibleIndex, '仅供整理使用', '')).toEqual({ bodies: [], sections: [] });
  });

  it('keeps a textbook sentence after a review remark on the same line', () => {
    const original = '“～前に”前面的动词形式必须是“基本形”。';
    const explanation = `待核对：这里的助词说明仅按本课例句理解，其他接续范围尚未核实。${original}`;
    const visible = studyContent({ ...content, entries: [{ ...student, explanation }] });
    expect(visible.entries[0].explanation).toBe(original);
  });

  it('clamps the requested page after filtering and handles empty results', () => {
    const entries = Array.from({ length: 101 }, (_, i) => entry(String(i)));
    expect(paginateSearch(entries, -1)).toMatchObject({ page: 0, start: 1, end: 100, pages: 2 });
    expect(paginateSearch(entries, 4)).toEqual({ entries: entries.slice(100), page: 1, start: 101, end: 101, pages: 2, total: 101 });
    expect(paginateSearch([], 4)).toEqual({ entries: [], page: 0, start: 0, end: 0, pages: 1, total: 0 });
  });

  it('links longer exact terms first and leaves ambiguous spellings unlinked', () => {
    const international = entry('international', { term: '留学生' });
    const ambiguous = [entry('life', { term: '生', reading: 'せい' }), entry('raw', { term: '生', reading: 'なま' })];
    expect(unambiguousTerms('留学生と学生。生。', [student, ...ambiguous, international])).toEqual([international, student]);
  });

  it('chooses a verified vocabulary example or an unambiguous sentence from the linked lesson', () => {
    const example = { japanese: '学生が来ました。', chinese: '学生来了。' };
    const documented = { ...student, textbookContents: student.textbookContents?.map(block => ({ ...block, examples: [example] })) };
    expect(reviewVocabularyExample(documented, buildReviewExampleIndex(content))).toEqual(example);

    const longer = entry('international', { term: '留学生' });
    const reading = { ...lesson, status: 'learnable' as const, sections: [{ ...section, text: '留学生です。\n1. 学生です。' }] };
    const linked = { ...content, entries: [student, longer], lessons: [reading] };
    const reviewIndex = buildReviewExampleIndex(linked);
    expect(reviewVocabularyExample(student, reviewIndex)).toEqual({ japanese: '学生です。', chinese: '' });
    expect(reviewVocabularyExample({ ...student, type: 'grammar' }, reviewIndex)).toBeUndefined();
  });

  it('finds textbook sentences across books while respecting homographs and excluding reference-book prose', () => {
    const reference = { ...lesson, bookId: 'red', entryIds: [], sections: [{ ...section, text: '学生を見た。' }] };
    const otherLesson = { ...lesson, bookId: 'intermediate-2', status: 'searchable' as const, entryIds: [], sections: [
      { ...section, kind: 'grammar' as const, text: '佐藤：学生（がくせい）と話しました。（和学生聊过。）' },
    ] };
    const crossBook = { ...content, lessons: [reference, otherLesson], bookSections: [] };
    expect(reviewVocabularyExample(student, buildReviewExampleIndex(crossBook)))
      .toEqual({ japanese: '学生と話しました。', chinese: '和学生聊过。' });

    const homographs = { ...crossBook, entries: [...crossBook.entries, { ...student, id: 'another-sense' }] };
    expect(reviewVocabularyExample(student, buildReviewExampleIndex(homographs))).toBeUndefined();
    const bound = { ...homographs, lessons: [{ ...otherLesson, entryIds: [student.id] }] };
    expect(reviewVocabularyExample(student, buildReviewExampleIndex(bound))?.japanese).toBe('学生と話しました。');
  });

  it('can match unchecked textbook examples without displaying the editorial review note', () => {
    const pending = { japanese: '学生が来ました。', chinese: '学生来了。' };
    const checked = { japanese: '学生に会いました。', chinese: '见到了学生。' };
    const [book] = student.textbookContents!;
    const block = { ...book, status: 'searchable' as const, examples: [pending] };
    const word = { ...student, textbookContents: [block] };
    const emptyIndex = buildReviewExampleIndex({ ...content, lessons: [], bookSections: [] });
    expect(reviewVocabularyExample(word, emptyIndex)).toEqual(pending);
    expect(reviewVocabularyExample({ ...word, textbookContents: [block, { ...book, examples: [checked] }] }, emptyIndex)).toEqual(checked);
    expect(reviewVocabularyExample({ ...word, status: 'searchable' }, emptyIndex)).toBeUndefined();

    const note = '待核对：学生的例句位置待查。学生が来ました。';
    const raw = { ...content, lessons: [{ ...lesson, sections: [{ ...section, text: note }] }], bookSections: [] };
    const visible = studyContent(raw);
    expect(visible.lessons[0].sections[0].text).toBe('');
    expect(reviewVocabularyExample(student, buildReviewExampleIndex(visible, raw))).toEqual({ ...pending, chinese: '' });
  });
});
