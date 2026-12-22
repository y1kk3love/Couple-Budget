# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository. It holds the rules that always apply. The detail for one area is in `docs/guide/`: [wedding](docs/guide/wedding.md), [design](docs/guide/design.md), [motion](docs/guide/motion.md), [csv](docs/guide/csv.md), [testing](docs/guide/testing.md). Read the matching file before working in that area, and update it with the change.

## Running the app

There is **no build step**. The app is plain ES modules served as static files; Firebase SDKs are loaded directly from `https://www.gstatic.com/firebasejs/13.5.1/`. ES modules won't load over `file://`, so `index.html` must be served over HTTP.

**Probe the environment before relying on a runtime.** On the machine this repo lives on, Node 24 (`node`, `npx`) and Python 3.12 are on PATH in both the Bash and PowerShell tools (verified 2026-10-06; a 2026-09-11 session used `node --check` and `npx http-server` here too). A 2026-09-12 session recorded that *neither* existed, so the owner evidently works from more than one environment — run `node --version` first instead of assuming either way. The dependency-free PowerShell static server in the repo works everywhere (verified 2026-10-06: correct MIME types, 404 for missing files):

```powershell
powershell -ExecutionPolicy Bypass -File tools/serve.ps1 -Port 8000
```

`npx http-server -p 8000` and `python -m http.server 8000` work too where those runtimes exist (README lists them as alternatives).

For the Claude desktop Browser pane, `.claude/launch.json` (gitignored — recreate it if missing) points at the same script (this exact config started the pane on 2026-10-06):

```json
{ "version": "0.0.1", "configurations": [ { "name": "couple-budget", "runtimeExecutable": "powershell",
  "runtimeArgs": ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "tools/serve.ps1", "-Port", "8000"], "port": 8000 } ] }
```

`package.json` exists only so that Node reads `.js` as ES modules and to name two commands. There are no dependencies and still no build. Verification is five layers:

