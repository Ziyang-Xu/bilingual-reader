# Refactor, 2026-12: one scheduler, one turn lifecycle, the leaf as pure geometry

Written by Claude (lead) on 2026-12-18. Implemented by Sonnet in stages. Every stage must leave behaviour and pictures unchanged, unless this document says otherwise. ISSUE-41 is the context.

## Why

The four rounds of ISSUE-41 (s1–s4) each fixed hitches by adding one more local "wait until it is quiet" rule. These are now scattered across two files and do not know about each other:

| Where | Rule |
|---|---|
| app.js `afterTurn` | polls the DOM every 200 ms for `.row.turning` |
| app.js `calm` / `CALM_MS` | `S.turnBusy`, `.row.turning`, `S.landedAt` + 1200 ms, then requestIdleCallback |
| app.js `prefetchNext`, `idle` at 1329, the `bookFrames` at 1531 | their own requestIdleCallback with their own fallbacks |
| book.js `warmSoon` / `warmStep` | `tl`, `S.turnBusy`, `cur`, `browsing`, `lastIn` + 700 ms, `S.landedAt` + 1200 ms; re-arms itself forever |
| book.js `deskFrame` | coalesces redraws with 12 ms or, while a turn is being got ready, 70 ms |
| book.js line 5781 | a setTimeout(4000) and then an idle callback for `ensureShelf` |
| app.js turn watchdogs (`setTimeout(finish, … + 3000)`, the 8 s one fixed in s3) | each turn guards itself |

Every hitch found so far was one of these jobs running in the wrong moment: a texture upload, PageCurl.warm, a prefetch, 5 forced redraws. The turn's own state lives in four places: `S.turnBusy`, book.js `tl`, the DOM class `.row.turning` and `S.landedAt`.

There are also two turn engines:
- The old canvas `PageCurl` (pagecurl.js, about 1000 lines). With the 3D turn on (the default) it is still loaded, and it still warms textures and builds `bookFrames` in idle time.
- The 3D leaf (book.js, the section from about line 2901 to 4334).

`leafsim.js` is now used only by a test probe (`LeafSim.curvature`) and by unit tests. `book.js` is 5,800 lines.

## Target

### 1. `web/sched.js`: the only place that decides *when* background work runs

It is a classic script exposing `window.Sched`, loaded before app.js and book.js (like paper.js).

```
Sched.hold(tag)            // a busy source starts: 'turn', 'camera', 'resize', 'shelf' …; returns release()
Sched.quiet()              // no hold, no input in the last 700 ms, the last turn landed ≥ 1200 ms ago
Sched.later(job, o)        // o: { key, prio (0 = soonest), group } – deduped by key, run one at a time,
                           // only when quiet, each in its own idle slice (requestIdleCallback, timeout fallback)
Sched.drop(group)          // forget queued jobs of a group (e.g. 'book:<id>' when the book changes)
Sched.afterQuiet(f)        // = later(f, { prio: 0 }) – replaces afterTurn and calm
Sched.redraw(fn, force)    // one rAF for every redraw request in a frame; force = draw now
                           // (the leaf's own frame); replaces deskFrame's 12/70 ms timers
Sched.stats()              // for tests: jobs run, longest job (ms, key), jobs that ran while not quiet (must be 0)
```

Input timestamps (pointer, key, wheel) and the landing time are recorded in one place: Sched listens to input and to the turn lifecycle (point 2).

### 2. One turn lifecycle, owned by app.js and announced as events

`S.turn = { state, dir, n, from, to, id }`, with these states:

```
idle → preparing → flying → landing → idle
```

- The state changes only by calling `turnState(next)`.
- Each change dispatches `window` event `turn:<state>` with the record.
- `preparing` and `flying` hold `Sched.hold('turn')`.
- Entering `idle` sets the landing time for Sched.

book.js `tl`, the leaf's tick, reports its landing by calling a callback that app.js passes in. It does not set S fields of its own.

`.row.turning` remains a CSS class for styling only; no code polls it.

There is one watchdog for the whole lifecycle, keyed by `S.turn.id`. When it fires it finishes only its own turn. This makes s3's 8 s watchdog bug impossible by construction.

`S.turnBusy` and `afterTurn` are removed. `S.landedAt` is removed or becomes a read-only getter.

### 3. The leaf as pure geometry: `web/leaf.js`

This is an ES module with no three.js and no DOM, so it can be tested in node.

It holds:
- `leafTurned(u, r)` and `smq`;
- section preparation, from the two page outlines to `{tx, tz, Ls, LB, thA, thB, rs}`;
- `paintLeaf(sec, u, row twist, out Float32Array)`, which today is the body of `trueLeafPaint` minus the uniforms;
- the riffle stagger (`K = min(n, 6)`, 50 ms apart, `leafCap`);
- the parallax pull toward the eye (s4);
- `curvature()`, moved here from leafsim.js.

book.js imports it and keeps only meshes, materials and textures.

`leafsim.js` is deleted:
- tests/test_unit.mjs drops the two LeafSim tests;
- leaf.js gets tests for: no stretch (≤ 1e-4), no penetration of either floor, landing pose equal to the rest pose (≤ 1e-6), monotone leading edge, and riffle order.

