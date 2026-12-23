# m-agent

Android app for the [b-agent](https://github.com/rohit-prakasam/b-agent) web agent. It works alone on the phone. You enter your own AI provider key. The product name is M&M (malware and masala).

## Commands

```bash
npm ci
npm run typecheck
npm run prebuild        # creates android/
npx expo run:android    # needs JDK 17 and the Android SDK
```

Set `MNM_TEST=1` before `prebuild` for a test build that can open the test page on your computer. A store build contains neither the test page nor the fixed answers. `node scripts/device-test.mjs` then drives it through adb. Any build opens a plain HTTP or private address only after the user allows that exact site.

## Design

- `modules/agent-webview` is a Kotlin WebView. The page reader runs in an isolated script world. Main-page requests to unapproved sites are blocked during a task.
- Model requests go directly to the provider. A redirect is treated as an error, so it cannot carry the key to another host.
- The model key and saved details are encrypted with a key held in Android Keystore. Backup is off.
- A task pauses while the app is in the background.
- If the phone's WebView lacks isolated script worlds, or the startup self-test fails, the app only browses.
- `vendor/` holds the exact core release. `package-lock.json` records its checksum.

## Limits

- Android 10 or later. The application ID is `com.malwareandmasala.mnm`.
- Cookies stay in the app between tasks, so you do not sign in every time. Other apps cannot read them. History has a button that clears them.
- Uploading files, mail and calendar drafts and UPI links are not built yet.
- CI builds are signed with a public debug key. Do not distribute them.

The production plan and open work are in [PLAN.md](PLAN.md).

The full technical document for all three projects is [word_for_presention.md](https://github.com/rohit-prakasam/b-agent/blob/feat/v1/word_for_presention.md).