1. **Syntax** — `npm run check` (`node tools/check-syntax.js`, every script in the repo). ⚠ Keep `"type": "module"` in `package.json`: without it Node reads `.js` as CommonJS, and `node --check` exits 0 on a file that has `import`/`export` even when it contains a syntax error (reproduced on Node 24).
2. **Node tests** — `npm test` (`node --import ./tests/setup.js --test "tests/*.test.js"`, Node's built-in runner, no packages). `tests/hooks.js` redirects the three Firebase SDK URLs and `firebase.js` to the fake modules in `tools/mock/`, so `tests/db.test.js` runs the real `js/db.js` against an in-memory Firestore. `tests/csv.test.js` covers `js/csvParse.js`, `tests/weddingImport.test.js` covers `js/weddingImport.js` and `js/weddingCalc.js`, `tests/weddingSplit.test.js` covers the per-person split math, `tests/weddingFiles.test.js` covers the wedding file storage (chunking and the upload/read/delete functions), `tests/offline.test.js` covers reads without a connection, and `tests/snapshot.test.js` covers the saved screen, all with made-up data. Put new pure logic where Node can import it (no DOM at module top level) and test it here.
3. **Browser smoke test** — load the app through the local server and confirm zero console errors and that the login screen renders. **Open the real `index.html`, not only the mock, before every push**: it is the only check that uses the real `firebase.js`. On 2026-12-22 a name exported only by the mock's copy passed every mock check and took the live app down (`tests/exports.test.js` now compares the two). `js/app.js` imports every module eagerly, so a syntax error anywhere fails the whole load and shows in the console.
4. **Past the login screen: the mock page.** Signing in needs one of the two allowlisted Google accounts, so the real Firestore is only ever exercised by the owner. `http://localhost:8000/tools/mock/index.html` runs the unmodified app on seeded fake data with no login. Console: `__runSuite(["t20-nowrites", …])`, then `await __suiteWait()`. URL options, helpers and what each check covers: [docs/guide/testing.md](docs/guide/testing.md).
   - **`t20-nowrites` is the data-protection check**: browsing every tab and opening and closing every modal must write nothing except creating this month's fixed-item records. Run it first on a freshly loaded page.
   - After a layout change run `t25-design` and `t31-layout` at 320, 375 and 1280 wide (`t31` also at 1440).

5. **GitHub Actions** (`.github/workflows/check.yml`, name 검사) runs layers 1 and 2 on every push to `main` and on pull requests. It does not gate the deploy: Pages publishes the push either way, so run them locally first.

⚠ **PowerShell scripts in `tools/` must be saved as UTF-8 *with BOM*.** Windows PowerShell 5.1 reads a BOM-less file as CP949, and a Korean comment can then swallow the line after it — `serve.ps1` without a BOM silently skipped its body write and every GET hung. Both scripts carry the BOM; keep it when editing (the Write tool emits no BOM — re-save with `[IO.File]::WriteAllText(path, text, (New-Object Text.UTF8Encoding $true))`).

`.claude/` (session settings, `launch.json`), `excel/` (personal card statements) and `private/` (personal files such as the wedding data export used for the import) are gitignored — don't commit any of them. The repo is public.

Design specs and implementation plans for larger features live in `docs/superpowers/specs/` and `docs/superpowers/plans/` (2026-08 wedding tab, 2026-09-30 motion polish, 2026-11-11 evaluation improvements). Unlike `docs/guide/`, they record the *original* design and are not updated afterwards — the wedding spec still describes a stored `totalBudget` and a 하객 segment, both since replaced (see the wedding section below), and the motion plan describes a scratchpad mock that has since moved into `tools/mock/`. When a spec disagrees with this file or `docs/guide/`, the spec is out of date.

## Deployment

The app is served by **GitHub Pages** (deploy-from-branch; the only workflow file runs the checks, not the deploy). Pushing to `main` triggers a Pages build automatically. **Owner's standing request: when a piece of work is finished and verified, merge it into `main` and push so it deploys** — don't leave finished work sitting on a feature branch. Pages builds occasionally get stuck — the fix used historically is an empty commit (`git commit --allow-empty`) to retrigger. Note that `firebase.js` (including the Firebase keys) is committed and public; access control relies entirely on the `ALLOWED_EMAILS` allowlist and `firestore.rules`, not on config secrecy.

## Protecting the data that is already there

**Owner's standing constraint (2026-11-11): a change must not affect the data already entered.** The Firestore data is the couple's real ledger and wedding budget, and a push to `main` goes live at once.

- No migrations, backfills, or writes that "normalize" existing documents. Reading may coerce a value in memory (`txFromDoc()` in `db.js` turns a string `amount` into a number), but never write it back.
- Don't change document shapes or ID schemes. A new field must be optional.
- When touching a write path, only move toward writing less or asking first. Examples already in the code: the category change asks before touching other transactions, CSV import skips rows that already exist, and editing a fixed item updates only the fields that changed.
- Leave `firestore.rules` alone unless the owner asks. It is pasted by hand, and a bad paste locks both users out. (The wedding 서류 feature reuses two already-allowed collections for this reason; see the wedding section.)
- Anything that would create or rewrite records in past months (for example, backfilling fixed items for months nobody opened) needs the owner's explicit yes.
- Verify on the mock and with `t20-nowrites`. Never test against the real project.
- **Full backup** (`js/backup.js`, the 전체 백업 button in the sidebar): downloads every collection plus `settings/*` as one JSON file, document IDs and fields as stored. It only reads. Wedding file contents are left out (metadata only; see 서류). There is no restore button on purpose; a restore would be done by hand from the file. The CSV export holds transactions only and cannot be imported back, so this file is the only recovery path.

## Configuration that must exist before the app works

- `firebase.js` exports `firebaseConfig` (Firebase project keys) and `ALLOWED_EMAILS` (the only two Google accounts allowed to log in). The auth check is enforced both client-side (`js/auth.js`) and server-side (`firestore.rules`). When changing the allowlist, update **both** places — they are not derived from each other.
- `firestore.rules` must be pasted into the Firebase console; it is not deployed by anything in this repo. The committed file deliberately keeps **placeholder emails** (`your_email@gmail.com` / `partner_email@gmail.com`) in `isAllowed()` — the real addresses (the ones in `firebase.js`) are substituted only when pasting into the console. Don't "fix" the placeholders in the repo, and remember that any re-paste needs that substitution or both users get locked out.

## Architecture

Single-page app with one global mutable `state` object and a single `renderAll()` re-render function. There is no framework, no reactivity layer, and no router.

### Module layout and data flow

```
firebase.js              ← Firebase init + ALLOWED_EMAILS allowlist
js/state.js              ← single shared mutable state (currentYear/Month/View, currentUser, transactions[],
                            transactionsYM, fixedItems[], skippedFixedIds:Set, budget/budgetDefault/budgetMonths, budgetPlans[],
                            budgetPlansReady, saved (화면이 저장본이면 {at, accum}),
                            wedding{config, items, tasks, vendors, events, files, loadError})
js/constants.js          ← CATEGORIES (expense×12, income×4) + getCategoryInfo(); OWNER_COLORS;
                            WEDDING_CATEGORIES/getWeddingCategory, WEDDING_PERIODS, WEDDING_CHECKLIST_TEMPLATE
js/utils.js              ← fmtMoney, fmtMoneyShort, escapeHtml, ymKey, todayStr, showToast, showConfirm, runWrite, invalidField, downloadCSV/downloadFile, ownerName, setupAmountPresets, setupAmountHints/fmtMoneyReading, hasUnsavedInput, emptyStateHTML
js/reads.js              ← 서버에서 확인된 결과만 돌려주는 조회 — readDocs()/readDoc(). 오프라인의 빈 결과를 오류로 바꾼다
js/snapshot.js           ← 마지막으로 본 이번 달 화면을 기기에 저장 — 열 때 먼저 보여 준다 (보여 주기 전용)
js/db.js                 ← 가계부 Firestore reads/writes; mutates state.transactions / state.fixedItems
js/weddingDb.js          ← 결혼 탭 전용 Firestore reads/writes (wedding_* + settings/wedding); mutates state.wedding
js/weddingCalc.js        ← 결혼 탭 계산 순수 함수 — 지출·정산 합계, 진행 상태, 정산 요약·복사 글 (Node 테스트 대상; weddingDb.js가 다시 내보낸다)
js/weddingImport.js      ← 결혼 준비 자료 가져오기의 순수 함수 — 읽기, 문서 변환, 기존 데이터와의 대조 (Node 테스트 대상)
js/weddingFileCalc.js    ← 결혼 서류(계약서 사진·PDF)의 순수 함수 — 조각 나누기·합치기, 형식 검사 (Node 테스트 대상)
js/csvParse.js           ← CSV 가져오기의 순수 함수 — 파싱, 결정적 문서 ID, 기존 내역과의 대조 (Node 테스트 대상)
js/backup.js             ← 전체 백업(JSON) 내려받기 — 읽기 전용
js/auth.js               ← Google sign-in; on success calls initApp()
js/theme.js              ← dark/light toggle (setupThemeToggle); see Design system section
js/app.js                ← initApp(), loadAllData(), renderAll(), renderRemoteChange(), month nav, view switch
js/sync.js               ← 실시간 동기화 — startSync()/stopSync(): 로그인 동안 Firestore 리스너로 state 갱신
js/motion.js             ← 모션 공통 (iOS·토스 참고) — 오버레이·시트 끌기, 화면 등장, 자리별 숫자 굴리기, 목록 자리 이동(FLIP),
                            상대 변경 반짝임, 테마 원형 전환, 드래그 정렬, 세그먼트 엄지, 반짝임, 눌림·진동
js/views/{calendar,list,stats,fixed,plan}.js     ← each exports render<Name>View() that fills its #view-<name> div
js/views/wedding.js      ← 결혼 탭 셸 (D-day 헤더 + 세그먼트 전환 + 예산 세그먼트)
js/views/wedding{Settle,Events,Checklist,Vendors,Files,Memo}.js  ← 세그먼트 렌더러 — render<Seg>Segment(container)
js/modals/{txModal,fixedModal,csvModal,budgetModal,weddingImportModal,weddingFileModal}.js  ← setup<Name>Modal(s)() wires DOM events; open<Name>Modal() opens it
js/modals/weddingModal.js  ← 결혼 입력 창의 입구 — 아래 파일들을 다시 내보내고 setupWeddingModals()로 한꺼번에 연결
js/modals/wedding{Settings,Item,Task,Vendor,Event}Modal.js  ← 창별 파일. weddingPayments.js = 항목 창의 결제 목록(각자 몫 포함), weddingModalShared.js = putOptional()·분류 선택지
manifest.webmanifest, icons/  ← 홈 화면에 추가했을 때의 이름·아이콘 (서비스 워커 없음)
```

Bootstrapping happens at the bottom of `js/app.js`, on module load: `setupAuth()`, `setupThemeToggle()`, the three motion setups (`setupSegmentThumbs()`, `setupSheetDrag()`, `setupTouchFeedback()`), the 내보내기 bindings (`#csvExportBtn` and the mobile drawer's `#sideExportBtn`), the add buttons (`#addTxBtn`, `#mobAddBtn` → `onAddClick`), the seven modal `setup*` calls (tx/fixed/csv/budget/wedding/wedding import/wedding file), `setupCategoryDetailModal()` (exported from `js/views/stats.js`, not a `js/modals/` file), `setupOverlayGuard()`, `setupBackup()`, `setupAmountHints()` and `linkFormLabels()`. The last line sets `window.__appBooted`; an inline script in `index.html` shows a "앱을 불러오지 못했어요" notice with a reload button if that flag is still missing after 12s or the module script fires `error` (offline, CDN blocked, mixed cached files right after a deploy). Before that, a failed load left the login button grey with no explanation. `auth.js` then calls `initApp()` once a permitted user signs in. The login screen ships as `.auth-pending` with the Google button `disabled` (shown as a skeleton) until the **first** `onAuthStateChanged` call, since that is when Firebase has finished restoring a saved session. The button used to be live during the restore, so a click opened the sign-in popup, and then the restored session brought up the app behind a popup nobody closed. Because `onAuthStateChanged` re-fires on every re-login, `initApp()` guards its one-time listener registration behind a `listenersBound` flag — new global listeners belong inside that guard (or must follow the rebind-per-render pattern), or they will fire once per past login on each click. The guard runs **before** the first data load. Registering after it used to leave month nav and view switching dead for the session whenever the first load failed (offline, missing index). Then `initApp()` shows the saved screen if there is one (see Offline and the saved screen) and calls `loadAllData()`, with the wedding events read alongside.

`loadAllData()` catches its own failures. It sets `loadError`, and while that is set `renderAll()` replaces month-scoped views with a "데이터를 불러오지 못했어요" card and a 다시 시도 button. The card shows a composite-index hint for `failed-precondition`. The summary bar is hidden then (`.load-failed`), so the previous month's numbers don't stay under the new month's label. Month navigation or the button retries, a connection that comes back retries by itself (`retryFailedLoad()`), and a successful load clears it. For the real current month the saved screen is shown instead of the card. `renderSummary()` also survives a failed accumulated-balance read by showing "—" in that card instead of rejecting.

### The render cycle

All views read from `state` and write to their fixed `#view-<name>` div. Any mutation (add/edit/delete transaction, change fixed item, switch month) follows the same pattern:

1. mutate Firestore through a `db.js` function
2. `await fetchTransactions()` (and/or `fetchFixedItems()`) to refresh `state`
3. call `renderAll()` from `js/app.js`

`renderAll()` rebuilds the summary bar plus the currently active view only. Views are not memoized — they `innerHTML =` their container each call and rebind listeners. The 예산안 and 결혼 views are month-independent (`MONTHLESS_VIEWS` in `app.js`). For them, `applyViewChrome()` adds `.monthless` to `.main-content`, which hides the summary bar, month navigator, and wedding banner via CSS and shows a header title (`#viewTitle`) instead. `renderSummary()` is skipped there and runs again when the user returns to a month view.

Race protection: rapid month-nav clicks used to let a stale fetch overwrite a newer one. Guards now exist in three places — `loadAllData()` and `renderSummary()` each carry a sequence counter and abort if a newer call started, and `fetchTransactions()` discards its result if the month changed mid-flight. Keep these intact when touching the load path.

Firestore writes in save/delete handlers go through `runWrite(button, writeFn, action)` in `utils.js`, and the modal closes **only after the write succeeds** (failure keeps the modal open with inputs preserved; `runWrite` logs and shows "<action>에 실패했습니다" itself). `runWrite` also disables the button for the duration of the write — that is the double-submit guard (a double tap used to create duplicate transactions/fixed items). The lock must be taken synchronously on click, so grab `e.currentTarget` and call `runWrite` before any `await` other than a `showConfirm()` (which covers the screen). Follow this pattern for any new write flow. The only exception is CSV import, which needs its own partial-failure message and locks its button manually. While the write runs, a text-only button reads "<action> 중…". If it takes over 7s, or the browser is offline, a toast says the save is still being tried and not to enter it again: a Firestore write does not resolve until the server confirms, and people used to re-enter what looked like a failed save and get two records. The failure toast depends on the error code (`not-found`: the partner already deleted it; `permission-denied`: sign in again; otherwise network). Validation failures go through `invalidField(input, msg)`, which focuses and marks the field as well as showing the toast.

**A handler that awaits before writing must pin its target at click time.** The tx modal's save counts same-name transactions and may show a confirm before it writes. It used to re-read `editingTxId` after those awaits, so when the count took time (no live copy yet: right after login, or the listener is down) and the user tapped another row in the history panel, the first entry's form values were written over that other entry; closing and pressing + added the entry a second time. The save and delete handlers now capture `id`, `orig` and `openSeq` (bumped by every `openAddModal`/`openEditModal`) on click and give up if `openSeq` changed or the modal closed. Do the same in any handler that awaits before its write.

Because re-rendering wipes all DOM state, transient UI state lives in **module-level variables** inside the owning view/modal module: `list.js` keeps its sort key/direction and filter values, `plan.js` keeps its sort state plus the edit-mode `draft` object, `txModal.js` keeps `editingTxId` plus `editingTx` (the original tx object — needed because a tx opened from 전체 기간 or the history panel isn't in `state.transactions`). New UI state that must survive a re-render follows this pattern (note it also survives view switches and logout/login, since modules are never reloaded — reset it explicitly if that's not wanted). The two users can share one browser, so **anything per-user belongs in `resetSessionUI()`** (`app.js`, called by `auth.js` on sign-out). It currently discards the plan edit draft (`resetPlanEdit()`) and closes open modals. A draft left behind used to show up in the partner's edit card and be saved to the partner's plan. `plan.js` also records `draftOwner` and drops a draft owned by a different user at render time.

A view that needs async data after its synchronous render (e.g. `stats.js` filling the monthly-compare card from `fetchMonthlySummary()`) renders a loading placeholder, then in the `.then()` re-checks that its target element still exists — the user may have switched views or months before the fetch resolved.

### Realtime sync (`js/sync.js`)

`initApp()` calls `startSync()` before the first load, and `auth.js` calls `stopSync()` on sign-out. The sync module subscribes to the whole `transactions` collection (via `watchTransactions()` in `db.js`), plus `fixed_items`, `settings/budget`, `budget_plans`, `settings/wedding`, and the four `wedding_*` collections. Each snapshot is written into `state` through the same `apply*` helpers the `fetch*` functions use, such as `applyFixedItemDocs` or `applyWeddingItemDocs`, so sorting and shaping stay identical. The listeners use `includeMetadataChanges`, because without it a copy that turns out to match the server is never announced as confirmed. **A first snapshot with `metadata.fromCache` is ignored**: without a connection it is empty, and with one it may hold only the documents another query already fetched. Snapshots whose content did not change (a write being confirmed) are skipped too. Two more kinds do not trigger a render: the first server snapshot, which repeats data just fetched, and any with `metadata.hasPendingWrites`, which is the local echo of my own write. My own save flows already refetch and render. Everything else is a partner change and calls `renderRemoteChange()` after a 120ms debounce.

`renderRemoteChange()` re-renders the active view unless `hasUnsavedInput(view)` is true. That check looks for a focused form control, or an `input`/`textarea`/`select` whose value differs from its rendered `defaultValue`/`defaultChecked`/`defaultSelected`, such as a typed but unapplied list filter, plan edit inputs, or the wedding memo. In that case only the summary and banner refresh, and the view catches up on the next render. When it does re-render, the partner's added or modified rows get a short highlight (see Motion). If `loadError` is set, it retries `loadAllData()` instead. A partner's fixed-item change also runs `applyFixedItemsToMonth()` for the viewed month. A listener error (e.g. rules missing for `budget_plans`) only stops realtime for that data; the fetch paths keep working.

**Live transaction copy.** `db.js` keeps `liveTx`, every transaction doc including skip markers, filled by the listener. While it exists, three reads come from it with no network: `fetchTransactions()` derives the month (`deriveMonth()`, same date-desc/ID-desc order as the query), `fetchAllTransactions()`, and `fetchMonthlySummary()`. The first snapshot replaces the full-collection read the summary bar used to do on every login, and `fetchAllTransactions()` waits up to 4s for it before falling back to a direct read. If the listener fails, `liveTx` is `null` and everything uses the original queries.

### Offline and the saved screen (`js/reads.js`, `js/snapshot.js`)

**Without a connection Firestore's `getDocs` does not fail.** It returns whatever is in memory, usually nothing, with `metadata.fromCache: true`. The app used to take that as "there is no data": it showed an empty ledger, wrote an empty backup file, and let CSV import and the checklist template conclude that nothing existed yet and queue writes over existing documents. So:

- **Read through `readDocs()` / `readDoc()`, not `getDocs`.** They throw `unavailable` for a result the server did not confirm. `getDoc` is fine for display; use `readDoc()` when the answer decides a write.
- `readDocs(q, "<collection>")` accepts the local copy while that collection's realtime listener has already received the server version. Pass the name only for reads that are just displayed.
- "Could not read" is shown as that, never as "none": `state.budgetPlansReady` hides the 예산안 만들기 button (saving a new plan would overwrite the existing one), and the wedding header does the same for the date.

**The saved screen.** After the real current month is fully loaded, `renderSummary()` calls `saveSnapshot()`, which stores what that month's screens need in `localStorage` (transactions, fixed items, budget, that month's wedding events, the accumulated balance). The next login shows it at once and replaces it when the server data arrives; if both are the same (`contentKey()`) the view is not redrawn. While `state.saved` is set:

- `state.transactionsYM` is `null`, so `applyFixedItemsToMonth()` never writes on the strength of saved data. The live copy and the caches are not filled from it either.
- The edit modals (tx edit, fixed, budget) don't open: `blockedWhileSaved()` shows a toast. **A new way to edit month data must call it first**, or an old value can overwrite the partner's change. Adding a transaction is allowed.
- A line under the header (`#savedNote`) says when the data is from, at once if the load failed and after 3s if it is slow.

It is removed on sign-out and ignored for another account, another month or an older format. Wedding budget, memo and files are never stored. Firestore's own persistent cache was considered and rejected: it would keep opened contract files on the device, answer the re-checks before a write from an old copy, and replay writes made offline days earlier. There is no service worker either, so opening the app still needs a connection or the browser's own cache.

### Aggregation caches

`db.js` keeps three module-level caches — `balanceCache` (for `calcAccumulatedBalance()`), `monthlySummaryCache` (for `fetchMonthlySummary()`, stats view), and `allTxCache` (for `fetchAllTransactions()`, used by the list view's 전체 기간 mode, CSV export, **and** `calcAccumulatedBalance()`, which sums from it instead of running its own full scan). All are cleared only through `invalidateBalanceCache()`, which the live-transactions listener also calls on every snapshot. `allTxCache` is then rebuilt from `liveTx` without a network read. **Any code that writes to the `transactions` collection must call `invalidateBalanceCache()` afterwards** — the `db.js` mutation helpers already do, but code writing directly to Firestore (e.g. `csvModal.js`) must call it explicitly, or the summary bar / stats will show stale numbers until reload.

### Transaction names and category propagation

The tx modal has no separate name input: a transaction's `name` is the trimmed memo field — labelled **내용** in the UI (placeholder "예: 스타벅스 (비우면 카테고리 이름)"), since it is what lists and the calendar show — falling back to the category label (`txModal.js` save handler). `name` drives the tx modal's recent-history suggestions (`fetchRecentTransactionsByName()`) and category propagation: when an edit changes a transaction's category and other transactions share its `name`+`type`, the save handler first counts them (`countCategoryTargets()`, from the live copy) and asks: change all N, only this one, or cancel. Only "all" calls `updateCategoryByName()`, which batch-applies the category across all months. It used to propagate silently with a 3-second toast, so reclassifying one day's entry rewrote every past entry of that name, the partner's included, with no way back. In add mode the modal suggests recent names as chips (`renderNameSuggest()`); picking one fills the name and its category, which also keeps names consistent for this grouping.

### Firestore document shapes

The field-by-field schemas for `transactions` and `fixed_items` docs are documented in `README.md` (§ Firestore 데이터 구조), including `owner`, `day`, the skip-marker shape, `settings`, and `budget_plans`. README is user-facing, so this file stays the authority on invariants and the reasons behind them; update both when a schema changes. `day` is the day-of-month a fixed item materializes on, defaulting to 1 and clamped to 1–31 on save (`fixedModal.js`).

Transactions additionally carry an optional `owner` (email of who entered it), written on manual add (`txModal.js`) and CSV import, but **not** on fixed-item materialization and never overwritten on edit. Legacy docs lack it — always treat missing `owner` as "함께/미지정" (the list view's 작성자 tag and the stats 사람별 지출 card both do). Display names resolve through `ownerName()` in `utils.js` (예산안 표시 이름 → email prefix fallback).

### Month scoping

`state.currentYear` / `state.currentMonth` define the active month. `fetchTransactions()` derives the month from the live copy when it exists (see Realtime sync); otherwise it queries Firestore filtered by `year` and `month` fields (equality + `orderBy date desc` — requires the composite index documented in README § 복합 인덱스; a fresh Firebase project fails with `failed-precondition` until it exists), so transactions written elsewhere **must** include both fields or they will be invisible to the month view. These `db.js` functions look beyond the current month: `calcAccumulatedBalance()` and `fetchAllTransactions()` (everything; the latter feeds 전체 기간, CSV export, CSV import's existing-row check, name suggestions and `countCategoryTargets()`), `fetchMonthlySummary()` and `fetchRecentTransactionsByName()` (last N months, both from the live copy when it exists), and the writers `updateCategoryByName()`, `syncFixedItemTransactions()` and `deleteFixedItem()`. `calcAccumulatedBalance()` fixes its month when it starts: it used to build the cache key before the `await` and sum against `state.currentMonth` after it, so paging months during the load cached another month's total under the first month's key.

The list view has a scope toggle (이번 달/전체 기간). In 전체 기간 mode rows may reference transactions outside `state.transactions`, so `openEditModal(id, tx)` accepts the tx object directly, and `deleteTransaction()` falls back to a `getDoc` read when the id isn't in current-month state (needed to detect materialized fixed transactions and write the skip marker instead of a plain delete).

### Fixed items → transactions materialization

`fixed_items` are templates; they are materialized into the `transactions` collection on demand by `applyFixedItemsToMonth(year, month)` (called from `loadAllData()` every time the month changes, and from `fixedModal.js` right after saving so a new/edited fixed item shows up in the viewed month immediately). Each generated transaction uses the deterministic doc ID `fixed_<fixedId>_<YYYY-MM>`, so concurrent sessions write the same doc instead of duplicating it, and is tagged `fromFixed: true` / `fixedId` so it is skipped on re-apply. Important consequences:

- **The target month is an explicit argument — never read `state.currentYear/Month` inside these functions.** The user can change month while writes are in flight; reading the global mid-loop used to write the remaining items into the wrong month. `applyFixedItemsToMonth` also trusts `state.transactions` only when `state.transactionsYM` (set by `fetchTransactions()`) equals the target month, and snapshots the applied/skipped sets up front. It counts an item as applied only when a doc with *this month's* deterministic ID is present, and it `getDoc`s each pending ID first and never overwrites an existing doc (create-if-absent).
- Editing a fixed item must call `syncFixedItemTransactions()` to propagate changes to already-materialized transactions — but it deliberately only touches the **real** current month (today's date, not the viewed month) and later; past months are preserved as historical record. It takes the item as it was before the edit (`prev`, passed by `fixedModal.js`) and writes **only the fields that changed**. The modal saves an edit through `updateFixedItem()`, which syncs the records first and saves the template second. In the other order, a sync that failed after the template was saved could not be retried: `prev` is read from `state.fixedItems`, which already held the new values, so the retry found nothing changed and left the records on the old amount. It used to rewrite name, amount, type, category and date every time, so changing just the day reverted this month's record after someone had corrected it to the actually billed amount.
- Deleting a fixed item (`deleteFixedItem()`) keeps materialized copies up to the real current month and deletes those in later months, along with their skip markers. Visiting a future month materializes it early, so deleting only the template used to leave a cancelled charge in every future month already visited. The fixed modal refetches transactions after deleting, because the viewed month may be one of those.
- Moving a materialized fixed transaction to a different month in the tx modal goes through `moveFixedTransaction()`: one batch writes a skip marker at the original deterministic ID and a new auto-ID doc *without* `fromFixed`/`fixedId` in the target month. Updating the date in place would leave the doc at the old month's ID, so revisiting the old month re-materialized it and overwrote the moved record. The moved copy is a plain transaction: the target month still gets its own materialized copy (both are real cash flow), and later fixed-item edits don't touch it. Same-month date changes are a normal `updateTransaction()`.
- The day-of-month is clamped against the target month's last day (e.g. day 31 in February becomes 28/29).
- A fixed item's `startYear`/`startMonth` gates application; earlier months are skipped.
- Deleting a materialized fixed transaction does **not** delete the doc — `deleteTransaction()` overwrites it with a skip marker (`{skipped: true, fixedId, year, month, date, fromFixed: true}`, no amount/name) so the deterministic ID can't resurrect it. ⚠ **The marker must carry `date`.** Firestore's `orderBy("date")` silently drops documents that lack the ordered field, so older date-less markers never came back from the month query. `skippedFixedIds` stayed empty, and before create-if-absent materialization a deleted fixed transaction was re-created on the next visit. Date-less legacy markers still exist; create-if-absent keeps them from being overwritten, and the live copy (which has no `orderBy`) sees them. `fetchTransactions()` filters skip markers out of `state.transactions` and collects them into `state.skippedFixedIds`; all-collection scans (`calcAccumulatedBalance`, `fetchRecentTransactionsByName`, `syncFixedItemTransactions`) must guard against `t.skipped` docs, which lack `amount`/`name`.

### Monthly budget

The `settings/budget` Firestore doc holds `{amount, months}`: `amount` is the default expense budget applied to every month, `months` is an optional `{"YYYY-MM": amount}` map of per-month overrides (set via the 이번 달에만 적용 checkbox in `budgetModal.js`). `fetchBudget()` loads both into `state.budgetDefault` / `state.budgetMonths` and resolves `state.budget` for the current month (override wins). The summary bar is a 4-card hierarchy (`renderSummary()` in `js/app.js`), in this DOM order: the month's balance hero card (`.sum-card.hero`, enlarged value, labelled `N월 잔액` so it is also right when another month is shown), the budget card (`renderBudgetCard()`) with a progress bar (blue → orange at ≥80% → red over budget), a combined 수입/지출 card (`.sum-card.duo`, two rows), and 누적 잔액. The desktop columns are `1.25fr 1.25fr 1fr 1fr`. On phones the bar is a horizontal scroller with `scroll-snap`: the balance (54%) and the budget (46%) fill the first screen, the other two the second, with 12px peeking in. Amounts shrink to the card through a container query and `--len`, the character count set by `lenStyle()` in `app.js`, so eight-digit amounts neither wrap nor clip. Clicking the budget card opens `js/modals/budgetModal.js`. All summary amounts carry the `원` suffix. The 설정 해제 button removes only the current month's override when one exists, otherwise removes just the default `amount` — `deleteBudget()` deletes the whole doc only when no per-month overrides remain, so other months' overrides survive. Saving with the checkbox **unchecked** while the current month has an override also clears that override (otherwise the override would keep winning and the save would look ignored). The `settings` collection must be allowed in `firestore.rules` (already included — re-paste rules into the console when deploying).

### Personal budget plans (예산안)

The `plan` view is a per-person salary allocation planner, independent of actual transactions and month navigation. Each of the two users has at most one plan in the `budget_plans` collection (doc ID = their email): `{owner, name(표시 이름, optional), income, items: [{name, amount}]}`. Card titles show `<name>의 예산안` when `name` is set, falling back to 내/상대 예산안; the owner's card is marked with a "나" tag. Both users can see both plans; the client only allows editing your own (Firestore rules allow either — enforcement is UI-level only). Item colors are auto-assigned by cycling `CATEGORIES.expense` colors in **saved order** (the view's sort bar reorders rows without reshuffling colors); the donut chart shows allocations plus remaining (or over-allocation in red). Edit-mode rows can be drag-reordered via pointer events — the handlers live on `document`, not `setPointerCapture`, because re-inserting the row mid-drag would release the capture — and the final DOM order is harvested by `syncDraft()`. The partner's card is found by taking the other entry in `ALLOWED_EMAILS`, so the view assumes exactly two allowlisted accounts. Edit mode re-renders the whole view on every row add/remove, so it first calls `syncDraft()` to harvest the live inputs back into `draft` — any new field added to the edit card must also be read there or it is lost on the next re-render. The edit card also calls `syncDraft()` on every `input` event, so switching tabs mid-edit keeps what was typed. `fetchBudgetPlans()` swallows errors so the app still works if `budget_plans` is missing from the deployed rules or there is no connection. The cards then say 예산안을 불러오지 못했어요 (`state.budgetPlansReady`), not that there is no plan; re-paste `firestore.rules` into the console when deploying this feature.

### 결혼 준비 탭 (wedding)

A fully **separate ledger** from the daily budget: `wedding_items/tasks/vendors/events`, `settings/wedding`, and files. It never touches `transactions`, the aggregation caches or `loadAllData()`. **Read [docs/guide/wedding.md](docs/guide/wedding.md) before changing any `wedding*` file.** The rules that protect the data:

- An item's spend is derived from `payments` (`itemSpent()`); never store a total, and never store the derived progress state. Read settlement through `paymentSettled()` / `paymentSplit()`, never `p.settled` or `p.split` directly.
- A payment the user did not touch is saved exactly as it was (`t29-split` checks it). Optional fields are written only through `putOptional()`.
- Anything saved as a whole object (item, memo) first re-reads the server copy and asks when the partner changed it.
- **Never read the `settings` collection as a whole**: contract file contents live there as `wfile_*` chunks. File metadata lives in `wedding_guests`; documents there without `kind` are legacy guests and are never written.
- Only the types in `safeMime()` are opened in the page.
- 자료 가져오기 is create-only with deterministic `art_` IDs, previews first, and re-checks right before writing.
- `wedding_events` is the one part loaded at login, for the banner and the calendar marks.

### CSV import and export

Details, accepted formats and the `.xls` converter: [docs/guide/csv.md](docs/guide/csv.md). The rules:

- The document ID is `csv_<date>_<amount>_<nameHash>_<occ>`. **Never change the scheme, and never let a newly readable row shift the `occ` of rows that were already importable**: re-importing an old file would duplicate them.
- Rows that already exist are skipped unless the user ticks overwrite. If the existing data can't be read, nothing is imported.
- Import reads **EUC-KR**; export writes UTF-8 with BOM.
- `csvModal.js` writes to `transactions` directly, so it calls `invalidateBalanceCache()` itself.

## Design system (토스 스타일)

The palette, type ladder, layout and the reasons are in [docs/guide/design.md](docs/guide/design.md); **read it before changing `style.css` or any markup**. The rules:

- Colors only through the CSS tokens. The dark tokens exist as **two identical copies** in `style.css`; change both.
- Every text color reaches 4.5:1 on its real background in both themes. White text goes on `--accent-fill`, warning text uses `--warn-text`.
- Font sizes come from the ladder `0.75 / 0.8 / 0.85 / 0.9 / 0.95 / 1.05 / 1.1 / 1.3 / 1.5 / 1.7rem`.
- Icons are `icon(name, size)` line icons. No emoji in the interface.
- New small controls go into the `@media (pointer: coarse)` 44px block.
- **What scrolls differs by width**: `.view-container` on desktop, `.main-content` at ≤768px. Use `scrollToTop()` in `app.js`; don't assume one of them.

## Motion (`js/motion.js`)

Follows iOS and Toss. Timing table, per-feature behaviour and the reasons: [docs/guide/motion.md](docs/guide/motion.md); **read it before touching an animation, a modal or a drag**. The rules:

- Every CSS duration is `calc(<time> * var(--motion-scale))`, and every JS one goes through `ms()`. The overall speed is that one variable (2.5, the owner's choice).
- Show and hide a `.modal-overlay` only with `openOverlay()` / `closeOverlay()`. Code looking for "the open modal" must exclude `.is-closing`.
- Animate only `transform`, `opacity` and `clip-path`. The `prefers-reduced-motion` block stays the **last rule in `style.css`**, and a new moving keyframe needs its fade twin there.
- Never depend on `requestAnimationFrame` for something that must happen; hidden tabs pause it.
- Call `animateNextRender()` immediately before the render, after every `await`, and never for realtime renders.
- The `STAGGER` list in `motion.js` matches both `:is(...)` lists in `style.css`.

## Conventions

- Comments and UI strings are Korean. New code should match.
- Clickable non-`<button>` elements (transaction rows, calendar cells, stat bars, …) carry `role="button" tabindex="0"`; a global keydown handler in `js/app.js` (`setupGlobalKeys`) translates Enter/Space on `[role="button"]` into a click, and Escape closes the topmost open modal by clicking its `.modal-close`. New clickable divs must follow this pattern or they are keyboard-inaccessible.
- The calendar (`.cal-head` and `.cal-grid`) uses `repeat(7, minmax(0, 1fr))`. Plain `1fr` let a non-wrapping wedding-event label widen the weekend columns to 71px, squeezing weekdays to 40px and wrapping their amounts. At ≤480px the amounts are `nowrap`. Income keeps its "+"; only the expense sign (`.cal-exp .cal-sign`) is visually hidden, and still read by screen readers. Days with a wedding event carry a `heart` icon beside the number. From 1200px the day panel sits to the right of the calendar instead of below it.
- **Calendar day panel.** Tapping a day selects it and shows that day's transactions under the calendar (beside it on wide screens) (`.cal-day-panel`, rows from `renderTxRow()` in `list.js`); on the current month today is selected at first. It used to open the add modal, with the day's entries below the fold of that sheet, while half the phone screen under the calendar stayed empty. The selection lives in `calendar.js` (`selected`, keyed by month). The + button opens the add modal on the selected day (`calendarSelectedDate()`), and saving from the calendar selects the saved date. Outside the calendar the add modal defaults to today, or to the viewed month when that is not the current one (`defaultAddDate()`); before that an entry added while looking at last month went to today and seemed to vanish.
- **List search.** The filter applies on Enter as well as the 적용 button, several words must all match, and a result line (`.list-result`) shows the count and totals when a filter is on or the scope is 전체 기간. Rows carry a 고정 tag only; the 변동 tag on every other row was dropped.
- **Amounts.** Money inputs carry `data-money`, and `setupAmountHints()` shows a reading under them (3,500만원) because number inputs show no separators. Every number input has `inputmode="numeric"`. The tx modal's presets depend on the type (`PRESETS` in `txModal.js`), and `setupAmountPresets()` is delegated on the container so the buttons can be re-rendered.
- **Touch targets are 44px on touch devices.** The `@media (pointer: coarse)` block at the end of `style.css` raises inputs, main buttons, rows, and header icon buttons to 44px. Tightly packed chips and segment buttons (`.scope-btn`, `.sort-key-btn`, `.cat-chip`, `.preset-btn`, …) stay 36px visually and get an invisible `::after { inset: -4px 0 }` hit area instead. The checklist checkbox is wrapped in a 44px `label.wd-task-chk-hit`, which stops propagation so it doesn't open the row's edit modal. Mouse layouts keep the compact sizes. A new small control must be added to that block. The 7-column calendar cells are the one exception, since their width is set by the screen.
- The list view's 전체 기간 mode renders at most 300 rows at a time (`LIST_CHUNK` + 더 보기 button in `list.js`) — don't regress it to a full render.
- `.kind-btn` is used by both the tx modal (변동/고정) and the fixed modal (지출/수입) — selectors touching it must stay scoped (`#txModal .kind-btn` / `#fixedTypeToggle .kind-btn`), never document-wide.
- All rendering is via `innerHTML` template strings, so **every value that comes from Firestore must be wrapped in `escapeHtml()`** from `js/utils.js` before interpolation, not only free text like names, memos, and CSV merchants. That includes document IDs in `data-*` attributes (IDs may contain `"`/`<`), dates and times, category IDs, and any "numeric" field placed in a `value="…"` attribute. Firestore rules don't validate field types or IDs, so any allowed account (or a stolen token) could store markup there. `getCategoryInfo()` / `getWeddingCategory()` fall back to the raw ID as the display name for unknown categories, so escape `cat.name` too. Values the code computed itself (numbers from arithmetic, `fmtMoney` output, constants) are safe. `dataset.*` reads return the unescaped original, so ID lookups keep working.
- Currency formatting goes through `fmtMoney()` (uses `toLocaleString("ko-KR")` on the absolute value) — sign is added by the caller. Compact amounts (calendar cells, chart labels, summaries) use `fmtMoneyShort()`, which abbreviates in Korean units (`1.5만`, `125만`, `1.2억`) — never reintroduce K/M notation.
- Categories live in `js/constants.js`. Always resolve via `getCategoryInfo(id, type)` so `type` (`"income"` vs `"expense"`) is honored — IDs are not unique across types (e.g. both lists could collide).
- Category colors are data colors stacked next to each other in the stats chart, and neighbouring categories (in definition order) must stay distinguishable. None may be red, which means expense. Stack segments get a 1px surface-colored separator.
  - The palette is the owner's pick (2026-09): pastels taken from a Pantone pastel two-tone chart (Double Cream, Meadow Mist, Ballad Blue, Ballerina, Soft Pink, Buttercream, Silver Birch).
  - The originals are only 1.1–1.6:1 against a white card, so the palette is one step deeper (computed in OKLCH).
  - Low-chroma pastels barely separate by hue, so `CATEGORIES.expense` **alternates light and deep tones in definition order**. That keeps adjacent stack segments at least ΔE(OKLab) ~9 apart. Reordering or adding a category breaks the alternation; recheck neighbour contrast when you do.
  - The lightest dots (cream yellow, sky) blur on white, so category and person dots get a faint `--dot-ring` inset outline in the light theme (transparent in dark).
- Per-person colors in stats are fixed per person (`ownerColor()` in `stats.js`): `ALLOWED_EMAILS[0]` → `OWNER_COLORS[0]`, `[1]` → `[1]`, and no owner (함께) → gray. They used to follow spending rank and swapped between months.
- Never use native `confirm()`/`alert()` — use `showConfirm()` from `js/utils.js` (returns a Promise<boolean>) and `showToast()`.
- **Transaction modal order**: 지출/수입 → 금액 → 내용 (with the recent-name chips) → 카테고리 → 날짜 → 구분. 내용 comes right after the amount because picking a recent name fills the category too.
- **Home-screen app.** `manifest.webmanifest` and `icons/` give the installed app its name and icon. The page uses `viewport-fit=cover`, so anything fixed to a screen edge must add the `--safe-t/b/l/r` insets defined on `.app`.
- **The Firebase SDK version** appears in every import of `https://www.gstatic.com/firebasejs/…` and in `SDK` in `tools/mock/index.html`. Change them all together.
- Commit messages are Korean, `<type>: <summary>` with the types already in history (`feat`, `fix`, `docs`, `chore`, `refactor`, `perf`, `a11y`, `style`), one logical change per commit, and the body explains the *why* and the bug it replaces when there is one. Finished, verified work is committed and pushed on `main` directly (see Deployment).
