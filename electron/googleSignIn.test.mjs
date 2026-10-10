/**
 * The whole Google sign-in loop against a fake Google: a fake browser that follows the sign-in URL
 * and redirects back, and a fake token endpoint that checks the PKCE proof.
 *
 *   npm run build:electron && node electron/googleSignIn.test.mjs
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import http from "node:http";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { beginGoogleSignIn, createPkce, buildAuthUrl, choosePrivateBrowser, SignInFailure } = require(
  "../dist-electron/electron/auth/googleSignIn.js",
);

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.stack?.split("\n").slice(0, 3).join(" | ") ?? err.message}`);
    failed += 1;
  }
}

const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A stand-in for oauth2.googleapis.com/token that verifies the PKCE proof. */
async function fakeTokenServer({ fail = false } = {}) {
  const seen = { requests: [], challenge: null };
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const form = Object.fromEntries(new URLSearchParams(body));
      seen.requests.push(form);
      const proof = b64url(createHash("sha256").update(form.code_verifier ?? "").digest());
      const ok = !fail && form.grant_type === "authorization_code" && form.client_secret === "secret" && proof === seen.challenge;
      res.writeHead(ok ? 200 : 400, { "content-type": "application/json" });
      res.end(JSON.stringify(ok ? { id_token: "fake.id.token" } : { error: fail ? "invalid_grant" : "bad_request" }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { seen, url: `http://127.0.0.1:${server.address().port}/token`, close: () => server.close() };
}

const get = (url) =>
  new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode, body }));
      })
      .on("error", reject);
  });

const CONFIG = { clientId: "client-1", clientSecret: "secret", domain: "pcu.edu.ph" };

/** Run a sign-in where the fake browser behaves as `behave(authUrl)` says. */
async function run({ behave, config = CONFIG, timeoutMs = 3000, token } = {}) {
  const tokens = token ?? (await fakeTokenServer());
  const opened = [];
  const pending = await beginGoogleSignIn({
    config,
    timeoutMs,
    tokenUrl: tokens.url,
    fetchFn: (url, init) => fetch(url, init),
    openBrowser: async (url) => {
      opened.push(url);
      tokens.seen.challenge = new URL(url).searchParams.get("code_challenge");
      await behave?.(new URL(url), tokens);
    },
  });
  return { pending, tokens, opened };
}

/** The browser finishes sign-in: Google redirects back with a code. */
const approve = (overrides = {}) => async (url) => {
  const redirect = new URL(url.searchParams.get("redirect_uri"));
  redirect.searchParams.set("code", overrides.code ?? "auth-code-1");
  redirect.searchParams.set("state", overrides.state ?? url.searchParams.get("state"));
  setTimeout(() => get(redirect.toString()).catch(() => {}), 20);
};

console.log("googleSignIn");

await test("PKCE: the challenge is the SHA-256 of the verifier, and values never repeat", () => {
  const a = createPkce();
  const b = createPkce();
  assert.equal(a.challenge, b64url(createHash("sha256").update(a.verifier).digest()));
  assert.ok(a.verifier.length >= 43 && a.verifier.length <= 128);
  assert.notEqual(a.verifier, b.verifier);
  assert.notEqual(a.state, b.state);
  assert.notEqual(a.nonce, b.nonce);
  assert.notEqual(a.state, a.nonce);
});

