/**
 * スクロール中に観測したツイートのうち、保存・スキップ・失敗記録の
 * いずれにも至らなかった ID を返す。
 *
 * 仮想リストのスクロールでは、画面を通過したツイートが処理に回らないまま
 * DOM から消えることがある。観測した ID と処理結果を突き合わせることで、
 * そうした取りこぼしを検出して failures に記録し、次回の再処理対象にできる。
 */
export const findUnaccountedTweetIds = (args: {
    /** スクロール中に観測したすべてのツイート ID */
    observed: Iterable<string>;
    /** 保存・スキップ・失敗記録など、結果が確定したツイート ID */
    accounted: ReadonlySet<string>;
}): string[] => {
    const unaccounted: string[] = [];
    const seen = new Set<string>();
    for (const tweetId of args.observed) {
        if (seen.has(tweetId)) continue;
        seen.add(tweetId);
        if (!args.accounted.has(tweetId)) unaccounted.push(tweetId);
    }
    return unaccounted;
};
