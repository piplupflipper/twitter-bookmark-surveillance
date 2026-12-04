/**
 * 永続化するツイートのデータ
 */
export interface TweetData {
    tweetText?: string;
    /** 保存した画像のファイル名 (並び順どおり、枚数の上限なし) */
    imageFilenames?: string[];
    videoFilename?: string;
    url?: string;
    /** 著者のハンドル (@ を除いた screen_name) */
    authorHandle?: string;
    /** 著者の表示名 */
    authorName?: string;
    /** ツイートの投稿日時 (ISO 8601) */
    tweetCreatedAt?: string;
    /** 本文が途中で切れている可能性があるか */
    textTruncated?: boolean;
}

/**
 * 再処理を待つ失敗ツイート
 */
export interface FailedTweet {
    tweetId: string;
    url?: string;
    error: string;
    /** これまでに失敗した回数 */
    attempts: number;
}

/**
 * ツイートの永続化層を表すインターフェース
 */
export interface ITweetRepository {
    /**
     * 指定されたツイートIDが処理済みかどうかを確認する
     * @param tweetId - 確認するツイートID
     * @returns 処理済みの場合は true, それ以外は false
     */
    isProcessed(tweetId: string): Promise<boolean>;

    /**
     * 指定されたツイートIDを処理済みとしてマークし、関連データを保存する
     * 失敗記録が残っていれば消す
     * @param tweetId - 処理済みとしてマークするツイートID
     * @param data - 保存するツイートのデータ
     * @returns recovered: 失敗記録が残っていたツイートか (リトライ成功)
     */
    markAsProcessed(tweetId: string, data: TweetData): Promise<{ recovered: boolean }>;

    /**
     * 処理に失敗したツイートを記録する (記録済みなら失敗回数を増やし、エラー内容を更新する)
     * @param tweetId - 失敗したツイートID
     * @param failure - URL (分かれば) とエラー内容
     */
    recordFailure(tweetId: string, failure: { url?: string; error: string }): Promise<void>;

    /**
     * 再処理する失敗ツイートを、失敗した日時の古い順に返す
     * @param maxAttempts - この回数以上失敗したツイートは返さない
     */
    listRetryableFailures(maxAttempts: number): Promise<FailedTweet[]>;

    /**
     * 失敗記録の件数を返す
     * @param maxAttempts - 再処理の上限回数
     * @returns total: 全件、exhausted: 上限に達して再処理しない件数
     */
    countFailures(maxAttempts: number): Promise<{ total: number; exhausted: number }>;

    /**
     * データベース接続を閉じる
     */
    close(): void;
}