await test("the sign-in URL asks for the right things and always shows the account chooser", () => {
  const pkce = createPkce();
  const u = new URL(buildAuthUrl({ clientId: "c", redirectUri: "http://127.0.0.1:5/callback", pkce, domain: "pcu.edu.ph" }));
  const q = u.searchParams;
  assert.equal(u.origin + u.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(q.get("response_type"), "code");
  assert.equal(q.get("code_challenge_method"), "S256");
  assert.equal(q.get("prompt"), "select_account");
  assert.equal(q.get("hd"), "pcu.edu.ph");
  assert.equal(q.get("scope"), "openid email profile");
  assert.equal(q.get("nonce"), pkce.nonce);
  assert.equal(q.get("state"), pkce.state);
});

await test("happy path: returns the ID token and the nonce it must contain", async () => {
  const { pending, tokens, opened } = await run({ behave: approve() });
  const { idToken, nonce } = await pending.result;
  assert.equal(idToken, "fake.id.token");
  assert.equal(nonce, new URL(opened[0]).searchParams.get("nonce"));
  assert.equal(tokens.seen.requests.length, 1);
  assert.equal(tokens.seen.requests[0].code, "auth-code-1");
  tokens.close();
});

await test("the redirect target is loopback only", async () => {
  const { pending, tokens, opened } = await run({ behave: approve() });
  const redirect = new URL(new URL(opened[0]).searchParams.get("redirect_uri"));
  assert.equal(redirect.hostname, "127.0.0.1");
  assert.equal(redirect.pathname, "/callback");
  await pending.result;
  tokens.close();
});

await test("a redirect with the wrong state is rejected and the code is never exchanged", async () => {
  const { pending, tokens } = await run({ behave: approve({ state: "forged" }) });
  await assert.rejects(pending.result, (e) => e instanceof SignInFailure && e.code === "state_mismatch");
  assert.equal(tokens.seen.requests.length, 0, "no token request for a forged redirect");
  tokens.close();
});

await test("the person cancelling in Google is reported as denied", async () => {
  const { pending, tokens } = await run({
    behave: async (url) => {
      const r = new URL(url.searchParams.get("redirect_uri"));
      r.searchParams.set("error", "access_denied");
      setTimeout(() => get(r.toString()).catch(() => {}), 20);
    },
  });
  await assert.rejects(pending.result, (e) => e.code === "denied");
  tokens.close();
});

await test("a redirect with no code fails cleanly", async () => {
  const { pending, tokens } = await run({
    behave: async (url) => {
      const r = new URL(url.searchParams.get("redirect_uri"));
      r.searchParams.set("state", url.searchParams.get("state"));
      setTimeout(() => get(r.toString()).catch(() => {}), 20);
    },
  });
  await assert.rejects(pending.result, (e) => e.code === "no_code");
  tokens.close();
});

await test("nobody finishing in time times out and frees the port", async () => {
  const { pending, tokens, opened } = await run({ timeoutMs: 150 });
  await assert.rejects(pending.result, (e) => e.code === "timeout");
  const redirect = new URL(new URL(opened[0]).searchParams.get("redirect_uri"));
  await new Promise((r) => setTimeout(r, 600));
  await assert.rejects(get(redirect.toString()), /ECONNREFUSED/);
  tokens.close();
});

await test("cancel() ends a pending sign-in", async () => {
  const { pending, tokens } = await run({});
  setTimeout(() => pending.cancel(), 30);
  await assert.rejects(pending.result, (e) => e.code === "cancelled");
  tokens.close();
});

await test("a repeated hit on the callback link does not change the result", async () => {
  const { pending, tokens } = await run({
    behave: async (url) => {
      const r = new URL(url.searchParams.get("redirect_uri"));
      r.searchParams.set("code", "c1");
      r.searchParams.set("state", url.searchParams.get("state"));
      setTimeout(() => get(r.toString()).catch(() => {}), 20);
      setTimeout(() => get(r.toString()).catch(() => {}), 40);
    },
  });
  const { idToken } = await pending.result;
  assert.equal(idToken, "fake.id.token");
  assert.equal(tokens.seen.requests.length, 1, "the code is exchanged once");
  tokens.close();
});

await test("other paths on the loopback server are 404", async () => {
  const { pending, tokens, opened } = await run({});
  const base = new URL(new URL(opened[0]).searchParams.get("redirect_uri"));
  assert.equal((await get(`http://127.0.0.1:${base.port}/admin`)).status, 404);
  assert.equal((await get(`http://127.0.0.1:${base.port}/`)).status, 404);
  pending.cancel();
  await assert.rejects(pending.result);
  tokens.close();
});

await test("the callback page tells the person what to do", async () => {
  let page;
  const { pending, tokens } = await run({
    behave: async (url) => {
      const r = new URL(url.searchParams.get("redirect_uri"));
      r.searchParams.set("code", "c1");
      r.searchParams.set("state", url.searchParams.get("state"));
      setTimeout(async () => (page = await get(r.toString())), 20);
    },
  });
  await pending.result;
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(page.status, 200);
  assert.match(page.body, /return to Runa/);
  tokens.close();
});

await test("missing Google configuration fails before anything is opened", async () => {
  let opened = false;
  await assert.rejects(
    beginGoogleSignIn({ config: { clientId: "", clientSecret: "", domain: "pcu.edu.ph" }, openBrowser: () => (opened = true), fetchFn: fetch }),
    (e) => e.code === "not_configured",
  );
  assert.equal(opened, false);
});

await test("a browser that cannot be launched is reported, and the listener is released", async () => {
  const tokens = await fakeTokenServer();
  const pending = await beginGoogleSignIn({
    config: CONFIG,
    tokenUrl: tokens.url,
    fetchFn: fetch,
    openBrowser: () => {
      throw new Error("spawn ENOENT");
    },
  });
  await assert.rejects(pending.result, (e) => e.code === "browser_failed");
  tokens.close();
});

await test("Google refusing the code exchange is reported without an ID token", async () => {
  const token = await fakeTokenServer({ fail: true });
  const { pending } = await run({ behave: approve(), token });
  await assert.rejects(pending.result, (e) => e.code === "token_exchange_failed" && /invalid_grant/.test(e.message));
  token.close();
});

await test("a failing network during the exchange is reported, not thrown raw", async () => {
  const pending = await beginGoogleSignIn({
    config: CONFIG,
    tokenUrl: "http://127.0.0.1:1/token",
    fetchFn: (url, init) => fetch(url, init),
    openBrowser: (u) => approve()(new URL(u)),
  });
  await assert.rejects(pending.result, (e) => e instanceof SignInFailure && e.code === "token_exchange_failed");
});

await test("the private-browser choice prefers Chrome incognito, then Edge InPrivate, else nothing", () => {
  const env = { ProgramFiles: "C:\\PF", "ProgramFiles(x86)": "C:\\PF86", LOCALAPPDATA: "C:\\Users\\L" };
  const only = (...paths) => (p) => paths.includes(p);
  assert.deepEqual(choosePrivateBrowser(only("C:\\PF\\Google\\Chrome\\Application\\chrome.exe", "C:\\PF86\\Microsoft\\Edge\\Application\\msedge.exe"), env), {
    exe: "C:\\PF\\Google\\Chrome\\Application\\chrome.exe",
    args: ["--incognito", "--new-window"],
  });
  assert.deepEqual(choosePrivateBrowser(only("C:\\PF86\\Microsoft\\Edge\\Application\\msedge.exe"), env), {
    exe: "C:\\PF86\\Microsoft\\Edge\\Application\\msedge.exe",
    args: ["--inprivate", "--new-window"],
  });
  assert.equal(choosePrivateBrowser(() => false, env), null);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
