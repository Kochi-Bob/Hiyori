import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';

const catalog = JSON.parse(await readFile(new URL('../../app/public/packs/catalog.json', import.meta.url), 'utf8')) as {
  packs: { id: string; version: string }[];
};

test.beforeEach(async ({ context, baseURL }) => {
  await context.route('**/*', route => new URL(route.request().url()).origin === baseURL
    ? route.continue()
    : route.abort());
});

test('switches appearance, follows system changes and remembers a manual choice', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');

  const root = page.locator('html');
  const nav = page.locator('.bottom-nav');
  const openSettings = () => nav.getByRole('button', { name: '我的', exact: true }).click();
  const theme = page.getByRole('combobox', { name: '外观模式' });
  await openSettings();
  await expect(theme).toHaveValue('system');
  await expect(root).toHaveCSS('color-scheme', 'dark');
  await expect(nav).toHaveCSS('background-color', 'rgb(29, 39, 33)');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveCSS('color-scheme', 'light');

  await theme.selectOption({ label: '黑夜模式' });
  await expect(root).toHaveCSS('color-scheme', 'dark');
  await page.reload();
  await openSettings();
  await expect(theme).toHaveValue('dark');
  await expect(root).toHaveCSS('color-scheme', 'dark');

  await theme.selectOption({ label: '白天模式' });
  await expect(root).toHaveCSS('color-scheme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(theme).toHaveValue('light');
  await expect(root).toHaveCSS('color-scheme', 'light');
  await theme.selectOption({ label: '跟随系统' });
  await expect(root).toHaveCSS('color-scheme', 'dark');

  await nav.getByRole('button', { name: '知识检索' }).click();
  await page.getByRole('textbox', { name: '搜索词汇或语法' }).fill('学生');
  await page.getByRole('button', { name: /^学生 がくせい / }).click();
  const detail = page.getByRole('dialog', { name: '知识手记' });
  await expect(detail).toHaveCSS('background-color', 'rgb(34, 45, 38)');
  await expect(detail.getByRole('textbox', { name: '我的笔记' })).toHaveCSS('background-color', 'rgb(23, 31, 27)');
  await detail.getByRole('button', { name: '关闭' }).click();

  await page.setViewportSize({ width: 1280, height: 800 });
  const desktopNav = page.locator('.sidebar nav');
  await desktopNav.getByRole('button', { name: '今日学习' }).click();
  await page.getByRole('button', { name: /^日本語 01 .*第 1 课/ }).click();
  await expect(page.locator('.reading-paper')).toHaveCSS('background-color', 'rgb(34, 45, 38)');
  await desktopNav.getByRole('button', { name: '今日学习' }).click();
  await page.getByRole('button', { name: '开始今日复习' }).click();
  const review = page.getByRole('dialog', { name: '专注复习' });
  await review.getByRole('button', { name: '揭晓答案' }).click();
  await expect(review.locator('.review-feedback')).toHaveCSS('background-color', 'rgb(34, 45, 38)');
  await expect(review.getByRole('button', { name: '忘记', exact: true })).toHaveCSS('background-color', 'rgb(67, 51, 41)');
});

test('lets an IME finish composing a lesson answer before saving or checking it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^日本語 01 .*第 1 课/ }).click();
  await page.getByRole('button', { name: '本课小测验' }).click();
  const quiz = page.getByRole('dialog', { name: '练习一下' });
  const answer = quiz.getByRole('textbox', { name: '填写答案' });
  const check = quiz.getByRole('button', { name: '检查答案' });
  const pendingDraft = () => page.evaluate(() => Object.keys(sessionStorage)
    .filter(key => key.startsWith('hiyori:quiz-draft:')).map(key => sessionStorage.getItem(key)));
  await answer.focus();
  const ime = await page.context().newCDPSession(page);

  await ime.send('Input.imeSetComposition', { text: 'k', selectionStart: 1, selectionEnd: 1 });
  await expect(answer).toHaveValue('k');
  expect(await pendingDraft()).toEqual([]);
  await expect(check).toBeDisabled();
  await ime.send('Input.imeSetComposition', { text: 'かいしゃいん', selectionStart: 6, selectionEnd: 6 });
  await expect(answer).toHaveValue('かいしゃいん');
  expect(await pendingDraft()).toEqual([]);

  await ime.send('Input.insertText', { text: '会社員' });
  await expect(answer).toHaveValue('会社員');
  await expect(check).toBeEnabled();
  await answer.selectText();
  await ime.send('Input.imeSetComposition', { text: 'k', selectionStart: 1, selectionEnd: 1 });
  await expect(answer).toHaveValue('k');
  await expect(check).toBeDisabled();
  expect(await pendingDraft()).not.toContain('k');

  await ime.send('Input.insertText', { text: '会社員' });
  await expect(quiz.getByText('答案：会社員')).toHaveCount(0);
  await check.click();
  await expect(quiz.getByText('答案：会社員')).toBeVisible();
});

