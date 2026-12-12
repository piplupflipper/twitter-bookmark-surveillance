/**
 * 環境変数から読み込む実行時設定
 */

/**
 * page.goto の待機条件 (Playwright の waitUntil と同じ値)
 */
export type GotoWaitUntil = "load" | "domcontentloaded" | "networkidle" | "commit";

const GOTO_WAIT_UNTIL_VALUES: readonly GotoWaitUntil[] = ["load", "domcontentloaded", "networkidle", "commit"];

/**
 * Playwright の proxy オプションに渡す値
 */
export type ProxyConfig = {
    server: string;
    username?: string;
    password?: string;
};

export type AppConfig = {
    /** 未設定なら undefined (プロキシを使わない) */
    proxy?: ProxyConfig;
    /** TLS 証明書エラーを無視するか (TLS 割り込みのあるプロキシ向け) */
    ignoreHTTPSErrors: boolean;
    /** ページ遷移の待機条件とタイムアウト */
    goto: {
        waitUntil: GotoWaitUntil;
        timeoutMs: number;
    };
    /** 失敗したツイートを再処理する上限回数 (この回数失敗したら再処理しない) */
    retryMaxAttempts: number;
    /**
     * 直近のみスキャン: 処理済みツイートにこの回数連続で遭遇したら
     * スクロールを打ち切る。未設定なら全量スキャンする
     */
    stopAfterProcessedStreak?: number;
};

export const DEFAULT_GOTO_WAIT_UNTIL: GotoWaitUntil = "domcontentloaded";
export const DEFAULT_GOTO_TIMEOUT_MS = 120000;
export const DEFAULT_RETRY_MAX_ATTEMPTS = 5;

type Env = Record<string, string | undefined>;

/**
 * 空文字を未設定として扱う
 */
const readEnv = (env: Env, key: string): string | undefined => {
    const value = env[key]?.trim();
    return value ? value : undefined;
};

const parseBoolean = (key: string, value: string | undefined): boolean => {
    if (value === undefined) return false;
    const normalized = value.toLowerCase();
    if (["1", "true", "yes", "on"].includes(normalized)) return true;
    if (["0", "false", "no", "off"].includes(normalized)) return false;
    throw new Error(`${key} の値が不正です: "${value}" (true / false を指定してください)`);
};

/**
 * PROXY_SERVER / PROXY_USERNAME / PROXY_PASSWORD からプロキシ設定を組み立てる
 * PROXY_SERVER に認証情報が含まれる場合 (http://user:pass@host:port) は分解して使う
 */
const loadProxyConfig = (env: Env): ProxyConfig | undefined => {
    const rawServer = readEnv(env, "PROXY_SERVER");
    let username = readEnv(env, "PROXY_USERNAME");
    let password = readEnv(env, "PROXY_PASSWORD");

    if (!rawServer) {
        if (username || password) {
            throw new Error("PROXY_USERNAME / PROXY_PASSWORD を使うには PROXY_SERVER も設定してください");
        }
        return undefined;
    }

    let server = rawServer;
    if (rawServer.includes("@")) {
        let url: URL;
        try {
            url = new URL(rawServer);
        } catch {
            throw new Error(`PROXY_SERVER の値が URL として解釈できません: "${rawServer}"`);
        }
        username ??= url.username ? decodeURIComponent(url.username) : undefined;
        password ??= url.password ? decodeURIComponent(url.password) : undefined;
        url.username = "";
        url.password = "";
        server = `${url.protocol}//${url.host}`;
    }

    return { server, username, password };
};

const loadGotoConfig = (env: Env): AppConfig["goto"] => {
    const rawWaitUntil = readEnv(env, "GOTO_WAIT_UNTIL");
    const waitUntil = (rawWaitUntil ?? DEFAULT_GOTO_WAIT_UNTIL) as GotoWaitUntil;
    if (!GOTO_WAIT_UNTIL_VALUES.includes(waitUntil)) {
        throw new Error(`GOTO_WAIT_UNTIL の値が不正です: "${rawWaitUntil}" (${GOTO_WAIT_UNTIL_VALUES.join(" / ")} のいずれかを指定してください)`);
    }

    const rawTimeout = readEnv(env, "GOTO_TIMEOUT_MS");
    const timeoutMs = rawTimeout === undefined ? DEFAULT_GOTO_TIMEOUT_MS : Number(rawTimeout);
    if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
        throw new Error(`GOTO_TIMEOUT_MS の値が不正です: "${rawTimeout}" (正の整数のミリ秒を指定してください)`);
    }

    return { waitUntil, timeoutMs };
};

const parsePositiveInteger = (key: string, value: string | undefined, defaultValue: number): number => {
    const parsed = value === undefined ? defaultValue : Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0) {
        throw new Error(`${key} の値が不正です: "${value}" (正の整数を指定してください)`);
    }
    return parsed;
};

/**
 * 環境変数から実行時設定を読み込む
 * @param env - 読み込む環境変数 (既定は process.env)
 * @throws 値が不正な場合
 */
export const loadConfig = (env: Env = process.env): AppConfig => {
    return {
        proxy: loadProxyConfig(env),
        ignoreHTTPSErrors: parseBoolean("IGNORE_HTTPS_ERRORS", readEnv(env, "IGNORE_HTTPS_ERRORS")),
        goto: loadGotoConfig(env),
        retryMaxAttempts: parsePositiveInteger("RETRY_MAX_ATTEMPTS", readEnv(env, "RETRY_MAX_ATTEMPTS"), DEFAULT_RETRY_MAX_ATTEMPTS),
        stopAfterProcessedStreak: (() => {
            const raw = readEnv(env, "STOP_AFTER_PROCESSED_STREAK");
            return raw === undefined ? undefined : parsePositiveInteger("STOP_AFTER_PROCESSED_STREAK", raw, 1);
        })(),
    };
};

/**
 * プロキシ設定を、子プロセス (ffmpeg) の http_proxy 環境変数に渡す URL にする
 */
export const toProxyUrl = (proxy: ProxyConfig): string => {
    const server = /^[a-z][a-z0-9+.-]*:\/\//i.test(proxy.server) ? proxy.server : `http://${proxy.server}`;
    const url = new URL(server);
    if (proxy.username) url.username = encodeURIComponent(proxy.username);
    if (proxy.password) url.password = encodeURIComponent(proxy.password);
    return url.href.replace(/\/$/, "");
};
