import fs from "node:fs/promises";

import { chromium } from "playwright";
import { filterStorageState } from "./lib/loadAuthState.js";

const AUTH_FILE = "auth.json";

(async () => {
    console.log("Windows側のChrome (localhost:9222) に接続します...");

    try {
        // connectOverCDP を使用して既存のChromeに接続
        const browser = await chromium.connectOverCDP("http://localhost:9222");

        // 既存のコンテキスト（タブが開いている状態）を取得
        const context = browser.contexts()[0];

        console.log("接続に成功しました。");
        console.log("ブラウザ（Windows側）でTwitter (X) にログインしてください。");
        console.log("ログインが完了したら、このWSLターミナルでEnterキーを押してください...");

        // ユーザーが手動でログインするのを待つ
        await new Promise((resolve) => process.stdin.once("data", resolve));

        // ログイン後のストレージ状態（Cookieなど）を取得し、x.com / twitter.com のものだけに絞って保存する
        // CDP 接続先のブラウザには無関係なサイトの認証情報も入っているため、ファイルに残さない
        const { state, keptCookies, removedCookies, removedOrigins } = filterStorageState(await context.storageState());
        await fs.writeFile(AUTH_FILE, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
        // 既存ファイルを上書きした場合は mode が適用されないため、明示的に絞る
        await fs.chmod(AUTH_FILE, 0o600);

        console.log(`${AUTH_FILE} を保存しました。Cookie ${keptCookies} 件 (x.com / twitter.com 以外の Cookie ${removedCookies} 件と localStorage ${removedOrigins} 件を除外)`);
        if (keptCookies === 0) {
            console.warn("x.com / twitter.com の Cookie がありません。ログインが完了しているか確認してください。");
        }

        // 接続を切断（ブラウザは閉じない）
        await browser.close();
    } catch (e) {
        console.error("接続に失敗しました。");
        console.error("Windows側でChromeが --remote-debugging-port=9222 で起動しているか、");
        console.error("WSLの networkingMode が mirrored になっているか確認してください。");
        console.error(e);
    }
})();
