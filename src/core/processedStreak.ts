/**
 * 直近のみスキャンするための「処理済み連続数」トラッカー。
 *
 * ブックマーク一覧は新しい順に並ぶため、処理済みツイートが一定数連続したら
 * それより古いものも処理済みとみなしてスクロールを打ち切れる。
 * 未処理ツイートに遭遇したら連続数はリセットされる。
 */
export type ProcessedStreakTracker = {
    /** 処理済みツイートに遭遇した。打ち切り条件に達したら true を返す */
    recordProcessed: () => boolean;
    /** 未処理ツイートに遭遇した。連続数をリセットする */
    recordUnprocessed: () => void;
    /** 現在の連続数 */
    readonly streak: number;
};

/**
 * @param threshold - この回数連続で処理済みに遭遇したら打ち切る。
 *                    undefined なら打ち切らない (全量スキャン)
 */
export const createProcessedStreakTracker = (threshold: number | undefined): ProcessedStreakTracker => {
    let streak = 0;
    return {
        recordProcessed: () => {
            streak++;
            return threshold !== undefined && streak >= threshold;
        },
        recordUnprocessed: () => {
            streak = 0;
        },
        get streak() {
            return streak;
        },
    };
};
