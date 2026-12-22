# CSV import and export, card statements

Part of the project guide. [CLAUDE.md](../../CLAUDE.md) keeps the rules that always apply; this file holds the detail and the reasons.

## CSV import

`js/modals/csvModal.js` auto-detects Shinhan Card column headers using regex (`날짜|일자|거래일`, `금액|이용금액`, etc.) and writes directly to the `transactions` collection via `writeBatch` in chunks of 450 (bypassing the `db.js` mutation helpers, so it calls `invalidateBalanceCache()` itself). Each row gets a deterministic doc ID `csv_<date>_<amount>_<nameHash>_<occ>` (`occ` disambiguates genuinely identical rows within one file). Parsing, IDs and the comparison with existing data are pure functions in `js/csvParse.js`. After import, the caller must `fetchTransactions()` + `renderAll()` to refresh.

**Rows that already exist are skipped.** When a file is chosen, `planImport()` compares its IDs with `fetchAllTransactions()`. The preview shows 새 내역 N건 · 이미 있음 M건, and only new rows are written unless the user ticks the overwrite box. Importing used to `set` every row, so re-importing a month reverted any category or name fixed since the first import. If the existing data can't be read, nothing is imported. A new row whose date, amount and direction match a hand-entered transaction is marked 중복 의심. The ID scheme is deliberately unchanged and has no per-person part: if it had one, the partner re-importing the same statement would duplicate every row. A deleted imported row still comes back on re-import, because there are no tombstones.

The importer reads the uploaded file as **EUC-KR**, not UTF-8 (`reader.readAsText(file, "euc-kr")`) — a UTF-8 CSV with Korean headers/values will mojibake and fail header detection.

Amounts and dates go through `parseAmount()` / `parseDate()`; `parseCSV()` returns `{rows, badDates, badAmounts, reversed}` and the preview shows the counts (`.csv-warn`), so nothing is changed or dropped silently (rows whose amount cell is empty or 0, such as subtotals, are the one silent skip):
- **Sign is preserved.** `-15,000`, `−15,000`, `(15,000)` and `15,000-` are negative, and decimals are rounded, not concatenated. `-(15,000)` is deliberately left unreadable (counted in `badAmounts`): the parser before 2026-11 skipped it, and a row that starts being read takes an `occ` slot, which shifts the ID of a later identical row and duplicates it on re-import. The same goes for any notation added later: a newly readable row must not change the IDs of rows that were already importable. Junk characters such as 원, ₩, or broken symbols are stripped. A negative row flips direction: a card expense becomes an income row named `<가맹점> 환불`, and a negative 입금 becomes an expense named `<가맹점> 취소`. The old digits-only parser turned refunds into expenses and `12000.00` into 1,200,000.
- **Unreadable dates are skipped and counted.** Accepted forms are `YYYY-MM-DD`, `.`/`/` separators, `2026. 9. 1`, `2026년 9월 1일`, and `YYYYMMDD`, with an optional trailing time. Impossible dates are rejected. The old fallback to today's date piled rows into the current month and duplicated them on re-import, because the date is part of the doc ID.
- The doc ID still hashes the **original merchant name** (`idName`, stripped before saving), not the 환불/취소 label. The ID scheme is therefore unchanged, and re-importing an old file with the overwrite box ticked corrects refunds that were previously mis-imported as expenses.

## Shinhan `.xls` → CSV preprocessing

Raw Shinhan Card statements come as `.xls`, which `csvModal.js` cannot read. `tools/convert-shinhan-xls.ps1` converts them: it opens every `excel/*.xls` via the Excel COM object (so it requires Excel installed on Windows), drops cancelled rows, auto-categorizes each row with an industry+merchant keyword heuristic (`Get-Cat`, unmatched → `기타`), groups by `YYYY-MM`, and writes EUC-KR CSVs to `excel/converted/<YYYY-MM>.csv` with headers `날짜,가맹점,금액,구분,카테고리` — exactly what the importer's regex expects. To improve categorization, extend the keyword lists in `Get-Cat`. The `excel/` directory is gitignored (it holds personal statements).

## CSV export

The header 내보내기 button (`exportAllCsv()` in `js/app.js`) downloads **all** transactions via `fetchAllTransactions()` as a UTF-8 CSV with a BOM (`downloadCSV()` in `utils.js`) so Excel renders Korean correctly. Note the asymmetry: export is UTF-8+BOM, import expects EUC-KR.
