import type { Page } from '@playwright/test';
import { test, expect, startRound, bottomTab, pickGalleryPhoto, overallProgress, firstItemRating } from './helpers';

const EVALUATION = '・途中まで入力した総評です。';
const PHOTO_COMMENT = '途中で撮った写真';

interface DraftSummary {
  evaluation: string | undefined;
  photos: number | undefined;
}

/**
 * What the draft kept in IndexedDB holds (evaluation and general photo count), or null while there is none.
 * The app creates the database at launch, so opening it here never creates it without its stores.
 */
function storedDraft(page: Page): Promise<DraftSummary | null> {
  return page.evaluate(
    () =>
      new Promise<DraftSummary | null>((resolve, reject) => {
        const open = indexedDB.open('icn-round-draft');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('draft')) {
            db.close();
            resolve(null);
            return;
          }
          const request = db.transaction('draft', 'readonly').objectStore('draft').get('current');
          request.onsuccess = () => {
            db.close();
            const record: unknown = request.result;
            if (typeof record !== 'object' || record === null || !('roundData' in record)) {
              resolve(null);
              return;
            }
            const roundData = record.roundData as { overallEvaluation?: string; generalPhotos?: unknown[] };
            resolve({ evaluation: roundData.overallEvaluation, photos: roundData.generalPhotos?.length });
          };
          request.onerror = () => reject(request.error);
        };
      }),
  );
}

function draftDialog(page: Page) {
  return page.getByRole('dialog', { name: '前回のラウンドが途中です' });
}

async function enterRound(page: Page) {
  await startRound(page, '山田 花子', '3階東病棟');
  await firstItemRating(page, 'A').click();
  await bottomTab(page, '写真').click();
  await page.getByRole('button', { name: '写真を追加' }).click();
  await pickGalleryPhoto(page);
  const submit = page.getByRole('button', { name: '追加する' });
  await expect(submit).toBeEnabled();
  await page.getByLabel('コメント').fill(PHOTO_COMMENT);
  await submit.click();
  await expect(page.getByText(PHOTO_COMMENT)).toBeVisible();
  await bottomTab(page, '総評').click();
  await page.getByRole('textbox').fill(EVALUATION);
}

test('入力中のラウンドは再読み込みのあと「続きを開く」で評価・総評・写真ごと戻る', async ({ page }) => {
  await enterRound(page);
  // The draft is written within half a second of a change; wait until it holds everything entered.
  await expect.poll(() => storedDraft(page)).toEqual({ evaluation: EVALUATION, photos: 1 });

  await page.reload();
  await expect(draftDialog(page)).toBeVisible();
  await expect(draftDialog(page)).toContainText('山田 花子 / 3階東病棟');
  await draftDialog(page).getByRole('button', { name: '続きを開く' }).click();

  await expect(overallProgress(page)).toHaveText(/^1\/\d+$/);
  await bottomTab(page, '総評').click();
  await expect(page.getByRole('textbox')).toHaveValue(EVALUATION);
  await bottomTab(page, '写真').click();
  await expect(page.getByText(PHOTO_COMMENT)).toBeVisible();
  await expect(page.locator('img[src^="data:image/"]').first()).toBeVisible();
});

test('「保存せずに戻る」のあとは、再読み込みしても続きの小窓が出ない', async ({ page }) => {
  await enterRound(page);
  await expect.poll(() => storedDraft(page)).toEqual({ evaluation: EVALUATION, photos: 1 });

  await page.getByRole('button', { name: 'トップ画面に戻る' }).click();
  await page.getByRole('button', { name: '保存せずに戻る' }).click();
  await expect(page.getByRole('button', { name: 'ラウンド開始' })).toBeVisible();
  await expect.poll(() => storedDraft(page)).toBeNull();

  await page.reload();
  await expect(page.getByRole('button', { name: 'ラウンド開始' })).toBeVisible();
  await expect(draftDialog(page)).toHaveCount(0);
});
