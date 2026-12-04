import { formatDateTimeForFilename } from "../lib/formatDateTimeForFilename.js";
import { printPostInfo } from "./printPostInfo.js";
import { saveImages } from "./saveImages.js";
import { saveText } from "./saveText.js";
import { saveVideo } from "./saveVideo.js";
import { getAuthor, getCreatedAt } from "./tweetFields.js";

import type { ITweetRepository } from "../interfaces/ITweetRepository.js";
import type { SaveContext } from "./type.js";

export type SaveTweetDataArgs = SaveContext & {
    tweetRepository: ITweetRepository;
    tweetId: string;
    /** DB に保存するツイートの URL */
    tweetUrl: string;
};

/**
 * 個別のツイートの処理結果
 * - saved: 保存した (recovered: 失敗記録が残っていたツイートの再処理に成功した)
 * - skipped: 処理済みのため何もしなかった
 * - failed: 失敗し、failures に記録した
 */
export type SaveTweetDataResult = { status: "saved"; recovered: boolean } | { status: "skipped" } | { status: "failed" };

/**
 * エラーを failures に記録する文字列にする
 */
export const describeError = (error: unknown): string => {
    if (error instanceof Error) return `${error.name}: ${error.message.split("\n")[0]}`;
    return String(error);
};

/**
 * 画面の time 要素から投稿日時を取る
 */
const readDateTimeFromArticle = async (article: SaveContext["article"]): Promise<string | undefined> => {
    const timeElement = article.locator("time").first();
    if ((await timeElement.count()) === 0) return undefined;
    const dateTime = await timeElement.getAttribute("datetime");
    if (!dateTime) return undefined;
    const date = new Date(dateTime);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
};

/**
 * 個別のツイートの処理
 * 失敗した場合は failures に記録し、次回以降の実行で再処理できるようにする
 */
export const saveTweetData = async (args: SaveTweetDataArgs): Promise<SaveTweetDataResult> => {
    const { article, tweetRepository, tweetDetail, tweetId, tweetUrl } = args;

    try {
        if (await tweetRepository.isProcessed(tweetId)) {
            console.log(`ツイート (${tweetId}) は処理済みです`);
            return { status: "skipped" };
        }

        console.log(`新規ブックマークを処理中: ${tweetUrl}`);
        await printPostInfo({ tweetDetail, article });

        const tweetCreatedAt = getCreatedAt(tweetDetail) ?? (await readDateTimeFromArticle(article));
        const tweetTime = tweetCreatedAt ? new Date(tweetCreatedAt) : new Date();
        const baseFilename = `${tweetId}_${formatDateTimeForFilename(tweetTime)}`;

        const saveContext: SaveContext = { ...args, article };

        const { text: textContent, truncated: textTruncated } = await saveText(saveContext, baseFilename);
        const imageFilenames = await saveImages(saveContext, baseFilename);
        const videoFilename = await saveVideo(saveContext, baseFilename, tweetId);
        const author = getAuthor(tweetDetail);

        const { recovered } = await tweetRepository.markAsProcessed(tweetId, {
            tweetText: textContent ?? "",
            imageFilenames,
            videoFilename,
            url: tweetUrl,
            authorHandle: author.handle,
            authorName: author.name,
            tweetCreatedAt,
            textTruncated,
        });
        if (recovered) {
            console.log(`ツイート (${tweetId}) は前回までに失敗していましたが、今回保存できました`);
        }

        return { status: "saved", recovered };
    } catch (error) {
        console.error(`ツイート (${tweetId}) の処理中にエラー:`, error);
        try {
            await tweetRepository.recordFailure(tweetId, { url: tweetUrl, error: describeError(error) });
        } catch (recordError) {
            console.error(`ツイート (${tweetId}) の失敗を記録できませんでした:`, recordError);
        }
        return { status: "failed" };
    } finally {
        console.log("\n");
    }
};
