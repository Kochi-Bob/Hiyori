import type { ContentDataset, Entry } from './types';

const standardBook = /^(?:beginner|intermediate|advanced)-[12]$/;
const sectionKinds = ['text', 'grammar', 'notes', 'exercise'] as const;
const japaneseSentence = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Number}Ａ-Ｚａ-ｚA-Za-z々ー、。！？?!・…「」『』\s]+[。！？?!][」』]?$/u;

function sourceSentences(text: string): Entry['examples'] {
  return text.split(/\r?\n/).flatMap(line => {
    const candidate = line.trim().replace(/^(?:\d+[.．]\s*)?(?:[△▶]\s*)?(?:[\p{Script=Han}\p{Script=Katakana}の]{1,8}[：:]\s*)?(?:[（(][^()（）]+[）)]\s*)?/u, '');
    const bilingual = candidate.match(/^(.+[。！？?!])\s*[（(]([^()（）]+)[）)]$/u);
    const japanese = (bilingual?.[1] ?? candidate).replace(/(?<=[\p{Script=Han}々])（[\p{Script=Hiragana}\p{Script=Katakana}ー]+）/gu, '');
    if (!japaneseSentence.test(japanese) || !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(japanese)) return [];
    const translation = bilingual?.[2] ?? '';
    const chinese = /\p{Script=Han}/u.test(translation) && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(translation) ? translation : '';
    return [{ japanese, chinese }];
  });
}

function pendingSourceSentences(text: string): Entry['examples'] {
  return text.split(/\r?\n/).flatMap(line => {
    const pending = line.match(/^\s*(?:【待[校核]对】|待[校核]对(?:例句)?[：:])\s*(.*)$/u)
      ?? line.match(/^\s*(.*?)\s*【待[校核]对】\s*$/u);
    if (!pending) return [];
    // Keep complete Japanese sentences after a review note, without exposing the note itself.
    return (pending[1].match(/[^。！？?!]+[。！？?!]/gu) ?? []).flatMap(sourceSentences)
      .filter(({ japanese }) => /\p{Script=Hiragana}[。！？?!]$/u.test(japanese));
  });
}

function collectSources(content: ContentDataset, readExamples: typeof sourceSentences) {
  const lessons = content.lessons.filter(lesson => standardBook.test(lesson.bookId));
  const bookSections = content.bookSections?.filter(section => standardBook.test(section.bookId)) ?? [];
  const sources = sectionKinds.flatMap(kind => [
    ...lessons.flatMap(lesson => lesson.sections.filter(section => section.kind === kind)
      .map(section => ({ entryIds: lesson.entryIds, examples: readExamples(section.text) }))),
    ...bookSections.filter(section => section.kind === kind)
      .map(section => ({ entryIds: [], examples: readExamples(section.text) })),
  ]).filter(source => source.examples.length);
  return sources;
}

export function buildReviewExampleIndex(content: ContentDataset, original: ContentDataset = content) {
  return { entries: content.entries, sources: collectSources(content, sourceSentences), pending: collectSources(original, pendingSourceSentences) };
}

export function reviewVocabularyExample(entry: Entry | undefined, index: ReturnType<typeof buildReviewExampleIndex>) {
  if (entry?.type !== 'vocabulary' || entry.status !== 'verified') return;

  const example = entry.textbookContents?.find(block => block.status === 'verified' && block.examples.length)?.examples[0]
    ?? entry.examples[0]
    ?? entry.textbookContents?.find(block => block.examples.length)?.examples[0];
  if (example) return example;

  const otherSenses = index.entries.filter(other => other.id !== entry.id && other.term === entry.term);
  const longerTerms = index.entries.flatMap(other =>
    other.term.length > entry.term.length && other.term.includes(entry.term) ? [other.term] : [],
  );
  const match = (sources: typeof index.sources) => {
    for (const source of sources) {
      const found = source.examples.find(({ japanese }) => japanese.includes(entry.term) && !longerTerms.some(term => japanese.includes(term)));
      if (found) return found;
    }
  };
  const matchBySense = (sources: typeof index.sources) => {
    const related = sources.filter(source => source.entryIds.includes(entry.id)
      && otherSenses.every(other => !source.entryIds.includes(other.id)));
    return match(related) ?? (otherSenses.length === 0 ? match(sources) : undefined);
  };
  return matchBySense(index.sources) ?? matchBySense(index.pending);
}
