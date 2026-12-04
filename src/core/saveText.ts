import fs from "node:fs/promises";
import path from "node:path";

import { getFullText } from "./tweetFields.js";

import type { SaveContext } from "./type.js";

/**
 * タイムライン上で本文が省略されているときに出る「さらに表示」リンク
 */
const SHOW_MORE_LINK_SELECTOR = '[data-testid="tweet-text-show-more-link"]';

/**
 * ツイート本文を保存する
 * @returns 本文と、本文が途中で切れている可能性があるか (truncated)
 */
export const saveText = async (
    saveContext: SaveContext, //
    baseFilename: string,
): Promise<{ text: string | null; truncated: boolean }> => {
    const { tweetDetail, article, saveDir } = saveContext;

    const fullText = getFullText(tweetDetail);
    const textContent = fullText
        ? fullText.text
        : await (async () => {
              const textLocator = article.locator('[data-testid="tweetText"]').first();
              return (await textLocator.count()) > 0 //
                  ? await textLocator.textContent()
                  : null;
          })();

    // note_tweet の全文が取れていれば切れていない
    // それ以外 (legacy.full_text / 画面のテキスト) は、画面に「さらに表示」が出ていれば切れているとみなす
    const truncated = fullText?.source === "note_tweet" ? false : (await article.locator(SHOW_MORE_LINK_SELECTOR).count()) > 0;
    if (truncated) {
        console.warn("本文の全文を取得できませんでした 途中までを保存します");
    }

    if (!textContent) return { text: null, truncated };

    const textFilePath = path.join(saveDir, `${baseFilename}_.txt`);
    await fs.writeFile(textFilePath, textContent, "utf-8");
    return { text: textContent, truncated };
};
