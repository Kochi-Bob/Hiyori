import type { ContentDataset, LessonSection } from './types';

function withoutEditorialNote(text: string): string {
  // Two pending-review prefixes share a line with transcribed grammar text.
  const studyText = text
    .replace(/^待核对[：:](?:“至少半年前”不是已确认的固定时间界限。|这里的助词说明仅按本课例句理解，其他接续范围尚未核实。)/gm, '')
    .replace(/(?:\r?\n[ \t]*)*【(?:整理说明|整理备注|补充讲解|讲解整理|待核对|译文校正|原书译文疑点|原书用词说明|[^】\r\n]+（整理补充）)】[\s\S]*?(?=(?:\r?\n[ \t]*)+【|$)/g, '')
    .replace(/^[ \t]*(?:整理说明|整理备注|补充讲解|讲解整理|待核对|勘误|教材旧例|译文校正)[：:][^\r\n]*(?:\r?\n|$)/gm, '')
    .replace(/(^|。)(?:语言核验|词性核验)[：:][^\r\n]*/gm, '$1')
    .replace(/〔待核[：:][^〕\r\n]*〕/g, '')
    .replace(/^新标日初级上第一课生词。词类、声调及原书写法待核对。(?:\r?\n|$)/gm, '')
    .replace(/声调曲线保留原页，本批次未转成数字调号。|例句为印刷页\d+原文节录，原书未附中文逐句译文；chinese留空，未补造翻译。|(?:本条的原页未列|当前词表本义未见)独立例句。/g, '');
  return studyText === text ? text : studyText.trim();
}

function studySection<T extends LessonSection>(section: T): T {
  return { ...section, text: withoutEditorialNote(section.text) };
}

export function studyContent(content: ContentDataset): ContentDataset {
  return {
    ...content,
    entries: content.entries.map(entry => ({
      ...entry,
      explanation: entry.explanation && withoutEditorialNote(entry.explanation),
      textbookContents: entry.textbookContents?.map(block => ({
        ...block,
        explanation: block.explanation && withoutEditorialNote(block.explanation),
      })),
    })),
    lessons: content.lessons.map(lesson => ({ ...lesson, sections: lesson.sections.map(studySection) })),
    bookSections: content.bookSections?.map(studySection),
    quizzes: content.quizzes.map(quiz => ({ ...quiz, explanation: withoutEditorialNote(quiz.explanation) })),
  };
}
