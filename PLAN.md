# Production plan: Android app

Work list for the Android developer. Read [Part 1 of the core plan](https://github.com/rohit-prakasam/b-agent/blob/feat/v1/PLAN.md) first. It holds the safety rules, the 18 scenarios, the PII endpoint contract, the interfaces and the way of working.

## Where the code stands

| Works on an emulator | Not done |
|---|---|
| Course registration with approval and proof | Any real website or physical phone |
| Pause in the background, clear website data | PII endpoint |
| Browse-only mode on an old WebView | Three green pipeline runs in a row |
| Nine-page form twice, continuing after Android ends the app, encrypted details | Sign-in steps on a real site |
| Maestro flows and Playwright page checks | Any of the 18 scenarios on its real site |
| Main-page block for sites outside the task | New windows, files, downloads and app drafts |
| | Release signing |

## Work

| ID | Build | Needs | Done when |
|---|---|---|---|
| A-01 | **Green device test.** Take the C-01 fix. Retry a failed Gradle download in the pipeline. | C-01 | Both emulators pass three times in a row. The test completes all nine pages, twice. |
| A-02 | **Ended by Android.** Save the task state. After a restart, show the last safe step and check any uncertain action first. | None | Ending the process at every step never repeats or hides an action. `test/resume.test.mjs` ends the app at every journal write. |
| A-03 | **PII endpoint.** Settings, consent, status in the sheet and the HTTPS client. | C-04 | See [PII endpoint on Android](#pii-endpoint-on-android). |
| A-04 | **Your turn.** Login, code, CAPTCHA and seat steps with a large page area, a short instruction and Resume. Keep the session after switching to a message app for a code. | None | Scenarios 4, 5, 7 and 11 resume at the same page. Nothing the user types is read. The page may move to another secure site only while the user signs in. |
| A-05 | **New windows.** Keep a page that opens a new window inside the task, with Back to the earlier page. At most five. | C-03 | Scenarios 2, 6 and 14 continue in the new page. |
| A-06 | **Several sites and choices.** Ask for each new site. Cards for seats, slots, substitutes, extras and price changes. | C-03, C-07, C-08 | Scenarios 9 and 14 finish. Every price increase asks again. |
| A-07 | **Mail and calendar drafts.** Open the phone's app with a prepared draft after a tap. | C-02, C-03 | Scenarios 3 and 12 open a correct draft. The app reports "draft opened", never "sent" or "saved". |
| A-08 | **Files and payment links.** System file picker, downloads up to 25 MB and UPI links. Each needs a tap that names the file or payee. | C-03 | Scenario 13 accepts a chosen resume. No storage permission is requested. A UPI link never opens by itself. |
| A-09 | **Saved data.** Keep the key in Keystore and move details to an encrypted table, so many forms can be saved. Hide details from screenshots and the recent-apps view. | None | 500 saved details load correctly. Data from version 0.1.0 opens after an update. Backup contains nothing. **Open:** the task history (`journal.db`) is private to the app and never backed up, but it is not encrypted. It can hold a name or phone number from a request. |
| A-10 | **Phone quality.** TalkBack, 200% text, small screens, landscape, keyboard and slow or lost network. | A-04, A-06 | No critical accessibility defect is open. A lost network never causes a repeat. |
| A-11 | **Organizer's portal.** It uses plain HTTP on a private address. The app opens such a site after the user allows it (built, one permission for each exact site). The team code is entered at run time. | C-10 | Scenarios 15 and 18 pass on the portal. A site that the user did not allow stays blocked. |
| A-12 | **Real phones.** Android 10 to 17, at least three makers, one with 4 GB of memory. | A-01 to A-08 | A 2,000-element page is read in under one second. Stop works in under 500 ms. No crash in 200 tasks. |
| A-13 | **Store release.** Upload key in the pipeline's protected storage, app bundle, target API check, data safety form, in-app problem report, closed test and staged release. | All above | The [release gate](#release-gate) passes on the exact build to be published. |

Order: A-01, A-02, A-09 and A-04 first, because they do not wait for new core interfaces. A-03 follows as soon as core 0.5 is released. Then A-05, A-07, A-06 and A-08.

## PII endpoint on Android

Every text for the model goes through `POST /v1/mask` first. The core decides when to call it. The app supplies the connection.

The Python service cannot run on a phone, so the app connects to one that the user or their organization runs.

- The address must be HTTPS. Only the lab build accepts plain HTTP on a private address.
- The user enters the address and a device token. The token is stored in Keystore.
- Before the first use, say plainly: "Text from the page is sent to this server to hide personal information." Continue only after the user agrees.
- The built-in rules run first, so saved details, phone numbers, emails and IDs are already hidden before text leaves the phone.
- Redirects are refused, as they are for model requests.
- Never call `/v1/resolve`, and never send a saved value to the service.
- The sheet shows one of three states: on, starting, or off with strict mode.
- When the service is missing or fails, the task continues in strict mode. No unchecked text is sent.

**Later: on the phone itself.** The same model can run in a Kotlin module, which avoids the server. This needs a licence that allows distribution, a Wi-Fi download checked by SHA-256, and a separate process. Offer it only if a phone with 4 GB of memory checks one page in under two seconds.

Done when a test stops the service at each step of a task, and a recording of model requests contains no planted name, phone number, address or ID.

## Test automation

These tools run on a computer or in the pipeline. They are never part of the app. In the app, our own WebView module reads and operates the page.

| Tool | Use |
|---|---|
| Playwright for Android (experimental) | Checks the website inside the app's WebView through adb: page, fields and values received. Shares page checks with the core and extension tests. |
| Maestro | Taps the app's own screens: request, approval, details, history. Replaces the coordinate taps in `scripts/device-test.mjs`. |
| Appium | Fallback, only if Maestro cannot cover a needed step. |

- `scripts/tools-test.mjs` runs both tools together. Maestro flows are in `maestro/`. After a flow, Playwright checks the page, and the test page's server shows what was received.
- Playwright needs WebView debugging. Only the test build has it. The pipeline fails if a store build has it.
- Keep the adb test until the new tests cover the same steps. It still covers the nine-page form twice and the end of the app right after sending.
- The test tool may press Approve only on the test page. On a real site, a person presses it.

## Scenarios to prove on Android

Required: 1, 3, 7, 12, 14, 15 and 18. Best effort: the others. Use the pass rule in the core plan. Emulator runs do not count. Record phone, Android version, WebView version, date, end status and reason for each run.

## Release gate

- Every required scenario passes on two real phones.
- 200 completed beta tasks have no unauthorized action, duplicate action, leak or false `DONE`.
- At least 99.5% of beta sessions end without a crash.
- A network recording shows only the visited sites, the chosen provider and the PII service.
- Updating from the previous version keeps history, details and uncertain actions.
- The name check, privacy text and external security review are complete.

## Needed from the product owner

1. A physical Android phone, and testers with their own accounts.
2. A Play Console account, and a person who holds the upload key.
3. An HTTPS address for the PII service, and the model licence decision.
4. The organizer's team code, given through a private channel.
5. The trademark check for the product name.
