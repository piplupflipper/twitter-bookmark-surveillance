import fs from "node:fs/promises";

import type { BrowserContextOptions } from "playwright";

type StorageState = Exclude<BrowserContextOptions["storageState"], string | undefined>;

/**
 * コンテキストに読み込むことを許すドメイン (サブドメインを含む)
 */
const ALLOWED_DOMAINS = ["x.com", "twitter.com"];

/**
 * ホスト名 (Cookie の domain なら先頭の "." 付きも可) が許可ドメインかその配下かを判定する
 */
export const isAllowedHost = (host: string): boolean => {
    const normalized = host.replace(/^\./, "").toLowerCase();
    return ALLOWED_DOMAINS.some((domain) => normalized === domain || normalized.endsWith(`.${domain}`));
};

const isAllowedOrigin = (origin: string): boolean => {
    try {
        return isAllowedHost(new URL(origin).hostname);
    } catch {
        return false;
    }
};

export type FilteredStorageState = {
    state: StorageState;
    keptCookies: number;
    removedCookies: number;
    removedOrigins: number;
};

/**
 * storageState から x.com / twitter.com 以外の Cookie と localStorage (origins) を取り除く
 */
export const filterStorageState = (state: StorageState): FilteredStorageState => {
    const cookies = state.cookies ?? [];
    const origins = state.origins ?? [];

    const keptCookies = cookies.filter((cookie) => isAllowedHost(cookie.domain));
    const keptOrigins = origins.filter((origin) => isAllowedOrigin(origin.origin));

    return {
        state: { cookies: keptCookies, origins: keptOrigins },
        keptCookies: keptCookies.length,
        removedCookies: cookies.length - keptCookies.length,
        removedOrigins: origins.length - keptOrigins.length,
    };
};

/**
 * auth.json (storageState) を読み込み、x.com / twitter.com のものだけに絞って返す
 * @param authFile - storageState の JSON ファイルのパス
 */
export const loadAuthState = async (authFile: string): Promise<StorageState> => {
    const raw = JSON.parse(await fs.readFile(authFile, "utf-8")) as StorageState;
    const { state, keptCookies, removedCookies, removedOrigins } = filterStorageState(raw);

    console.log(`${authFile} から Cookie を ${keptCookies} 件読み込みました (x.com / twitter.com 以外の Cookie ${removedCookies} 件と localStorage ${removedOrigins} 件を除外)`);
    if (keptCookies === 0) {
        console.warn(`${authFile} に x.com / twitter.com の Cookie がありません ログイン状態にならない可能性があります`);
    }
    return state;
};