test('goes back from an entry to its lesson and restores the directory scroll position', async ({ page }) => {
  await page.goto('/');
  const nav = page.locator('.sidebar nav');
  await nav.getByRole('button', { name: '我的教材' }).click();
  const lesson = page.locator('.lesson-list button').filter({ has: page.locator('.lesson-number').getByText('10', { exact: true }) });
  const backToDirectory = page.getByRole('button', { name: '返回教材目录' });
  const scrollY = () => page.evaluate(() => window.scrollY);
  await lesson.scrollIntoViewIfNeeded();
  const directoryPosition = await scrollY();
  expect(directoryPosition).toBeGreaterThan(0);
  await lesson.click();
  await expect(backToDirectory).toBeVisible();
  await expect.poll(scrollY).toBe(0);

  const entry = page.locator('.entry-row').first();
  await entry.scrollIntoViewIfNeeded();
  const readingPosition = await scrollY();
  await entry.click();
  const detail = page.getByRole('dialog', { name: '知识手记' });
  await expect(detail).toBeVisible();
  await page.goBack();
  await expect(detail).toBeHidden();
  await expect(backToDirectory).toBeVisible();
  await expect.poll(scrollY).toBe(readingPosition);

  await page.goBack();
  await expect(lesson).toBeVisible();
  await expect.poll(scrollY).toBe(directoryPosition);
  await lesson.click();
  await backToDirectory.click();
  await expect(lesson).toBeVisible();
  await expect.poll(scrollY).toBe(directoryPosition);

  await nav.getByRole('button', { name: '知识检索' }).click();
  const query = page.getByRole('textbox', { name: '搜索词汇或语法' });
  await query.fill('学生');
  await page.getByRole('button', { name: /^学生 がくせい / }).click();
  await expect(detail).toBeVisible();
  await page.goBack();
  await expect(detail).toBeHidden();
  await expect(query).toHaveValue('学生');
});

