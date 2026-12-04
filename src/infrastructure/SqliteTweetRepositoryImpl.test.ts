import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";

import { createSqliteTweetRepositoryImpl } from "./SqliteTweetRepositoryImpl.js";

let dir: string;
let dbPath: string;

beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "tbs-repo-test-"));
    dbPath = path.join(dir, "bookmarks.sqlite");
});

afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * 変更前のツールが作る DB (user_version = 0) と保存ファイルを再現する
 */
const createLegacyDb = () => {
    const db = new DatabaseSync(dbPath);
    db.exec(`
CREATE TABLE processed_tweets (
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
INSERT INTO processed_tweets VALUES ('100', '2026-01-01T00:00:00.000Z', 'five images', '100_2025-12-31_10-00-00_1.jpg', '100_2025-12-31_10-00-00_2.jpg', '100_2025-12-31_10-00-00_3.jpg', '100_2025-12-31_10-00-00_4.jpg', NULL, 'https://x.com/a/status/100');
INSERT INTO processed_tweets VALUES ('200', '2026-01-01T00:00:00.000Z', 'video', NULL, NULL, NULL, NULL, '200_2025-12-31_11-00-00_video.mp4', 'https://x.com/b/status/200');
INSERT INTO processed_tweets VALUES ('300', '2026-01-01T00:00:00.000Z', 'text only', NULL, NULL, NULL, NULL, NULL, NULL);
    `);
    db.close();
    for (const name of [
        "100_2025-12-31_10-00-00_.txt",
        ...[1, 2, 3, 4, 5].map((n) => `100_2025-12-31_10-00-00_${n}.jpg`),
        "200_2025-12-31_11-00-00_video.mp4",
        // DB に無いツイート (失敗して記録されなかった) のファイルは登録しない
        "999_2025-12-31_12-00-00_1.jpg",
        "bookmarks.sqlite-journal-unrelated.txt",
    ]) {
        fs.writeFileSync(path.join(dir, name), "");
    }
};

const query = (sql: string) => {
    const db = new DatabaseSync(dbPath);
    try {
        // node:sqlite の行は null プロトタイプなので、比較のため通常のオブジェクトにする
        // node:sqlite の行は null プロトタイプなので、比較のため通常のオブジェクトにする
        return db
            .prepare(sql)
            .all()
            .map((row) => ({ ...row }));
    } finally {
        db.close();
    }
};

describe("SqliteTweetRepositoryImpl のマイグレーション", () => {
    it("既存の行を保ったまま列とテーブルを追加し、メディアを旧カラムとファイルから移す", () => {
        createLegacyDb();
        createSqliteTweetRepositoryImpl(dbPath).close();

        assert.deepEqual(query("PRAGMA user_version"), [{ user_version: 1 }]);

        const tweets = query("SELECT id, tweet_text, image_filename_1, url, author_handle, author_name, tweet_created_at, text_truncated FROM processed_tweets ORDER BY id");
        assert.equal(tweets.length, 3);
        assert.deepEqual(
            { ...tweets[0] },
            {
                id: "100",
                tweet_text: "five images",
                image_filename_1: "100_2025-12-31_10-00-00_1.jpg",
                url: "https://x.com/a/status/100",
                author_handle: null,
                author_name: null,
                tweet_created_at: null,
                text_truncated: null,
            },
        );

        const media = query("SELECT tweet_id, kind, idx, filename FROM tweet_media ORDER BY tweet_id, kind, idx");
        assert.deepEqual(media, [
            ...[1, 2, 3, 4, 5].map((n) => ({ tweet_id: "100", kind: "image", idx: n, filename: `100_2025-12-31_10-00-00_${n}.jpg` })),
            { tweet_id: "200", kind: "video", idx: 1, filename: "200_2025-12-31_11-00-00_video.mp4" },
        ]);

        assert.deepEqual(query("SELECT COUNT(*) AS n FROM failures"), [{ n: 0 }]);

        const backups = fs.readdirSync(dir).filter((name) => name.startsWith("bookmarks.sqlite.bak-v0-"));
        assert.equal(backups.length, 1);
        const backupDb = new DatabaseSync(path.join(dir, backups[0]));
        assert.deepEqual({ ...backupDb.prepare("SELECT COUNT(*) AS n FROM processed_tweets").get() }, { n: 3 });
        backupDb.close();
    });

    it("2 回目以降の起動ではマイグレーションもバックアップもしない", () => {
        createLegacyDb();
        createSqliteTweetRepositoryImpl(dbPath).close();
        createSqliteTweetRepositoryImpl(dbPath).close();

        assert.equal(fs.readdirSync(dir).filter((name) => name.includes(".bak-")).length, 1);
        assert.equal(query("SELECT * FROM tweet_media").length, 6);
    });

    it("新規 DB は最新のスキーマで作られ、バックアップを作らない", () => {
        createSqliteTweetRepositoryImpl(dbPath).close();
        assert.deepEqual(query("PRAGMA user_version"), [{ user_version: 1 }]);
        assert.equal(fs.readdirSync(dir).filter((name) => name.includes(".bak-")).length, 0);
    });

    it("ツールより新しいスキーマの DB は拒否する", () => {
        const db = new DatabaseSync(dbPath);
        db.exec("PRAGMA user_version = 99");
        db.close();
        assert.throws(() => createSqliteTweetRepositoryImpl(dbPath), /v99/);
    });
});