`__tbLeaf` uses leaf.js.

### 4. PageCurl only as a fallback

When the 3D turn will be used (TT, WebGL alive, not FACE):
- pagecurl.js is not loaded. Make it a dynamic `import()` or a lazily injected script in the fallback path.
- Nothing calls `PageCurl.warm` or `PageCurl.bookFrames`.
- `PageCurl.duration` and tau are replaced by `Paper` and the lifecycle.

The fallback (TRUETURN=0, FACE, WebGL lost) must still turn pages correctly, and the bookcheck with TRUEBOOK=0 must still pass as before.

### 5. Afterwards, not before: the open defects

These are the bugs still open after s4. Fix them on top of the new structure:
- **Seymour p100 fore-edge:** at its weakest moment in a turn, the fore-edge is only 32–58 % of its width before and after the turn. This FAIL is old.
- **Console errors on shelf-take:** `texSubImage2D: detached`, `glTexStorage2D: size ≤ 0` and `glGenerateMipmap` appear after book ad4-2d4a71 p1/12. They are state-dependent; they appear in the full tour only.
- **Gutter band:** a band about 60 px wide by the gutter differs by 9–18 grey levels at turn start and landing. The hypothesis is that the normals of the leaf's 120 columns do not match the page mesh.
- **One 50–67 ms frame** about 100 ms after the start, with the lamp on.

## Rules for the implementation

- Work in stages 1→5. After each stage:
  - run `bash tools/dev/verify.sh`;
  - run bookcheck `ONLY=turns LAMP=1` (zauberberg:12 + seymour:100) on 8766;
  - run the fixed-pose pixel guard (below).
- Do not start the next stage while the current one has a regression.
- **Pixel guard.** Before stage 1, save still frames on 8766 at 1711×1020 and DPR 2:
  - with the lamp off and on: the book open at rest, the leaf held at u = 0.25, 0.5 and 0.75 (`__leafHold`), and the shelf view;
  - the desk view;
  - the riffle held at 3 points.
  
  After each stage the mean absolute difference must be ≤ 0.1 and p99 ≤ 2, except where a stage is meant to change pixels (none of stages 1–4 is).
- **Perf.** Add `tools/dev/perf.mjs`. It drives 10 key turns, 2 jumps and 1 shelf-take, and records rAF intervals and `Sched.stats()`. Run it after stages 1, 4 and 5.
  - If the GPU is busy with someone else's process, record that next to the numbers and do not kill it.
  - The criteria are: no job runs while not quiet; no frame over 34 ms in the turn windows on an idle GPU.
- Ports: 8766 only; never touch 8765 or 8767. Kill only your own Chrome and servers, by pid. Delete frame dumps. Do not commit.
- Moving code is preferred to rewriting it. Keep the comments' voice: plain, saying what a thing is and why.

## Status (2026-12-19)

- Stages 1–4 are done (`web/sched.js`; one turn lifecycle in `app.js`; `web/leaf.js` with its tests and `leafsim.js` gone; `pagecurl.js` loaded only when a turn asks for it). Pixel guard for books: 0 of 18 frames over the limit before and after the deck view and the review fixes.
- A slide deck (`deck: true`) is no longer laid out as a book: `web/deck.js`, `DeskPlan.plan` with `page.deck`, a loose sheet moved onto a pile of read sheets. Checks for it: `tools/dev/stress.mjs` (interruptions of a turn), the deck scenes of `tools/dev/tour.mjs`, `tools/dev/perf.mjs` with `BOOK=2021-0d640a-print:50`.
- Stage 5: (b) done (console errors on shelf-take: 12 before, 0 after, in the full tour). (a), (c), (d) measured in s8; none of them is a drawing fault (no pixels changed):
  - (a) The Seymour fore-edge strip "32–58 %" was the turning leaves covering the stack wall (a comb of leaves goes 150 px a frame; the old test took the outline of the nearest tick, which does not match the frame). With the outlines of the ticks about the frame laid together, every frame not under a leaf is at 98 % or more.
  - (c) The gutter band, measured alone (`ONLY=rest,ends`; `hold` turns the page, so it cannot share a run with `ends`): at the start 0.00 (lamp off) / 0.16 (on) against the page at rest; at the landing 1.96 / 1.32, but the strips beside it are 2.17 / 1.56 and 1.50 / 0.99: not special to the gutter. The normals hypothesis was not reproduced.
  - (d) Lamp on, ten key turns: no frame over 34 ms in any window (max 33.4); the one 50 ms frame of a jump at 1009 ms and the 66.8 ms of the landing at 1060 ms are the known ones. The GPU was 61–93 % taken by WindowServer and Dia.
  - The tests were tightened (`tools/bookcheck`, `tools/dev/pixguard.py`, `gutterband.py`; THREAD 2026-12-19 s8). One real behaviour is left for the lead: a jump's two page pictures are not asked for ahead (`warmJump` warms the page's JSON only), so under a busy GPU they miss `FACE_WAIT` (1.5 s) and the jump turns flat (Seymour 115→109).
