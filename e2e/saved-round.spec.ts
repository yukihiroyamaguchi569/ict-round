import type { Page } from '@playwright/test';
import { test, expect, startRound, bottomTab, overallProgress, firstItemRating, pickGalleryPhoto } from './helpers';

test('保存したラウンドはトップに戻ってリロードした後も開き直せる', async ({ page }) => {
  await startRound(page, '山田 花子', '3階東病棟');

  await firstItemRating(page, 'A').click();
  await bottomTab(page, '総評').click();
  await page.getByRole('textbox').fill('・保存テスト用の総評です。');

  // The "保存済み" feedback disappears after 2 seconds, so the save is checked by the count after reload instead.
  await page.getByRole('button', { name: '保存', exact: true }).click();

  // Saved, so going home does not ask about unsaved changes.
  await page.getByRole('button', { name: 'トップ画面に戻る' }).click();
  await expect(page.getByRole('button', { name: 'ラウンド開始' })).toBeVisible();

  // Round data lives in React state only; a reload proves it was persisted to localStorage.
  await page.reload();
  const openSaved = page.getByRole('button', { name: /保存済みラウンドを開く/ });
  await expect(openSaved).toContainText('1');
  await openSaved.click();

  await expect(page.getByText('山田 花子 / 3階東病棟')).toBeVisible();
  await page.getByRole('button', { name: '開く' }).click();

  // Rating and evaluation are restored.
  await expect(overallProgress(page)).toHaveText(/^1\/\d+$/);
  await bottomTab(page, '総評').click();
  await expect(page.getByRole('textbox')).toHaveValue('・保存テスト用の総評です。');
});

const PHOTO_COMMENT = '保存する写真';

interface StoredPhoto {
  id: string;
  dataUrl: string;
}

/** The general photos of the saved rounds in localStorage, by round id. */
function recordPhotos(page: Page): Promise<Record<string, StoredPhoto[]>> {
  return page.evaluate(() => {
    const rounds = JSON.parse(localStorage.getItem('icn-round:saved-rounds') ?? '[]') as {
      id: string;
      roundData: { generalPhotos: StoredPhoto[] };
    }[];
    return Object.fromEntries(rounds.map((r) => [r.id, r.roundData.generalPhotos]));
  });
}

/**
 * The photo images in IndexedDB as "<round id>/<photo id>". Without the database there are none;
 * it is not opened then, since opening would create it without its stores.
 */
async function storedImages(page: Page): Promise<string[]> {
  const records = await page.evaluate(async () => {
    const names = (await indexedDB.databases()).map((db) => db.name);
    if (!names.includes('icn-round-saved')) return [];
    return new Promise<{ roundId: string; id: string }[]>((resolve, reject) => {
      const open = indexedDB.open('icn-round-saved');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const request = db.transaction('images', 'readonly').objectStore('images').getAll();
        request.onsuccess = () => {
          db.close();
          resolve(request.result as { roundId: string; id: string }[]);
        };
        request.onerror = () => reject(request.error);
      };
    });
  });
  return records.map((r) => `${r.roundId}/${r.id}`);
}

async function saveRoundWithPhoto(page: Page) {
  await startRound(page, '山田 花子', '3階東病棟');
  await bottomTab(page, '写真').click();
  await page.getByRole('button', { name: '写真を追加' }).click();
  await pickGalleryPhoto(page);
  const submit = page.getByRole('button', { name: '追加する' });
  await expect(submit).toBeEnabled();
  await page.getByLabel('コメント').fill(PHOTO_COMMENT);
  await submit.click();
  await expect(page.getByText(PHOTO_COMMENT)).toBeVisible();
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('button', { name: '保存', exact: true })).toHaveText('保存済み');
}

async function openSavedRound(page: Page) {
  await page.getByRole('button', { name: /保存済みラウンドを開く/ }).click();
  await page.getByRole('button', { name: '開く' }).click();
  await bottomTab(page, '写真').click();
  await expect(page.getByText(PHOTO_COMMENT)).toBeVisible();
  await expect(page.locator('img[src^="data:image/"]')).toHaveCount(1);
}

test('写真つきで保存すると、写真の画像は IndexedDB に入り、再読み込みのあとも写真つきで開ける', async ({ page }) => {
  await saveRoundWithPhoto(page);
  const records = await recordPhotos(page);
  const [roundId] = Object.keys(records);
  expect(records[roundId].map((p) => p.dataUrl)).toEqual(['']);
  expect(await storedImages(page)).toEqual([`${roundId}/${records[roundId][0].id}`]);

  await page.getByRole('button', { name: 'トップ画面に戻る' }).click();
  await page.reload();
  await openSavedRound(page);
});

test('写真が記録に入った今までの形の保存済みラウンドも開け、保存し直すと写真が IndexedDB に移る', async ({ page }) => {
  await saveRoundWithPhoto(page);
  // Turn the record into the earlier form: the image back in it, and no database of images.
  await page.evaluate(async () => {
    const image = await new Promise<string>((resolve, reject) => {
      const open = indexedDB.open('icn-round-saved');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const request = db.transaction('images', 'readonly').objectStore('images').getAll();
        request.onsuccess = () => {
          db.close();
          resolve((request.result as { dataUrl: string }[])[0].dataUrl);
        };
        request.onerror = () => reject(request.error);
      };
    });
    const rounds = JSON.parse(localStorage.getItem('icn-round:saved-rounds') ?? '[]') as {
      roundData: { generalPhotos: { dataUrl: string }[] };
    }[];
    rounds[0].roundData.generalPhotos[0].dataUrl = image;
    localStorage.setItem('icn-round:saved-rounds', JSON.stringify(rounds));
    await new Promise<void>((resolve, reject) => {
      const deleting = indexedDB.deleteDatabase('icn-round-saved');
      deleting.onsuccess = () => resolve();
      deleting.onerror = () => reject(deleting.error);
    });
  });
  await page.getByRole('button', { name: 'トップ画面に戻る' }).click();
  await page.reload();
  expect(await storedImages(page)).toEqual([]);
  const [roundId] = Object.keys(await recordPhotos(page));

  await openSavedRound(page);
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('button', { name: '保存', exact: true })).toHaveText('保存済み');
  expect((await recordPhotos(page))[roundId].map((p) => p.dataUrl)).toEqual(['']);
  expect(await storedImages(page)).toHaveLength(1);
});

test('保存済みラウンドを削除すると、その写真の画像も IndexedDB から消える', async ({ page }) => {
  await saveRoundWithPhoto(page);
  expect(await storedImages(page)).toHaveLength(1);
  await page.getByRole('button', { name: 'トップ画面に戻る' }).click();
  await page.getByRole('button', { name: /保存済みラウンドを開く/ }).click();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: '削除' }).click();

  await expect(page.getByText('保存済みラウンドはありません')).toBeVisible();
  await expect.poll(() => storedImages(page)).toEqual([]);
});