describe("SqliteTweetRepositoryImpl の保存と失敗記録", () => {
    it("5 枚以上の画像と著者・投稿日時・途切れフラグを保存する", async () => {
        const repo = createSqliteTweetRepositoryImpl(dbPath);
        const images = [1, 2, 3, 4, 5, 6].map((n) => `1_2026-01-01_00-00-00_${n}.jpg`);
        const result = await repo.markAsProcessed("1", {
            tweetText: "hello",
            imageFilenames: images,
            videoFilename: "1_2026-01-01_00-00-00_video.mp4",
            url: "https://x.com/u/status/1",
            authorHandle: "u",
            authorName: "User",
            tweetCreatedAt: "2026-01-01T00:00:00.000Z",
            textTruncated: false,
        });
        repo.close();

        assert.deepEqual(result, { recovered: false });
        assert.deepEqual(
            query("SELECT filename FROM tweet_media WHERE kind = 'image' ORDER BY idx").map((row) => row.filename),
            images,
        );
        assert.equal(query("SELECT * FROM tweet_media WHERE kind = 'video'").length, 1);
        assert.deepEqual(query("SELECT image_filename_4, author_handle, author_name, tweet_created_at, text_truncated FROM processed_tweets"), [
            { image_filename_4: images[3], author_handle: "u", author_name: "User", tweet_created_at: "2026-01-01T00:00:00.000Z", text_truncated: 0 },
        ]);
    });

    it("失敗を記録し、回数を数え、成功したら消す", async () => {
        const repo = createSqliteTweetRepositoryImpl(dbPath);
        await repo.recordFailure("7", { url: "https://x.com/u/status/7", error: "TimeoutError: 1" });
        await repo.recordFailure("7", { error: "TimeoutError: 2" });
        await repo.recordFailure("8", { error: "deleted" });
        await repo.recordFailure("8", { error: "deleted" });
        await repo.recordFailure("8", { error: "deleted" });

        assert.deepEqual(await repo.listRetryableFailures(3), [{ tweetId: "7", url: "https://x.com/u/status/7", error: "TimeoutError: 2", attempts: 2 }]);
        assert.deepEqual(await repo.countFailures(3), { total: 2, exhausted: 1 });

        assert.deepEqual(await repo.markAsProcessed("7", { tweetText: "ok" }), { recovered: true });
        assert.equal(await repo.isProcessed("7"), true);
        assert.deepEqual(await repo.countFailures(3), { total: 1, exhausted: 1 });
        repo.close();
    });

    it("失敗が無ければ件数は 0", async () => {
        const repo = createSqliteTweetRepositoryImpl(dbPath);
        assert.deepEqual(await repo.countFailures(5), { total: 0, exhausted: 0 });
        assert.deepEqual(await repo.listRetryableFailures(5), []);
        repo.close();
    });
});
