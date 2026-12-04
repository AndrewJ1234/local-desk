# Step 5, part 1 — Spending: Say It, See It

**Date:** 2026-11-08
**Conforms to:** `2026-11-05-vision-design.md` (§6 privacy, §8.5 budget). Builds on step 1 (shell, Finance workspace slot ⌘5), step 3 (dictation into any focused text field), step 4 (calm view styles).

**Place in the build order:** step 5 is "Budget + investing" (owner decision 2026-11-08). This spec is **part 1: spending**. **Part 2: investing** (holdings, prices over the network with public tickers only) gets its own short design talk, because it adds the app's second network source.

## 1. Intent

Owner's words (2026-11-08): logging money is hard; they do not want to link the app to bank accounts with an API; they do not check balances, only the purchase notification emails; and with several bank accounts and credit cards it is hard to log and to check.

The owner's chosen way: **say the purchases by voice**, often while going through the month's notifications, and the app logs each one as **date, timestamp, product, price** (owner's words). Accounts and cards matter because the money is spread across many of them.

Done when the owner can open Finance, press ⌥Space, say "Target $23.40 on Chase November 3rd, Uber $18 on Amex yesterday", see two rows appear correctly, press Return, and see the month's total and the total per card.

## 2. Goals, non-goals, anti-goals

**Goals**
1. One field that takes a sentence, typed or dictated (step 3 dictation already writes into any focused field). It can hold several purchases at once.
2. A local parser turns the sentence into rows: **day, product, price, account**. The owner sees the rows **before** they are saved and can correct the text.
3. The month's list, newest first, grouped by day. Each row: time logged, product, account, price. Delete a row.
4. The month total; a total per account; an optional **one** monthly budget with "spent of budget".
5. The owner's accounts and cards: a short list of names the parser recognises.

**Non-goals (later)**
- Bank links, email reading, statement import (owner: no API, no downloads).
- Categories and per-category budgets (vision §8.5). *(Assistant's call: the owner did not ask for them, and saying a category for each purchase adds work. Add when the owner wants to see where money goes by kind.)*
- Income, refunds, transfers, balances. *(Assistant's call.)*
- Editing a row in place: delete it and say it again. *(Assistant's call.)*
- AI parsing. The parser is plain rules on the Mac; an on-device model can come later (vision §8.9).
- Investing: part 2.

**Anti-goals**
- Any amount, product, or account name leaving the Mac, or appearing in the activity log (CLAUDE.md invariant 6). The screen-time recorder sees only the workspace name "big-app · Finance".
- Saving a row the owner has not seen. Nothing is saved until Return.
- A busy screen. Same calm style as Habits: one accent colour, red only when over budget, no charts in part 1.

## 3. How it works

**Storage.** `money.sqlite` in the data folder, opened only by `src-tauri/src/money/db.rs` (privacy-critical, like `habits/db.rs`). Tables: `entries(id, day, time, item, cents, account)`, `accounts(name)`, `meta(key, value)` for the budget. Prices are whole cents (integers), never floats.

**Commands (main window only):** `money_data(from, to)`, `money_add(entries)`, `money_delete(id)`, `money_accounts_set(names)`, `money_budget_set(cents | null)`. Rust checks every row: day is `YYYY-MM-DD` and not in the future; 0 < cents ≤ $1,000,000; product 1–200 characters.

**Parser** (`src/money/parse.ts`, pure, tested). *(Assistant's call on all rules.)*
- Split the text into purchases at `.` `;` `,` new lines and " and "; a piece with no price joins the next piece (or the last one, at the end). So "Coffee, $4.50, Amex" is one purchase.
- Price: `$12`, `$4.50`, `12 dollars`, `4 dollars and 50 cents`, `4.50`; a bare whole number only when nothing else matches.
- Day: today unless the piece says `today`, `yesterday`, a weekday (the most recent one, today included), or a month and day (`November 3rd`, `Nov 3`, `11/3`). A date later than today means last year.
- Account: the longest account name in the piece, or its first word (3+ letters); "on/with/from … card/account" words go with it.
- Product: what is left, without filler words (`I`, `spent`, `paid`, `bought`, `for`, `on`, `at`), first letter upper-case. Empty means "needs a product" and blocks saving.

**View** (Finance workspace, ⌘5): month switcher; big total with "of $budget" and a thin bar; the field with the preview rows under it; "By account" card; the day-grouped list. An "Accounts and budget" sheet edits the account names (one per line) and the budget. Palette command "Log a purchase" opens Finance with the field focused.

Today's "Coming later" list shows **Investing · Step 5, part 2**.
