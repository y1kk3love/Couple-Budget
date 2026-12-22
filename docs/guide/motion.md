# Motion (`js/motion.js`, 모션 section at the end of `style.css`)

Part of the project guide. [CLAUDE.md](../../CLAUDE.md) keeps the rules that always apply; this file holds the detail and the reasons.

The motion follows iOS and Toss. It was reviewed against web references in 2026-09 (design: `docs/superpowers/specs/2026-09-30-motion-polish-design.md`, which records the sources and the timing table). Timing comes from tokens in a separate `:root` block after the color tokens:
- Durations: `--dur-press` 90, `--dur-fast` 150, `--dur-base` 250, `--dur-nav` 260, `--dur-slow` 400, `--dur-sheet` 480ms.
- Easings: `--ease-out/in/sheet/spring/bounce`. `--ease-spring` and `--ease-bounce` are sampled damped springs written as CSS `linear()`, with `cubic-bezier` fallbacks under `@supports`. JS keeps the `--ease-out` curve as `EASE_OUT`, because WAAPI easings can't read CSS variables.

**Speed multiplier: `--motion-scale` (currently 2.5).** One value in the motion `:root` block stretches every transition and animation. The owner chose 2.5 on 2026-11-11 by trying speeds on the mock's tuner (below): the original timings felt too fast. Every duration quoted in this section, the `--dur-*` tokens and the `*_MS` constants in `motion.js` are **base values**; what runs is base × scale (sheet open 480 → 1200ms, tab switch 200 → 500ms, close 240 → 600ms). To change the overall speed, change only `--motion-scale`.
- CSS: every use site is `calc(<time> * var(--motion-scale))`, both `var(--dur-x)` and literals. A new transition or animation must be written the same way, or it runs 2.5× faster than everything around it. The `prefers-reduced-motion` block is deliberately not scaled.
- JS: `motionScale()` in `motion.js` reads the CSS value on each call, and the local `ms(base)` helper applies it. Anything timed against an animation goes through it: timers, `Element.animate` durations, inline `transition` strings. `utils.js` has its own `motionMs()` because Node tests import that file.
- Checks run at scale 1: `__check` sets `--motion-scale: 1` inline on `<html>`, since their waits and timing assertions are written in base values. `t27-speed` is the one check that looks at the real value. A page that has run a check stays at scale 1 until reloaded.
- Tuner: `tools/mock/index.html?tune=1` shows a slider that multiplies the speed of everything on top of the current scale, without touching app code (it sets `playbackRate` on every animation and stretches timers of 100–1500ms). Multiply the chosen value into `--motion-scale`.
- A covered or background window draws only a few frames per second while `document.hidden` stays false, so animations finish late and wall-clock assertions fail for no code reason. `__throttled()` detects this; `t05-entrance` skips its two "finished by now" assertions and says so in its result.

`motion.js` imports no app modules, so any module can use it. Motion code wraps its own work in try/catch and falls back to the end state, so an animation bug never blocks a save or a render.

**Rules**
- **Frequent actions get short motion.** Tab switch and month paging happen tens of times a day, so in base values they finish within about 0.3s. Rare moments (first login, checking off a task) may take longer. The multiplier keeps these ratios; the absolute lengths are the owner's choice.
- **Exits are shorter than entries and ease out.** A curve that starts slowly makes a press look unanswered.
- **Gestures carry the finger's velocity.**
- **Motion is interruptible.** Rapid repeats never restart from zero.
- **Only compositor properties animate continuously.** That means `transform`, `opacity` and `clip-path`; one-off color highlights are the exception. `transition: all` and `background-position` animations are banned. The shimmer used to repaint every frame.

**Reduced motion.**
- The `prefers-reduced-motion` block is the **last rule in `style.css`**, because a same-name `@keyframes` defined later wins. Inside it, every moving keyframe is redefined as an opacity-only fade, and all animations run at `--dur-fast` with no delay and one iteration.
- Color-only highlights keep their length: `.m-flash` 1400ms and `.m-remote` 1600ms. The skeleton shimmer stops.
- A new moving keyframe needs its fade twin added there.
- JS paths check `reducedMotion()`. `rollNumber`, `playLayout`, `revealTheme` and the drag scale are skipped; a dragged sheet or row still follows the finger.

