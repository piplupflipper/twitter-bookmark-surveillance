import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { runAsync } from "../lib/runAsync.js";

import type { FailedTweet, ITweetRepository, TweetData } from "../interfaces/ITweetRepository.js";

/**
 * 初版のスキーマ (user_version = 0)
 * 既存 DB との互換のため、ここは変更せずマイグレーションで拡張する
 */
const BASE_SCHEMA = `
CREATE TABLE IF NOT EXISTS processed_tweets (
    id TEXT PRIMARY KEY,
    processed_at TEXT NOT NULL,
    tweet_text TEXT,
    image_filename_1 TEXT,
    image_filename_2 TEXT,
    image_filename_3 TEXT,
    image_filename_4 TEXT,
    video_filename TEXT,
    url TEXT
);
`;

/** 保存ファイル名: (ツイートID)_(yyyy-mm-dd_HH-MM-SS)_(番号).(拡張子) */
const IMAGE_FILENAME_PATTERN = /^(\d+)_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_(\d+)\.[A-Za-z0-9]+$/;
/** 保存ファイル名: (ツイートID)_(yyyy-mm-dd_HH-MM-SS)_video.mp4 */
const VIDEO_FILENAME_PATTERN = /^(\d+)_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_video\.mp4$/;

type MigrationContext = {
    db: DatabaseSync;
    /** 画像・動画ファイルの保存先 */
    mediaDir: string;
};

/**
 * マイグレーション一覧。配列の i 番目を適用すると user_version が i + 1 になる
 */
const MIGRATIONS: ((ctx: MigrationContext) => void)[] = [
    // v1: 著者・投稿日時・本文の途切れ (#4 #5)、メディアの別テーブル化 (#3)、失敗記録 (#2)
    ({ db, mediaDir }) => {
        db.exec(`
ALTER TABLE processed_tweets ADD COLUMN author_handle TEXT;
ALTER TABLE processed_tweets ADD COLUMN author_name TEXT;
ALTER TABLE processed_tweets ADD COLUMN tweet_created_at TEXT;
ALTER TABLE processed_tweets ADD COLUMN text_truncated INTEGER;

CREATE TABLE tweet_media (
    tweet_id TEXT NOT NULL REFERENCES processed_tweets (id),
    kind TEXT NOT NULL CHECK (kind IN ('image', 'video')),
    idx INTEGER NOT NULL,
    filename TEXT NOT NULL,
    PRIMARY KEY (tweet_id, filename)
);

CREATE TABLE failures (
    tweet_id TEXT PRIMARY KEY,
    url TEXT,
    error TEXT NOT NULL,
    attempts INTEGER NOT NULL,
    first_failed_at TEXT NOT NULL,
    failed_at TEXT NOT NULL
);

INSERT OR IGNORE INTO tweet_media (tweet_id, kind, idx, filename)
          SELECT id, 'image', 1, image_filename_1 FROM processed_tweets WHERE image_filename_1 IS NOT NULL
UNION ALL SELECT id, 'image', 2, image_filename_2 FROM processed_tweets WHERE image_filename_2 IS NOT NULL
UNION ALL SELECT id, 'image', 3, image_filename_3 FROM processed_tweets WHERE image_filename_3 IS NOT NULL
UNION ALL SELECT id, 'image', 4, image_filename_4 FROM processed_tweets WHERE image_filename_4 IS NOT NULL
UNION ALL SELECT id, 'video', 1, video_filename FROM processed_tweets WHERE video_filename IS NOT NULL;
        `);
        const fromColumns = Number((db.prepare("SELECT COUNT(*) AS n FROM tweet_media").get() as { n: number }).n);

        // 旧スキーマでは 5 枚目以降の画像がファイルだけ保存されて DB に記録されていなかったため、
        // 保存先のファイル名から処理済みツイートのメディアを補完する
        const insertFromFile = db.prepare(`
INSERT OR IGNORE INTO tweet_media (tweet_id, kind, idx, filename)
SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM processed_tweets WHERE id = ?)
        `);
        let fromFiles = 0;
        const filenames = fs.existsSync(mediaDir) ? fs.readdirSync(mediaDir) : [];
        for (const filename of filenames) {
            const image = filename.match(IMAGE_FILENAME_PATTERN);
            const video = filename.match(VIDEO_FILENAME_PATTERN);
            const result = image //
                ? insertFromFile.run(image[1], "image", Number(image[2]), filename, image[1])
                : video
                  ? insertFromFile.run(video[1], "video", 1, filename, video[1])
                  : undefined;
            fromFiles += Number(result?.changes ?? 0);
        }

        console.log(`[DB マイグレーション v1] tweet_media に旧カラムから ${fromColumns} 件、保存先のファイルから ${fromFiles} 件を登録しました`);
    },
];

const getUserVersion = (db: DatabaseSync): number => {
    return Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
};

/**
 * 未適用のマイグレーションを 1 版ずつトランザクションで適用する
 * 既存データがある DB は、適用前に同じディレクトリへバックアップを取る
 */
