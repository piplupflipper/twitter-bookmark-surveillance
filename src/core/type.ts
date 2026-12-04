import type { Locator, Page } from "playwright";
import type { ProxyConfig } from "../config.js";

/**
 * Twitter APIレスポンスの型定義 (必要な部分のみ)
 */
export type TweetDetail = {
    legacy: {
        created_at: string;
        full_text: string;
        extended_entities?: {
            media: {
                type: "video" | "photo" | "animated_gif";
                video_info?: {
                    variants: {
                        bitrate?: number;
                        url: string;
                    }[];
                };
            }[];
        };
    };
};

/**
 * 各保存処理で使うコンテキスト情報をまとめた型
 */
export type SaveContext = {
    article: Locator; //
    page: Page;
    saveDir: string;
    tweetDetail?: TweetDetail; // APIから取得したツイート詳細
    proxy?: ProxyConfig; // 動画ダウンロード (ffmpeg) にも使うプロキシ設定
};