**Never depend on `requestAnimationFrame` for something that must eventually happen.** Hidden tabs pause it; a background tab, or the Claude Browser pane when it is not displayed, never fires it.
- Start states are committed with a forced reflow (`offsetWidth`).
- Ends use `finished`/`transitionend` plus a timer fallback.
- Segment thumbs sync straight from the MutationObserver callback. Post-render work such as `flashSaved` and `highlightRows` runs in `setTimeout(…, 0)`.

**Overlays.**
- Always show and hide a `.modal-overlay` with `openOverlay()`/`closeOverlay()`; never toggle `.hidden` on it directly.
- Closing adds `.is-closing`: the sheet leaves in 240ms, the popup and confirm in 160ms, the backdrop in 200ms, all ease-out. `.hidden` follows after `CLOSE_MS` (240ms).
- Code looking for "the open modal" or "an open confirm" must therefore exclude `.is-closing`, as the Escape handler and `resetSessionUI()` do. Re-opening during the close cancels it.
- Reset a modal's contents when opening, not when closing (`csvModal`, the tx history panel), or the sheet visibly jumps mid-close.
- The backdrop is a real element, `.modal-scrim`, the overlay's first child. `openOverlay()` creates it, and `showConfirm()`'s template includes it. It replaced `::before` so that dragging can set its `opacity` directly. The old `::before` needed a `--scrim` variable, which restyled the whole modal on every pointer move.
- The scrim is `pointer-events: none`, so backdrop-click-to-close (`e.target === overlay`) still hits the overlay.
- Enter animations use `animation-fill-mode: backwards` only. A `forwards`/`both` fill would pin `transform` and block the drag's inline transform.
- `showConfirm()` resolves immediately and removes its overlay after the close animation.
- **Accidental closes ask first.** Any `input`/`change` event inside an overlay sets `data-dirty` (`openOverlay()` clears it; code that changes a draft without an event calls `markOverlayDirty()`, as the wedding payment list does). Closing a dirty overlay by backdrop tap, Esc, sheet drag or the back button calls the guard registered with `setupOverlayGuard()` (`confirmDiscard()` in `app.js`: 계속 입력 / 버리기). The X button and the close after a save or delete do not ask. Preset buttons dispatch an `input` event, so they count as input. Buttons that pick a value without any event (category chips, `.type-toggle`/`.kind-toggle` buttons) are marked by a capture-phase click listener when the pressed button was not already active.
- **Back closes the top layer.** `openOverlay()` pushes a history entry (`layerOpened()`) and `closeOverlay()` takes it back (`layerClosed()`); the mobile drawer does the same from `app.js`. `setupBackToClose()` handles `popstate`: a confirm dialog is cancelled, a dirty overlay asks, otherwise the top overlay or the drawer closes. With nothing pushed, back leaves the app as before. `history.back()` runs later but steps back from where it was called, so a `pushState` made in between is skipped over and the counters drift (stats → category detail → row closes one modal and opens the next in the same task; closing the edit modal then left the app). `layerOpened()` therefore defers its push while one of our own backs is pending (`pendingPush`), and the `popstate` handler pushes once that back has landed. Checked only with `history.back()` in the mock; the hardware back button and iOS edge swipe are the owner's device check.
- **Focus.** Opening moves focus into the modal (the `.modal` itself unless the opener focused a field, so a phone keyboard doesn't pop up), and closing returns it to the element that opened it if that still exists and is not a text field. Tab cycles inside the open overlay (`setupGlobalKeys`).
- `showConfirm()` takes `cancelText` and `altText`. With `altText` the three buttons stack and the promise resolves `true`, `"alt"` or `false`.

**Bottom-sheet drag (mobile).**
- Only the `.modal-header` starts a drag. It carries the grabber (`::before`) and `touch-action: none`, while the body keeps scrolling. The sheet height is measured once when the drag starts.
- The sheet dismisses past about 30% of its height (max 140px), or on a fling faster than 0.6px/ms. A finger that paused 80ms before release counts as no fling.
- A dismissal continues at the finger's speed: `clamp(4.5 × remaining ÷ release velocity, 160, 280)`ms with the ease-out curve, whose initial slope is about 4.5. The old 220ms ease-in stalled right after a flick.
- Otherwise the sheet springs back in 360ms.
- Dismissal sets `overlay.dataset.dismissed` (the `data-dismissed` attribute) and clicks the modal's `.modal-close`, so per-modal cleanup still runs while `closeOverlay()` skips the second close animation; `openOverlay()` clears the flag.

**View entrance.**
- `pendingEntrance` and `firstEntrance` in `app.js` are set only by navigation. `renderAll()` consumes them through `playEntrance(view, dir, { first })`, so realtime refreshes and post-save re-renders never play an entrance.
- Tab switch (0): items rise 6px over 200ms (`m-rise-sm`) with a 20ms stagger capped at index 6, about 0.32s in total.
- First login (`.first`): the fuller `m-rise`, 480ms with a 28ms stagger capped at 14.
- Month paging (±1): the view and the month label slide 24px over `--dur-nav`. A repeat click while the slide is still running skips it instead of restarting.
- Bars (`.pfill`, 450ms), monthly stacks (`.mc-stack`, 420ms) and donut arcs (500ms) grow only while `.view.entering` is set.
- The classes come off only after the entrance animations have **finished**. Collection starts after a 200ms hold and re-checks for animations that appeared later, such as rows arriving after a placeholder. A 1200ms timer is the fallback. The old fixed 900ms cut long lists' bars mid-grow.
- The stagger selector list in `motion.js` (`STAGGER`) must match both `:is(...)` lists in CSS (it now also has `.cal-day-panel` and `.list-result`).

**Rolling numbers (Toss, NumberFlow).**
- Elements with `data-count` / `data-count-key` are rolled by `rollNumber(el, key, to, format)` from the last value seen for that key: the summary cards, the plan donut center, and the wedding total spent.
- The target must be an HTML element. SVG `<text>` doesn't render the HTML strips, so the donut center used to go blank for ~0.6s; it is now an HTML overlay (`.plan-donut-center`) on the SVG ring, and `rollNumber` shows any non-HTML target's final value at once.
- Only changed digits roll. Each digit is a 0–9-twice strip that moves 520ms, in one direction by trend: up when the value grows, down when it shrinks. Digits pair from the right, and new leading digits fade in.
- Cells are `1lh` tall (fallback `1.2em`), so the line height doesn't change. A `.sr-only` span holds the final value for screen readers.
- About 580ms later the element reverts to plain text, so copying or reading `textContent` never sees the strips.
- Formats live with the caller (`COUNT_FORMATS` in `app.js`).
- `animateWidth()` does the same job for bars that get re-rendered (budget card, wedding total), since a fresh element gets no CSS transition.

**List layout animation (FLIP).**
- Rows carry `data-flip-key="${escapeHtml(id)}"`: transactions, fixed items, and wedding items, events, tasks and vendors.
- `renderListView`, `renderFixedView` and `renderWeddingView` call `captureLayout(container)` before replacing `innerHTML`, and `playLayout(container, snap)` after. In 전체 기간 mode the play happens after the async rows arrive.
- What plays: moved rows glide 280ms, new rows fade in from 0.98 scale over 240ms, and removed rows stay as `.flip-ghost` copies that fade over 200ms. Ghosts, and the rows inside a ghost, are excluded from later captures. Only rows within ±100px of the viewport animate, 60 at most.
- **Groups are keyed too, and FLIP is nested.** The list's date cards (`date/<YYYY-MM-DD>`, or `list/flat` for the single card of the other sorts) and the checklist's period cards (`period/<id>`) carry keys. Doc IDs never contain `/`, so these can't collide with row keys. A card glides as one unit, and a row inside it moves only by its change relative to the card.
  - Before this, only rows were keyed. On a delete, every header below teleported while its rows were held at their old spot, outside their card's box, and the card's `overflow: hidden` clipped them out of sight.
- A row whose card changed crossfades instead of gliding: its old node fades as a ghost and the new one fades in. This covers sorting between 날짜 and the flat sorts, and a date edit that moves a transaction to another day. A new card's rows appear with the card, and a removed card's ghost carries its rows.
  - The spec's rule 1 allows a fade for sorting. A glide across cards would be clipped mid-flight by the destination card.
- A ghost whose own background is transparent, such as a row inside a card, is painted with the card's background, recorded at capture time. Rows sliding up under it are then hidden rather than overlapping its text.
- It runs only when `animateNextRender()` was called **immediately before** the render call, after every `await`. The switch expires in a microtask, so a stray arm can't animate a later navigation.
- Callers that arm it: the save/delete paths of the tx, fixed and wedding modals, and list sort/filter changes.
- Never arm it for realtime renders, navigation, the scope toggle or CSV import.

**Partner changes.**
- The realtime listeners pass the IDs of docs the partner added or modified (`docChanges()`) through `scheduleRender(ids)` to `renderRemoteChange(ids)`.
- After a re-render, `highlightRows(view, ids)` gives those rows `.m-remote`, a 1.6s `--accent-bg` tint with no outline. Your own saved rows use `m-flash`, which has an outline.
- There is no position motion, so the page never moves by itself. No highlight when `hasUnsavedInput()` skipped the render.

**Theme toggle.** `revealTheme(button, update)` (from `theme.js`):
- Where supported (Chrome/Edge/Whale 111+, Safari 18+/iOS 18+, Firefox 144+, Samsung Internet 23+), it runs a View Transition. The new theme grows from the button as a `clip-path` circle over 480ms, and CSS turns off the default root crossfade.
- `update` must be synchronous, because the page is frozen until it returns.
- Unsupported, reduced motion or hidden: it swaps instantly under `html.theme-switching`, which disables every transition for that moment. Colors used to lag element by element.
- An error after the transition started must not swap again (`started` flag).

**Other feedback.**
- *Save and loading.* A saved transaction's row, or its calendar day, flashes (`flash()`). Loading states are skeleton blocks. Toasts stay 3s.
- *Checklist.* A checked task pops its box, draws its check (SVG `stroke-dashoffset`) and draws its strike-through. The strike is a gradient on an inner `.strike` span rather than `text-decoration`. On Android it vibrates `haptic(10)`.
  - The effect starts on the tap itself: the `change` handler adds `.done`/`.m-pop` to the live row before the save and reverts them if the save fails. It used to wait for the save and refetch, so on a real network the check showed, blinked out, and was drawn again.
  - If the post-save re-render lands mid-effect, the new row continues from the same point. `popping` remembers tap times for 480ms, and the row gets a negative `--pop-at` animation delay. Under reduced motion the effect is not carried over, so the fade doesn't replay.
- *Press.* A 90ms dip on `:active`, with release on the spring. List rows and calendar cells get a `--surface2` background tint instead of scaling. Hover already uses `--surface-hover`, which is invisible as a press on white. Buttons and cards scale.
- *iPhone.* `setupTouchFeedback()` adds an empty passive `touchstart` listener, because iOS Safari applies `:active` only when one exists. The default tap highlight is off.
- *Drawer.* The mobile drawer has a tappable `.sidebar-scrim`.

**Drag reorder.** `setupDragReorder(container, { rowSelector, handleSelector, onDrop })` serves the plan edit rows and the wedding budget rows.
- The grabbed row lifts (`.drag-lift`, 1.02×, `--shadow-pop`) and follows the finger, compensated by its `offsetTop` change.
- The drop slot is decided from layout positions (`offsetTop`), not moving rects. Neighbors slide aside with a 180ms FLIP.
- On release or `pointercancel` the row settles with a 250ms spring, then `onDrop(rows)` gets the new order.
- It uses `haptic(8)` on pick-up and drop. Listeners stay on `document`, because moving the row in the DOM releases pointer capture.
- **One drag at a time (`activeDrag`).** A grab during another drag or during its settle is ignored. The settle ends in `onDrop`, and the plan's `onDrop` re-renders; a row grabbed in that window was detached and then re-inserted into the new list by its next move, duplicating a plan item that 저장 then saved. Moves and ends are filtered by `pointerId`, so a second finger neither moves nor drops the row.
- If the list re-renders mid-drag or mid-settle, the drag ends without `onDrop` (`row.isConnected` checks). `hasUnsavedInput()` counts a `.drag-lift` row as unsaved input, so a partner's realtime change waits until the drop's own re-render.
- `haptic()` calls `navigator.vibrate` only, which means Android Chrome and Samsung Internet. iPhone web has no vibration; the `<input switch>` trick stopped working in iOS 26.5.

**Segment thumb (iOS).**
- Every `.scope-toggle`, `.type-toggle` and `.kind-toggle` automatically gets a `.seg-thumb` behind its `button.active` that slides in 300ms. `.has-thumb` makes the active button's own background transparent.
- Controls re-created by `innerHTML` animate from their remembered position (FLIP, keyed by `dataset.segKey` / `data-seg-key`, else the control's id, else the nearest ancestor id plus the control's class).
