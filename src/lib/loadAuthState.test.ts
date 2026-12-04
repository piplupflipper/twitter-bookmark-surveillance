import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { filterStorageState, isAllowedHost } from "./loadAuthState.js";

const cookie = (name: string, domain: string) => ({
    name,
    value: "v",
    domain,
    path: "/",
    expires: -1,
    httpOnly: true,
    secure: true,
    sameSite: "Lax" as const,
});

describe("isAllowedHost", () => {
    it("x.com / twitter.com とそのサブドメインだけを許可する", () => {
        for (const host of ["x.com", ".x.com", "api.x.com", "twitter.com", ".twitter.com", "mobile.twitter.com", "X.COM"]) {
            assert.equal(isAllowedHost(host), true, host);
        }
        for (const host of ["github.com", ".google.com", "notx.com", "x.com.evil.example", "twitter.com.example", "abcx.com"]) {
            assert.equal(isAllowedHost(host), false, host);
        }
    });
});

describe("filterStorageState", () => {
    it("x.com / twitter.com 以外の Cookie と origins を除外する", () => {
        const result = filterStorageState({
            cookies: [cookie("auth_token", ".x.com"), cookie("ct0", ".x.com"), cookie("guest_id", ".twitter.com"), cookie("user_session", "github.com"), cookie("SID", ".google.com")],
            origins: [
                { origin: "https://x.com", localStorage: [{ name: "a", value: "b" }] },
                { origin: "https://github.com", localStorage: [{ name: "c", value: "d" }] },
            ],
        });

        assert.deepEqual(
            result.state.cookies.map((c) => c.name),
            ["auth_token", "ct0", "guest_id"],
        );
        assert.deepEqual(
            result.state.origins.map((o) => o.origin),
            ["https://x.com"],
        );
        assert.equal(result.keptCookies, 3);
        assert.equal(result.removedCookies, 2);
        assert.equal(result.removedOrigins, 1);
    });
});