const migrate = (db: DatabaseSync, dbPath: string, mediaDir: string): void => {
    const current = getUserVersion(db);
    const latest = MIGRATIONS.length;
    if (current > latest) {
        throw new Error(`${dbPath} のスキーマ (v${current}) はこのバージョンのツールより新しいため扱えません (対応: v${latest})`);
    }
    if (current === latest) return;

    const rowCount = Number((db.prepare("SELECT COUNT(*) AS n FROM processed_tweets").get() as { n: number }).n);
    if (rowCount > 0 && dbPath !== ":memory:") {
        const backupPath = `${dbPath}.bak-v${current}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
        db.exec(`VACUUM INTO '${backupPath.replaceAll("'", "''")}'`);
        console.log(`[DB マイグレーション] 適用前の DB をバックアップしました: ${backupPath}`);
    }

    for (let version = current; version < latest; version++) {
        db.exec("BEGIN");
        try {
            MIGRATIONS[version]({ db, mediaDir });
            db.exec(`PRAGMA user_version = ${version + 1}`);
            db.exec("COMMIT");
        } catch (error) {
            db.exec("ROLLBACK");
            throw error;
        }
    }
};

/**
 * ITweetRepository の SQLite 実装を生成するファクトリ
 * @param dbPath - データベースファイルのパス
 * @param options.mediaDir - 画像・動画ファイルの保存先 (既定は DB ファイルと同じディレクトリ)。マイグレーションでの補完に使う
 * @returns ITweetRepository のインスタンス
 */
export const createSqliteTweetRepositoryImpl = (dbPath: string, options: { mediaDir?: string } = {}): ITweetRepository => {
    const db = new DatabaseSync(dbPath);

    // DB初期化
    db.exec(BASE_SCHEMA);
    migrate(db, dbPath, options.mediaDir ?? path.dirname(dbPath));

    const isProcessed = (tweetId: string): Promise<boolean> => {
        return runAsync(() => {
            const stmt = db.prepare("SELECT id FROM processed_tweets WHERE id = ?");
            return !!stmt.get(tweetId);
        });
    };

    const markAsProcessed = (tweetId: string, data: TweetData): Promise<{ recovered: boolean }> => {
        return runAsync(() => {
            const insertTweet = db.prepare(`
INSERT OR IGNORE INTO processed_tweets (
    id,
    processed_at,
    tweet_text,
    image_filename_1,
    image_filename_2,
    image_filename_3,
    image_filename_4,
    video_filename,
    url,
    author_handle,
    author_name,
    tweet_created_at,
    text_truncated
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `);
            const insertMedia = db.prepare("INSERT OR IGNORE INTO tweet_media (tweet_id, kind, idx, filename) VALUES (?, ?, ?, ?)");
            const deleteFailure = db.prepare("DELETE FROM failures WHERE tweet_id = ?");

            const images = data.imageFilenames || [];

            db.exec("BEGIN");
            try {
                // image_filename_1〜4 / video_filename は既存の利用者のために従来どおり書き込む
                // 全件は tweet_media にある
                insertTweet.run(
                    tweetId, //
                    new Date().toISOString(),
                    data.tweetText ?? null,
                    images[0] ?? null,
                    images[1] ?? null,
                    images[2] ?? null,
                    images[3] ?? null,
                    data.videoFilename ?? null,
                    data.url ?? null,
                    data.authorHandle ?? null,
                    data.authorName ?? null,
                    data.tweetCreatedAt ?? null,
                    data.textTruncated === undefined ? null : Number(data.textTruncated),
                );
                images.forEach((filename, i) => {
                    insertMedia.run(tweetId, "image", i + 1, filename);
                });
                if (data.videoFilename) {
                    insertMedia.run(tweetId, "video", 1, data.videoFilename);
                }
                const { changes } = deleteFailure.run(tweetId);
                db.exec("COMMIT");
                return { recovered: Number(changes) > 0 };
            } catch (error) {
                db.exec("ROLLBACK");
                throw error;
            }
        });
    };

    const recordFailure = (tweetId: string, failure: { url?: string; error: string }): Promise<void> => {
        return runAsync(() => {
            const now = new Date().toISOString();
            db.prepare(`
INSERT INTO failures (tweet_id, url, error, attempts, first_failed_at, failed_at)
VALUES (?, ?, ?, 1, ?, ?)
ON CONFLICT (tweet_id) DO UPDATE SET
    url = COALESCE(excluded.url, failures.url),
    error = excluded.error,
    attempts = failures.attempts + 1,
    failed_at = excluded.failed_at
            `).run(tweetId, failure.url ?? null, failure.error, now, now);
        });
    };

    const listRetryableFailures = (maxAttempts: number): Promise<FailedTweet[]> => {
        return runAsync(() => {
            const rows = db.prepare("SELECT tweet_id, url, error, attempts FROM failures WHERE attempts < ? ORDER BY failed_at").all(maxAttempts) as {
                tweet_id: string;
                url: string | null;
                error: string;
                attempts: number;
            }[];
            return rows.map((row) => ({ tweetId: row.tweet_id, url: row.url ?? undefined, error: row.error, attempts: Number(row.attempts) }));
        });
    };

    const countFailures = (maxAttempts: number): Promise<{ total: number; exhausted: number }> => {
        return runAsync(() => {
            const row = db.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(attempts >= ?), 0) AS exhausted FROM failures").get(maxAttempts) as { total: number; exhausted: number };
            return { total: Number(row.total), exhausted: Number(row.exhausted) };
        });
    };

    const close = (): void => {
        db.close();
    };

    return {
        isProcessed,
        markAsProcessed,
        recordFailure,
        listRetryableFailures,
        countFailures,
        close,
    };
};