test('installs the bundled books, searches across textbooks and keeps learning records after reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '今天，也学一点日语。' })).toBeVisible();
  const nav = page.locator('.sidebar nav');
  await nav.getByRole('button', { name: '我的', exact: true }).click();
  await page.getByRole('button', { name: '内容与备份' }).click();
  for (const pack of catalog.packs) await expect(page.getByText(`${pack.id} · v${pack.version}`, { exact: true })).toBeVisible();

  await nav.getByRole('button', { name: '知识检索' }).click();
  await page.getByRole('button', { name: '下一页' }).click();
  await expect(page.getByRole('navigation', { name: '检索分页' })).toContainText('第 2 /');
  await page.getByRole('textbox', { name: '搜索词汇或语法' }).fill('ｶﾞｸｾｲ');
  await page.getByRole('combobox', { name: '教材筛选' }).selectOption('beginner-1');
  const status = page.getByRole('combobox', { name: '学习状态筛选' });
  const markStudent = page.getByRole('button', { name: '标为已掌握：学生', exact: true });
  await status.selectOption({ label: '未掌握' });
  await markStudent.click();
  await expect(page.getByRole('button', { name: /^学生 がくせい / })).toHaveCount(0);
  await status.selectOption({ label: '已掌握' });
  await page.getByRole('button', { name: '撤销已掌握：学生', exact: true }).click();
  await status.selectOption({ label: '未掌握' });
  await expect(markStudent).toBeVisible();
  await status.selectOption({ label: '全部' });
  await page.getByRole('button', { name: /^学生 がくせい / }).click();

  const detail = page.getByRole('dialog', { name: '知识手记' });
  const course = detail.getByRole('region', { name: '新版标准日本语 初级上' });
  const red = detail.getByRole('region', { name: /红宝书/ });
  await expect(course.getByRole('heading', { name: '（大）学生' })).toBeVisible();
  await expect(red.getByRole('heading', { name: '学生', exact: true })).toBeVisible();
  await expect(red.getByRole('button', { name: '朗读教材例句' }).first()).toBeVisible();
  await expect(detail.getByText(/内容待按教材整理|以上分区分别保留/)).toHaveCount(0);
  for (const block of [course, red]) {
    await expect(block.locator('.sources')).toContainText(/PDF \d+/);
    await expect(block.locator('.sources').getByRole('link').or(block.locator('.sources').getByRole('button'))).toHaveCount(0);
  }
  await detail.getByRole('button', { name: '收藏', exact: true }).click();
  await expect(detail.getByRole('button', { name: '收藏', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const note = detail.getByRole('textbox', { name: '我的笔记' });
  await note.fill('课后复习');
  await note.blur();
  await expect(page.getByText('笔记已保存', { exact: true })).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: /^日本語 01 .*第 1 课/ }).click();
  const reading = page.locator('.reading-paper');
  await expect(reading.getByRole('heading', { name: '基本课文' })).toBeVisible();
  await expect(reading.locator('.sources')).toContainText(/PDF \d+/);
  await expect(reading.locator('.sources').getByRole('link').or(reading.locator('.sources').getByRole('button'))).toHaveCount(0);
  await reading.getByRole('button', { name: '学生', exact: true }).first().click();
  await expect(detail.getByRole('button', { name: '收藏', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(note).toHaveValue('课后复习');
  await detail.getByRole('button', { name: '关闭' }).click();

  await page.getByRole('button', { name: '本课小测验' }).click();
  const quiz = page.getByRole('dialog', { name: '练习一下' });
  const answer = quiz.getByRole('textbox', { name: '填写答案' });
  await answer.fill('学');
  await page.reload();
  await page.getByRole('button', { name: /继续未完成的测验/ }).click();
  await expect(answer).toHaveValue('学');
  await answer.fill('会社');
  await quiz.getByRole('button', { name: '关闭' }).click();
  await expect(quiz).toBeHidden();
  const reopened = await page.context().newPage();
  await reopened.goto('/');
  await reopened.getByRole('button', { name: /继续未完成的测验/ }).click();
  await expect(reopened.getByRole('textbox', { name: '填写答案' })).toHaveValue('会社');
  await reopened.close();
  await page.getByRole('button', { name: /继续未完成的测验/ }).click();
  await answer.fill('学生');
  await quiz.getByRole('button', { name: '检查答案' }).click();
  await expect(quiz.getByText('答案：会社員')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /继续未完成的测验/ }).click();
  await expect(answer).toHaveValue('学生');
  await expect(quiz.getByText('答案：会社員')).toBeVisible();
  await quiz.getByRole('button', { name: '关闭' }).click();

  await page.getByRole('button', { name: '开始今日复习' }).click();
  const review = page.getByRole('dialog', { name: '专注复习' });
  const example = review.getByText('李さんは中国人です。', { exact: true });
  await expect(example).toBeVisible();
  await expect(review.getByRole('heading', { name: '教材出处' })).toHaveCount(0);
  await expect(review.getByRole('button', { name: '记得', exact: true })).toHaveCount(0);
  await review.getByRole('button', { name: '揭晓答案' }).click();
  await expect(example).toBeVisible();
  await expect(review.locator('.sources').first()).toContainText(/PDF \d+/);
  for (const name of ['忘记', '困难', '记得', '轻松']) {
    await expect(review.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await review.getByRole('button', { name: '记得', exact: true }).click();
  await expect(review.getByText(/^2 \/ /)).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /继续未完成的卡片/ }).click();
  await expect(review.getByText(/^2 \/ /)).toBeVisible();
  for (const term of ['日本人', '韓国人', 'アメリカ人', 'フランス人']) {
    await expect(review.getByRole('heading', { name: term, exact: true })).toBeVisible();
    await review.getByRole('button', { name: '已掌握，不再复习' }).click();
  }
  await expect(review.getByRole('heading', { name: '学生', exact: true })).toBeVisible();
  await expect(review.getByText('课后复习', { exact: true })).toHaveCount(0);
  const desktopViewport = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 740 });
  await review.getByRole('button', { name: '揭晓答案' }).click();
  await expect(review.getByRole('button', { name: '记得', exact: true })).toBeInViewport({ ratio: 1 });
  const courseAnswer = review.getByRole('region', { name: '新版标准日本语 初级上' });
  const redAnswer = review.getByRole('region', { name: /红宝书/ });
  await expect(courseAnswer.getByRole('heading', { name: '（大）学生' })).toBeVisible();
  await expect(redAnswer.getByRole('button', { name: '朗读教材例句' }).first()).toBeVisible();
  await expect(redAnswer.locator('.sources')).toContainText(/PDF \d+/);
  await expect(review.getByText('课后复习', { exact: true })).toBeVisible();
  await review.getByRole('button', { name: '关闭' }).click();
  await page.setViewportSize(desktopViewport);

  await page.getByRole('button', { name: /^日本語 01 .*第 1 课/ }).click();
  await page.getByRole('button', { name: '标记学完' }).click();
  await expect(page.getByRole('button', { name: /^学生 がくせい .*已掌握/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^名词1は名词2です .*已掌握/ })).toBeVisible();

  await nav.getByRole('button', { name: '我的', exact: true }).click();
  await page.getByRole('button', { name: '错题本' }).click();
  await expect(page.getByText('李さんは（　）ですか。—はい、会社員です。', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '内容与备份' }).click();
  const downloadReady = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出备份' }).click();
  const download = await downloadReady;
  const files = unzipSync(await readFile((await download.path())!));
  const backup = JSON.parse(strFromU8(files['backup.json']));
  expect(backup.profile.notes['vocab-gakusei-student']).toBe('课后复习');
  expect(backup.profile.lessonProgress['beginner-1-lesson-01'].completed).toBe(true);
  expect(backup.profile.masteredEntryIds).toEqual(expect.arrayContaining(['vocab-gakusei-student', 'grammar-wa-desu']));
  expect(backup.profile.reviews).toMatchObject([{ rating: 3 }]);
  expect(backup.profile.answers).toMatchObject([{ quizId: 'lesson01-fill1', correct: false }]);
  expect(backup.requiredPacks).toHaveLength(catalog.packs.length);
});
