# Spec: photoreal is the only look

Ian's answers are decisions **275 to 291**, and **298 to 306** (step 12, the cannon's charge, the home menu and its settings), in `docs/decisions.md`. Where this spec differs, the decisions win.

Line numbers and counts were read at `cb0b6cc1` (PR #455). Later commits moved some lines a little.
Already done, not part of this work: releasing the chooser renderer no longer breaks the game (`a68227da`, PR #455), and a chooser failure never marks the game as failed (`a7664d6c`).

Shorthand: `R/` = `src/game/render/`, `P/` = `R/photoreal/`, `C/` = `src/components/`, `core/` and `services/` = under `src/game/`.

Labels: **[read]** seen in the code. **[inferred]** concluded, not run. **[measure]** nobody knows yet; the step must measure it. **[value]** a starting number chosen here, free to tune.

## The rules

1. The player sees photoreal, an empty box with a loader, or the loading screen. Never another style (275).
2. A chooser failure never affects the game.
3. Slow is not broken. No time limit ends photoreal (278).
4. Players cannot reach the test renderer, because it is not in the shipped build (288).
5. A short fault during a game repairs itself in silence (281). A real crash shows one pop-up that offers a report (282).

---

## 1. Files: load everything once (277)

### What existed at the base [read]

| Piece | Where | Note |
| --- | --- | --- |
| iOS launch pictures | `src/app/startup-images.ts`, `src/app/startup/[file]/route.ts` | static pictures shown by iOS; cannot hold a moving bar |
| App manifest | `src/app/manifest.ts` | name, icon, colour; Android builds its splash from it |
| **Start screen** | `C/asset-gate.tsx` | already has a progress bar, but only for `AssetPack.build` after Play is pressed |
| Service worker | `src/app/sw.js/` | stores `/photoreal/` files only when first asked for, in a cache **per build** |

The "web app loading screen" becomes the start screen (`AssetGate`), extended. It comes first at every game address, also `/editor` and `/workshop`. Its picture is in section 2.

Two faults in the current storage must go:
- Every new build downloads all photoreal files again, because the cache belongs to one build.
- On a first visit the worker is not in charge yet, so files fetched then are not kept.

### Design

- **File list**: `P/files.json`, made by `tools/photoreal-files.ts`: path, size and content hash of every file in `public/photoreal/`. It is bundled, so code and files always match. A unit test fails when the list is out of date.
- **Loader**: `services/photoreal-files.ts`.
  - Order per file: memory, then Cache Storage, then network. Address: `/photoreal/<file>?v=<hash>`.
  - It keeps each file as a `Blob` for the session (14 MB). Guns, retries and repairs then never depend on the network or on storage.
  - 6 downloads at a time [value]. Progress counts bytes as they arrive, against the sizes in the list.
  - A file counts only when its size is right. A cut-off file is thrown away and fetched again.
- **All users go through it**: `P/assets.ts`, `P/reef.ts`, `P/film-atlas.ts`, `P/gun-cache.ts`, `P/gun-live.ts`. No direct `fetch` of `/photoreal/` stays.
- **Cache name** `photoreal-files-1`, shared by all builds. It must not start with `soaptank-`: the worker deletes older caches with that prefix. A new build downloads only files whose hash changed. Old entries are removed once no build needs them.
- **Service worker**:
  - The photoreal **code** joins the normal install list; the reason to leave it out (Classic players) is gone.
  - `/photoreal/` requests are answered from the shared cache. The worker no longer stores them itself.
  - Installing an **update** also fetches changed photoreal files, but only when the shared cache already has files. A network failure fails that install, so the old build stays usable offline. A full disk does not fail it.
  - **An update from a build with no shared cache** (v0.6.0 kept the files it had used in its own cache, under their plain path, and wrote no list): its first install fetches the **whole** list, so the game still opens offline after the takeover. A file that the old cache holds (same size and hash) is copied, not downloaded; a file already in the shared cache is skipped; one download that gets no end in 2 minutes counts as failed. A network failure fails the install (the old build keeps working offline), but only for the first 2 tries: the third goes through without the missing files, and the page loads them. A full disk does not fail it. This ends once a build with the shared cache has been in charge, also while a v0.6.0 tab keeps its old cache.
  - **Removing old files**: only a worker does it, never the page, and there is no lock, so nothing can wait for a frozen tab. Each build's cache holds the list of its files; a file goes when no list names it, and the lists are read again before every single delete. An installing build writes its list first and looks again after its downloads, so a file that was just going is fetched once more.
  - **Full disk**: an install that cannot write its list removes unlisted files and tries again; if it still does not fit, the install fails and leaves nothing behind. A page whose files do not fit asks the worker to tidy and stores them once more. The takeover of a new worker does not wait for a tidy.
  - Once every file is in memory, the game waits at most 10 s [value] for the files to be stored: a Cache Storage or worker that never answers does not hold the start back.
- This is a cache of static files, not player data. No database and no schema.

### Cases

| Case | What happens |
| --- | --- |
| First start | loading begins when the game opens, no tap needed. The bar runs from 0 to 100 %, then the game opens by itself (292) |
| Later start | files come from the cache; the bar is short or not seen |
| Some files gone | only the missing ones load, the bar counts from what is there |
| Connection drops | retry after 1, 2, 4, 8, 16, then every 30 s [value], and at once when the browser reports `online`. No end |
| A download stalls | no bytes for 20 s [value]: that request is dropped and retried. Not a limit on loading |
| A stored file is gone and a newer release changed it | the server has only the new file, which the loader rejects. After 3 failed rounds the start screen looks for the newer version and takes it: the page reloads once by itself, with no message (the update notice stays a main menu thing). A run in another tab keeps its version. Not while the report form is open. The page also asks the worker in charge when it was built: another tab may have changed the worker before this page's code ran. At most one reload for a version; the window's name remembers it, so blocked storage does not matter |
| Low storage, private mode, no Cache Storage | files stay in memory, the game starts normally, the next start downloads again. No message |
| iOS clears the storage | same as "some files gone": it loads again. Offline at that moment: the screen says it waits for a connection |
| Moderation page | not behind the start screen: its pictures fetch what they need through the same loader |

iOS can clear site storage under pressure or after a time without use [inferred from platform behaviour, not tested]. Saves live in browser storage too, so that risk exists today. Asking the browser for lasting storage is not in this job.

Total: 119 files, 14,530,546 bytes [read]. Without the baked guns of route A (`guns.webp`, `guns.json`): about 14.1 MB. Under the 20 MB limit of decision 200.

---

## 2. The loading screen (278, 279)

One component, `C/loading-screen.tsx`, used by `AssetGate` and over a run that is starting. Small bar at the bottom of the screen, buttons and text just above it, the icon alone in the upper half.

| State | Bar | Buttons | Words (draft) |
| --- | --- | --- | --- |
| Loading files | moves | none | screen readers hear the amount |
| Taking long (15 s [value]) | moves | Report a problem | none |
| Preparing (artwork, graphics) | moves | as above | none |
| No connection | stands still, dimmed | Report a problem | "No connection. Loading goes on when you are back online." |
| Files keep failing while online (3 rounds [value]) | stands still, dimmed | Report a problem | "Some files do not load. Still trying." |
| **Cannot start, first time** | stands still in a warm warning colour, never moves | **Try again** | "The game cannot start." |
| **Cannot start, after a failed retry** | the same | **Try again**, under it **Report a problem** | "The game cannot start." |
| Ready | full | none: the game opens by itself (292); after closing the report form if that is open | screen readers hear "Ready." |
| The profile changed in another tab at that very moment | gone | Try again | "The profile changed in another tab." |

- "Try again" is the filled light button; "Report a problem" has only an outline.
- State changes are announced to screen readers; the bar is a real `<progress>`. In "cannot start" it is only decoration and hidden from them.
- Text comes from one table in code. Pictures of every state go to Ian.

### Reef and icon: approved values (278, reef brightness 289)

| Part | Value |
| --- | --- |
| Icon | the transparent one, no square behind it; 62 % of the screen width, its centre at 45 % of the height |
| Reef | as bright as the starting area of the game (289): brightness 1.07, saturation 0.8, blur 1.25 px. The reef's tool leaves open sand round the icon, by the game's own arena rule, so the mean luminance of the reef part of the screen is 140 as in the game (140.7 measured, 390x844 phone, software GL) |
| Overlay, top to bottom | only the strip behind the words, bar and buttons: clear down to 56 % of the height, then `rgb(4 24 36)` rising to 55 % at 80 % and below. A window at most 520 px high (a phone on its side): clear down to 36 %, full at 58 %. Text contrast is at least 5.2:1 in every state, phone and wide (4.5:1 needed) |

- The values were approved on an upright phone picture. On wide screens the icon needs a cap: at most 40 % of the height [value]; show Ian the wide picture.
- **Icon source**: `assets/branding/soaptank-icon-transparent.png`, 1254 px and 1.18 MB [read], too large to ship. `tools/app-icons.ts` makes `public/loading/icon-1.webp` from it (the old 320 px `src/app/startup/tank.png` for the launch pictures is gone: they use this one), transparent, at most 100 KB [value]. Width 768 px [value]: 62 % of a 430 px screen at 3 pixels per point is 800. It is preloaded in the page head and is in the worker's install list.
- Both are normal pictures, not WebGL, so they also show on a device that cannot start.
- **Small reef first**: about 40 px wide, at most 3 KB [value], written into the page's own HTML/CSS, shown stretched and blurred. It is there in the first paint, without a request or JavaScript.
- **Sharp reef**: one upright and one wide file, at most 150 KB each [value], new names under `public/loading/`, in the worker's install list. It loads before the 14.5 MB and fades in over the small one (no fade with reduced motion). If it fails, the small one stays.
- `tools/loading-reef.ts` makes all reef versions from the reef pieces in `public/photoreal/`, so they can be made again. The overlay is CSS, so it can be tuned without new files.
- iOS launch pictures get the same reef, brightness, overlay and icon (size, place and shadow as on the screen; `route.ts` draws them with `sharp` when the game is built, the numbers are `LOADING_LOOK` in `loading-pictures.ts`). So one flows into the other. `background_color` in the manifest is the loading screen's average colour on a phone, `#747f78` (289); `theme_color` keeps the page's dark colour. There are 24 launch pictures [read], made as PNG: a sharp reef would make them heavy, so the reef is made at a third of the size and stretched, with a 256-colour palette, and each is at most 400 KB [value] (largest 346 KB). The pictures have versioned addresses (`<w>x<h>-2.png`, cached for a year); v0.6.0's addresses (`<w>x<h>.png`) still answer with the new picture, cached for an hour only, so an installed app that kept an old picture can get the new one. A phone at most 780 px high (iPhone SE, 8 Plus) gets the same shorter overlay as the page (`LOADING_LOOK.overlay.low`).

### Order when the game opens

1. Small reef, icon and bar.
2. Device check: one small WebGL2 context, compile the film shader (`filmShaderWorks`), read the graphics chip name, release. A context that cannot be made is tried 3 times inside one check.
3. Check fails: "cannot start", and the 14.5 MB is **not** downloaded.
4. All files, then the artwork (`AssetPack.build`).
5. The game opens by itself (292), on home or on what the address names. The profile is read at that moment and not earlier, because another tab may have changed it; a page in a hidden tab therefore waits until the player gets there. When the profile cannot be started the artwork is kept for Try again. Browsers allow sound only after a press, so the menu's music starts at the first one.

A device that cannot start also cannot open the menu, editor or workshop (279, 286).

### Try again

- **A failed retry** = the player pressed Try again (or reloaded), the whole attempt ran again, and it ended in "cannot start" again.
- At opening an attempt is the device check. At a run's start it is a new renderer, attach and first full picture, with the quick tries of section 4 inside it.
- Not a failed retry: automatic tries inside one attempt, a second press while one runs, an attempt cut off because the page was hidden (it runs again on return), and missing files or no connection (those retry by themselves).
- **It survives a reload in the same tab.** `sessionStorage['soaptank.start-failed']` holds which attempt failed: `device` or `run`. A failure that finds its own mark shows Report too. Success of that same attempt clears it. Closing the tab or app forgets it. No storage: kept in memory only.
- While trying, the button is busy for at least 0.5 s [value], so a quick second failure is seen as a new try.

**Starting a run.** The files are already in memory, so only graphics uploads are waited for. The menu's background stays, as today. After 1 s [value] the loading screen shows over it in the "Preparing" state, with guns uploaded as progress. `FIRST_FRAME_TIMEOUT_MS`, `withDeadline` and the timeout branch of `waitForFirstFrame` go. When the quick tries of section 4 fail before the first picture, there is nothing to freeze: the state is "cannot start". A continued run keeps its save. The crash pop-up is only for a game that was already on screen.

---

## 3. Report button (280)

It opens the existing `FeedbackDialog`. The player can change the text and presses Send. Nothing is sent by itself.

### Pre-filled

| Field | Value | New? | Personal? |
| --- | --- | --- | --- |
| Message | "Loading issue" (editable) | prefill; the dialog already does this for performance reports | no |
| Category | Bug | no | no |
| `build` | version, commit, build time, release or preview | no | no |
| `page` | address without query or login part, area | no | no |
| `device` | browser, version, platform, touch, installed, language | no | device data |
| `screen` | window and screen size, pixel ratio, orientation | no | device data |
| `settings` | sound, efficiency, key bindings and so on | no | no |
| `errors` | last 20 errors, sent as they are (decisions 132, 133) | no | **can hold an address or file path** |
| `loading` | state, reason, bytes and files done and total, up to 5 failed file names, failed retries, seconds waited, online or not, cache or memory, whether the device check had run, WebGL2 yes or no, shader yes or no, shader log cut at 500 characters (the device facts and the chip are in every report once the check has run, also a slow load that passed it; before it ran the report says `deviceChecked: false` and the list says "not checked yet") | **new group** | technical device data |
| `graphics.renderer` | name of the graphics chip | field exists, **never filled at the base** | **device data that helps to recognise a device** |
| Left out | screenshot, save, run | | the save holds the player's tanks and names |

- Leaving out screenshot, save and run: there is no game picture yet, and the save does not explain a loading fault. They are listed as not sent (decision 130).
- **Server: no change. Database: no change.** `POST /api/feedback` takes any bounded JSON object as details and prints it in the issue [read].
- **Client**: `loading` must be added to `core/feedback-details.ts` (only listed fields are sent) and to the word list in `core/feedback-form.ts`.
- **Privacy**: the new text is in section 4b and ships in the same PR as the first report that sends the chip name. Without WebGL there is no chip name to send. The normal Feedback button does not send it.
- The consent text of decision 89 stays. It names more than this report sends; the "Sent with your message" list shows the truth.
- `openFeedback` in `C/game-shell.tsx` stops when no profile is loaded. The start screen needs its own small builder that reads settings from `loadProfile()` without starting the profile.
- Offline, the dialog already says it cannot send and offers the text to copy.
- This adds a place for the button: decision 3 (menus and pause panel only) changes in part.

---

## 4. Silent repair during a game (281)

### What the player sees

The picture freezes, the run stands still, then both go on. No message in the first 10 s of visible time. After that the crash pop-up shows (section 4b) and repair goes on behind it, without end.

### Triggers

| Trigger | Action |
| --- | --- |
| Context lost and restored | repair from step A |
| Context lost, not back after 3 s of visible time [value] | step B |
| 3 failed draws in a row | step A |
| Attach fails or a layer cannot be made (shot layer included) | step B |

### Steps

- **A.** Remove the photoreal layer and attach it again on the same context, with new textures from the files in memory.
- **B.** Destroy the renderer, make a new one with a new canvas for the **same `World`**.
- **Quick tries**: A, B, B, with pauses of 0, 1 and 3 s [value].
- **Then without end**: B after 10, 20 and 30 s, then every 30 s; every 60 s once 5 minutes have passed [value].
- At once, but at most every 5 s [value]: when the page becomes visible, when the browser gives the context back, or when the player taps or presses a key on the frozen game.
- The pace starts from the beginning only after 60 s of good drawing. A device that fails again and again therefore stays on the slow pace.
- The picture is released only when `readiness()` is `ready` and one full draw succeeded. So guns never pop in one by one after a repair.

**Battery and leaks**
- Nothing runs between two tries: no drawing, no background animation, one timer. A hidden page has no timer and no tries.
- One try at a time. A try not ready after 30 s of visible time [value] is cleaned up and the next one is planned. This limits one try, not the repair.
- Before a new renderer is made, the old one is gone completely: photoreal layer, textures, listeners, context released with `WEBGL_lose_context`, canvas removed and set to size 0. A failed try cleans up the same way.
- Never call Pixi's `destroy(true)` on a renderer or app: it also empties pools that all renderers on the page share. Use `{ removeView: true }`.
- The shared picture maker and the UI kit's painter are released before step B; boxes show their loader, the kit's parts keep their picture or a plain look. So a repair holds at most 1 context, and never adds to the limit of section 5.
- Files and decoded pictures are reused. A unit test runs 100 failed tries with a fake renderer and finds nothing left behind.

### Saving and leaving

- When the hold starts, the run is saved at once with the "player leaves" path (`RunKeeper`: `saveDue = true`, then `leave()`). The normal path is not enough: it waits for flying bubbles, and a held world never lands them.
- Some moments cannot be saved [read, `captureRefusal`]: during a crossing, on the upgrade screen, at zero health, inside a wave arena. Then the last earlier save counts. The save stays due and is taken when the run goes on.
- Reloading always works: nothing asks "are you sure", and leaving saves again. After it: loading screen, menu, **Continue** with the saved run. If the graphics still fail, the state is "cannot start" and the save stays.
- The pause button and menu stay usable during a hold, as they are today while the context is lost.

### Holding the run

`mainStep` in `C/game-viewport.tsx` already skips the world while `pictureLost`. Widen it to "picture lost or being repaired". Input is cleared, no pause command is given (that would open the pause menu). Rules, frame counters and saves are not touched.

### Freezing the picture

A lost context leaves an empty canvas, so the last picture must exist **before** the loss.
- Keep a plain 2D canvas with a copy of the last game picture, taken in the same task as a draw.
- Take it when the page is hidden (the usual moment a phone takes the context) and about once a second while playing, at half size [value].
- **[measure]** the cost on Ian's iPhone. Above 1 ms per copy: only take it on hide.
- During a repair the copy lies exactly over the game canvas. After a loss in mid-play it can be up to a second old.

### Black reef parts after a restore

Seen in Chromium and WebKit after a forced context loss and restore: whole reef pieces come back as solid dark rectangles with straight, turned edges, while the sand, tank and HUD are right. **Cause not established.** To see it: hold the game canvas's `WEBGL_lose_context` extension (as `e2e/context-loss.spec.ts` does), lose and restore, and compare the picture before and after.
- That look fits a texture without its smaller copies, which WebGL reads as solid black [inferred]. Suspects, in order: the smaller copies or sampler of a texture that Pixi uploads again; the kept `ImageBitmap`s being unusable after the loss; the reef's off-screen picture.
- First task of the step: find out which. Compare (a) new textures from the same bitmaps, (b) freshly decoded bitmaps.
- If (a) is enough, step A repairs it. If not, step A decodes again from the files in memory.
- A paused game must also be redrawn in full after a restore, not only shown again (`R/held-picture.ts`).
- `GunLive` remembers guns as uploaded, so after a restore they would all upload in one frame [inferred]; re-attaching avoids that.

---

## 4b. Crash pop-up (282, 283)

### What happens at the base [read]

| Fault | Caught by | Player sees |
| --- | --- | --- |
| A game draw throws | `draw()` in `R/pixi-renderer.ts` | old look after 3 |
| Anything else in the game loop throws (`runtime.advance` in `C/main-stage.tsx`) | nothing. The next frame is never asked for, so **the whole loop stops** | a frozen game, no message |
| React error while drawing the page | nothing: no error boundary, no `error.tsx` | Next.js's own error page [inferred] |
| Graphics start fails | `start()` in `C/game-viewport.tsx` | a line of text; becomes "cannot start" |
| Any other error | `services/error-capture.ts` only writes it down | nothing |

### Triggers

Exactly three places may open the pop-up:

| Trigger | How |
| --- | --- |
| **Repair**: still failing after 10 s of visible time | timer in `R/repair.ts` |
| **Loop**: the game loop throws | a catch around `runtime.advance` and the painting after it. The loop then stays stopped |
| **Page**: a React error takes the game down | an error boundary around `GameShell` |

Never a trigger:
- `error` and `unhandledrejection` events of the window. They are only noted. So a failed request or a broken button does not open it.
- Choosers, portrait, editor pictures and icons. Their drawing gets its own small boundary and its own catch: the box shows its loader, the maker is made again, the game goes on. After five tries with growing pauses the loader goes (a part's tile then shows its name alone); the picture is tried again when it comes back into view or its screen is opened again.

### Behaviour

The pop-up and its report form live in a new `C/crash-host.tsx`, **beside** `GameShell` in `src/app/(frame)/layout.tsx`, outside the boundary. So they stay when the game's own page part is gone, and a repair never touches a text being written.

**Look and words, confirmed by Ian from a picture:** a dialog in the game's own style in the middle of the darkened, frozen game. From top to bottom: "The game looks like it crashed", "Do you want to report it?", the line about the run in the light accent colour, then two full-width buttons: **Report** (primary) and **Reload the game**.

| | Repair | Loop or page |
| --- | --- | --- |
| Repair behind it | goes on | none: only a reload helps |
| Line about the run | "Your run is saved." When that is not true (section 4, and an error inside a rule step): "You can go on from your last save." Without any save, as in the test arena: no line | the same |

- **Once per crash.** One pop-up, whatever the number of retries. It stays until the player chooses or the repair succeeds. A later error during the same crash is only added to the log. A new crash counts from the moment the player has gone on.
- After sending or cancelling the report, the player is back at the pop-up. Once sent, only Reload the game is left.
- **Repair succeeds while the pop-up is open:** the run stays held, so nobody is shot while reading. The pop-up changes to "The game works again." with Continue and Report.
- **Repair succeeds while the form is open:** the form, its text and its bot check do not change. The run stays held until the form is closed; then "The game works again." shows. The report says that the repair succeeded in the end.
- Reload the game goes to the loading screen, then the menu and Continue.

**Saving**
- Repair, or an error while drawing: the world itself is whole. Save at once, as in section 4.
- An error **inside a rule step**: the world may be half changed. Do **not** save it, also not on reload: switch the run's keeper off. The last good save stays, else Continue could crash again.
- Page error: the run is saved through a small register that the shell fills (`services/crash.ts`), because the shell itself is gone. Only when no step was running.

**When the phone ends the whole page** (iOS, memory full) no pop-up can show. The next start does not ask about it and nothing is stored for it (283).

### The report

Same `FeedbackDialog`. Message "Game crash" (editable), no category picked, as in the confirmed picture. The details are taken at the moment of the crash.

| Field | At the base | Personal? | Change needed |
| --- | --- | --- | --- |
| Crash kind, error name and text | text only, in `errors` | **can hold personal text; sent as it is** | client: new `crash` group |
| Stack, and React's component stack (4,000 characters each [value]) | no | **file addresses; sent as they are** | client |
| Repair steps: step, start, duration, how it failed (last 20 [value]) | no | no | client |
| Context lost and restored, with times (last 20) | count field exists, never filled | no | client |
| Time since start, since last hidden, visible or not | no | no | client |
| Graphics chip | field exists, never filled | device data | client, privacy text |
| Browser, platform, screen | yes | device data | none |
| Version, commit, build time | yes | no | none |
| Settings | yes | no | none |
| Run: level, growth, health, map place, kills, frames, paused | yes | no | none. The game has no wave number for a normal run; level and map place say it |
| Tank code | field exists, never filled | the player's own design | client |
| Seed | field exists, never filled. The game does not keep it; the **state** of the random generator is in the run save | no | client: send that state |
| Replay | **does not exist** in the game, only in developer tools | | not in this job |
| Recent log (last 50 lines [value]): warnings, screen changes, hide and show, repairs | errors only | **can hold personal text; sent as it is** | client: in memory, never stored |
| Picture | yes; now the frozen copy | what is on screen | client |
| Save and run | yes | tank names, profile name | none |

- **Server: no change. Database and schema: no change.** Limits stay: details 32 KB, 8 levels, 1,000 values, and 65,536 characters for the whole issue [read].
- The client keeps the `crash` group under 12 KB [value]. When all details are over 32 KB, log lines go first, then old errors, then the end of the stacks. `detailsJson` drops only errors at the base.
- The stack holds shortened names, as the shipped code does. The commit in the report lets us build the same version and look them up [inferred].
- **The player sees it first**: "Sent with your message" lists Error, Graphics chip, Browser, Game version, Level (the picture said "Wave", which a normal run does not have) and Tank, each with its value. Screenshot and Save keep their rows, because they are sent too. "Show everything" opens the exact details text that is sent.
- Under the Error row: "Error text is sent as it is. It can hold web addresses or file names." The loading report gets the same rows where they apply, the same line and "Show everything".

### What is never added

- The structured fields never read or add: cookies, login tokens, account id, name or email, or storage contents other than the save and run listed above. The login cookie cannot be read by page code at all [read]. The page address stays without query and login part, as today.
- **Error text, stacks and log lines are not cleaned** (133, confirmed in 280). They are only cut to length. So the game's own log lines must not contain tokens, account details or full addresses in the first place; a unit test covers the lines this work adds.

### Privacy text

`C/legal-text.ts`, "Feedback" (draft):
- First line, after "the last errors the game caught": "The error texts are sent as they are, so they can hold web addresses or file names. A report about loading or a crash also holds the name of your graphics chip, what the game was doing just before, and technical details of the fault."
- New point: "In a report about loading or a crash you can see all details before you send it."

`TERMS_VERSION` belongs to the terms and does not change. The consent line of decision 89 stays as it is; the line under the Error row says what it leaves out.

---

## 5. Pictures: one maker for everything (284, 285)

### Graphics contexts

| | At the base | After |
| --- | --- | --- |
| Menus, My tanks, workshop | 0 to 1 | 1 for the live reef behind them (296), 2 with pictures of tanks |
| Playing | 1 | 1 |
| Upgrade menu | 2 | 2 |
| "My tank" (was Tank information) | 2 to 3 | 2 |
| Win screen | 1 | 2 |
| Editor | 0 to 1 | 1, or 2 when opened from a run |

Limit: **2 live contexts at rest, never more than 3** (decision 297; it was never more than 2). One for the game, one shared picture maker, and one small one for the UI kit's bubbles, made when a part has to be painted and given back 3 s [value] after the last painting. The start check releases its own. A browser test counts them.

**The reef behind the menus** (`C/menu-reef.tsx`, `P/menu-reef-view.ts`; decision 296). Home, My tanks, the workshop, the settings and the enemy sources each have a spot of their own in it, and the camera (`src/game/render/menu-camera.ts`) flies from one to the next in 1.2 to 1.5 s [values]; home, My tanks and the workshop move with it. It flies only over a live reef that moves: otherwise the next screen is there at once, over home's part of the reef. A run, the arena and the editor need the reef's graphics context at once, so from home their flight is made of pictures (`src/game/render/menu-flight.ts`, `C/menu-flight.ts`): when the button is pressed the reef is drawn one last time, wide enough for the whole way and at most 6 million pixels [value], with the foam and a copy of home's words over it, and the browser moves those while the screen is being made. Play dives into the reef (1.1 s), Build lies down to the left and the arena down to the right (1.3 s) [values]. The editor comes in with its reef; a run or the arena takes over with its start flash, not before 70 % of the flight [value]: until then it is held, unseen. From other screens, and back home, there is no flight. The game's own `ReefView`, laid out by the same table as the loading pictures (`src/game/render/menu-reef.ts`), so it fades in over the still picture at the same place. Its context is given back in the step that starts a run or opens the editor, and while the page is hidden. Lost or failed: the still picture is left, and it is made again after 3 s [value], 3 times at most. It stands still with reduced motion, in Efficiency Mode, and when the middle one of the first 20 frames takes more than 60 ms or 5 in a row take more than 100 ms [values]. A device whose graphics are worked out by the processor (known by the chip's name from the start check) keeps the still picture. The test build has none.

**Home as foam** (`C/foam-menu.tsx`, `src/game/render/menu-foam.ts`, `P/menu-foam-view.ts`; decision 293). The name is written in small bubbles (`src/game/render/foam-title.ts`) on a canvas of its own, and loose bubbles drift round the menu (`src/game/render/loose-bubbles.ts`, `P/loose-bubbles-view.ts`). Loose bubbles, the small ones of the foam and pieces of the name can be popped, with a sound and droplets, and come back. The foam is drawn by the reef's renderer, over the reef, so it needs no context of its own; the picture maker draws the tank inside Play, the one the button starts with (a saved run's latest, else the starter). The buttons are ordinary buttons that stay in place while what stands on them moves with the foam. Without a live reef each has a plain bubble in CSS, and only the name is there to pop. Reduced motion and Efficiency Mode: no sway, no drifting, no droplets, and it is drawn only when something changed.

**The settings** (`C/settings-screen.tsx`; decisions 304 and 305). They fill the window beside the stage, like My tanks, and come in with the camera. Made of the UI kit. During a run (decision 308) the same screen lies over the paused game, in clear glass and without the Account button; the pause key resumes from it, except among the controls. The minimap is left out of the held picture behind them.

**The pause screen as foam** (`C/pause-foam.tsx`, `src/game/render/pause-foam.ts`; decision 308). The same lump as home's, over the dimmed game: Resume, Main menu, My tank, Settings and Feedback, with small bubbles between them that can be popped. The game's renderer cannot draw it, because the dim lies over its canvas; the UI kit's painter does, with home's foam shader (`src/game/render/kit/foam-glsl.ts`), on a canvas of the page. It lies still unless it is touched, so a pause that is left alone paints nothing and holds no context but the game's. Until it is painted, or where it cannot be, each button has a plain bubble in CSS. The fields' lettering is left out of the held picture for as long as the game is paused.

**"My tank"** (`C/my-tank.tsx`; decision 310, "Shelf"). Over the pause screen, in the game's clear glass: the tank in the room the window has, and on one shelf under it its name, tier, speed, armor and weapons with their whole names. The game's own tank and the HUD are left out of the held picture behind it. The film draws all tanks at once, so leaving one out draws the film again (`refilm` in `R/pixi-renderer.ts`).

**The win screen** (`C/win-panel.tsx`, `src/game/render/win-foam.ts`; decision 312, "Trophy"). A lump of foam like the pause screen's, from the same component (`C/foam-lump.tsx`): the winning tank in the large bubble, painted by the shared picture maker as in "My tank", and Continue and Main menu beside it, or under it in a view taller than wide. The dim comes in first, over 40 frames; only then is the foam blown, and the buttons take presses once they are half visible, so that a shot of the last moment presses nothing.

**The HUD in the new look** (`R/hud-view.ts`, `R/minimap-view.ts`, `R/edit-slider-view.ts`; decisions 295 and 311). The kit's clear glass, drawn by the game's own renderer with the kit's shader (`R/hud-glass.ts`, `R/kit/part-glsl.ts`), so it needs no context of its own. Nothing behind it can be blurred there, so this glass is darker than the page's. The pause button is a part of the kit on the page. All sizes are in `src/game/core/hud-panels.ts`, in CSS pixels at the device's own draw size, and all places come from `src/game/core/hud-layout.ts`, for the canvas and for the buttons over it.

### The shared maker

`P/thumbnail.ts` becomes a general maker: a design or live pose, a size, a scale, a centre and zoom, drawn into a 2D canvas the caller owns. Users: choosers, portrait, editor canvas, part icons.
- Framing of a tank card (decisions 270 and 309): the tank's bubbles fill the box. When a gun would cross the edge, the tank is centred with its guns, and made smaller only as far as it must be to leave 1 px (`fitRequest`, on the real shape of each gun as it is turned). A tank that is whole anyway stays exactly as it was. It is measured on the still pose, once every gun is in, so a card has one framing: nothing is shown before, and a playing card keeps it. A gun's soft shadow may reach the edge. Part icons use the same function with 3 px of room, the shadow included.
- Order of work: the visible live picture (portrait or editor) first, then icons and cards in view, then the rest.
- Lost or failed maker: throw it away, make a new one, ask again, with growing pauses. Boxes keep their loader meanwhile. After 5 failures in a row nothing more is tried and the boxes stand without a loader, until a new occasion: a screen or window with pictures opened (also over one that is open), the page shown again, back online, or the game repaired. A failure while the game's own picture is being repaired does not count.
- Interrupted by a release (page hidden) is not a failure: the picture is asked again when the page is back.
- Released when the page hides, and 10 s after no screen needs it.
- A gun that fails 5 times does not hide a live tank (portrait, editor, its minimap): it is painted without that gun, its bubble alone, and the loader goes. As for a card, a wait of over 5 s for a gun is a failed try (a download that fails is retried for ever by the file loader, so it never answers). The gun is tried again on the same occasions, and the tank is drawn without it meanwhile. Each gun has its own tries: one still loading is not given up with one that failed. A gun that loads after it was given up is tried at once, and only the pictures that lack it are painted again. Known limit: a gun whose load failed for good (a file that cannot be read) is not loaded again before the next occasion. No ring, no old gun art. If the table of gun models itself cannot be read, no tank is drawn and the loader goes.

### Choosers: faster

Known: 339 and 499 ms for the two upgrade cards and 270 to 500 ms for list rows, in **software** drawing on a PC. There are no phone numbers and no split by phase, so **the cause of the wait must be measured first** [measure]: making the maker, shader compile, gun decode and upload, draw, read back, PNG encoding.

Do these, they follow from the code:
1. Files are already in memory (section 1): no download wait.
2. Make the maker when a screen with tank pictures opens, and keep it while that screen is open.
3. Nothing is drawn ahead: no maker, gun or picture is made for coming cards while the run is played. Making them then can stutter the game, and loader boxes in the menu beat a stutter. A visible card starts as soon as the menu opens.
4. Do not turn a card picture into a PNG address: put the pixels straight into the card's canvas.
5. Poll guns per frame and upload several small ones per turn when no game is running behind.

Target: upgrade cards ready when the menu opens; list rows within 100 ms each on Ian's iPhone [value, to confirm by measuring].
Not proposed: storing pictures on the device. It needs its own storage design; look at it only if the target is missed.

**Until a picture is ready**: an empty box of the same size with a small loader, no drawn tank. The loader appears after 150 ms [value] so fast pictures do not flash. Reduced motion: a still loader. The card can be picked at once.

All users of `TankPreview` follow this change: upgrade panel, tank code dialog, version picker, workshop cards and pages, moderation.

### Portrait ("My tank")

`C/tank-portrait.tsx` draws the live tank with the shared maker: current pose, damage and hidden parts from `poses`, no own `Application`. It is whole in the room it is given (decision 310): it points to the right as on its card, at most 3 times its size [value], made smaller by `fitRequest` as far as its bubbles, guns and shield need, measured once when it opens so that moving limbs do not change its size.

### Editor canvas and part icons

- The editor's background is the photoreal sand, without coral, if that is possible (290).
- `C/editor/editor-canvas.tsx` keeps its three layers in one 2D canvas: backdrop, **photoreal tank**, then rings, outlines, selection and marquee on top.
- Only the drawing changes. Hit tests, reach and selection keep using `tankShapes`, so editing behaves the same.
- While dragging or zooming: draw at most once per frame, and at a lower scale if a draw takes over 12 ms [value]; sharp again on release.
- `C/editor/part-icon.tsx`: photoreal still per part, cached by part and pixel ratio, same loader box. Light, normal and dark bubble parts look the same; only the name tells them apart (291).
- All 75 weapons have a gun model [read, by comparing the ID lists].
- **Check first**: copy the maker's canvas straight into the 2D canvas. Film light can be brighter than its opacity; the choosers correct that pixel by pixel (`straightPixels`), which is too slow for a live canvas. If the direct copy shows pale edges, draw the backdrop colour inside the maker for the editor and portrait.
- The editor minimap (`editor-minimap.tsx`) stays a map: ring, view frame and jump on click. Its tank is the photoreal picture from the same maker, twice as opaque so it reads at a few pixels, painted at most 5 times a second during a drag, and only once the parts settle where a map paint takes over 12 ms (it would hold the drag up).

---

## 6. Inside photoreal (286, 287)

| Topic | Change |
| --- | --- |
| Route A (baked sprite tanks) | delete `P/film-route.ts`, the sprite film, sprite guns, `film=` and `guns=`, `guns.webp`, `guns.json`. **Keep** `bubbles.webp/json`: the gun collars use it. Update `P/files.json` |
| Gold ring | not drawn while a gun loads. The bubble shows without a gun for that moment |
| Guns earlier | files are in memory, so only decode and upload remain. Prepare guns of the current field and all fields next to it, one upload per frame. `fieldWeapons` (`P/index.ts`) covers only the current field and a running crossing at the base |
| Too many shots | over 512 bodies (`P/shot-pack.ts`) or 1024 special pieces (`P/special-pack.ts`): raise the limit; beyond it, skip the extra shot's picture and warn once. Never the drop look, never a crash |
| Shot layer fails | counts as a failed attach (section 4) |
| Journey shader fails | stays as it is: a plain slide, already photoreal |

**Infected and sticky tanks (307).** The film's colours say it: green while infected, amber while sticky, infected over sticky. The middle of each bubble stays clear and its outermost line keeps the side's colour. `P/status-mark.ts` picks colour, strength and time for one tank; `P/film-shader-source.ts` (`statusColour`) draws it in the film's own draw call, on body bubbles only. A healthy tank costs one branch.

- It fades in and out over 10 steps of the rules (0.2 s). Fade and flow count `world.stats.frames`, not the tank's art age, which runs on in pause and menus: paused, in the upgrade menu or in a collapse they stand still. A second sticky hit during the fade out rises from where it is. After a repair an older status is simply there.
- The colours flow with those steps. Reduced motion and Efficiency Mode keep the colours and stop the flow.
- The game's own boss shows no amber: a sticky shot does not slow it, though its count never runs out (`simulation/world.ts`, `tickActor`). Its infection shows green.
- Cards, the portrait and the editor draw the healthy tank.
- Tests: `tests/status-mark.test.ts`, `e2e/status-colours.spec.ts`.

---

## 7. Test renderer (288)

**Built early, in PR 1** (the full loading made three CI slices run into their limit): the test build itself and its **start**. `R/look/index.ts` gives the start screen its device check, its file loading and whether it shows the reef and icon; `tools/test-look/index.ts` takes its place. **Built in PR 3**: the picture maker (`importPictureMaker`). **Built in step 10**: the game renderer (`importGameRenderer`, `tools/test-look/renderer.ts`).

**Which one a page gets in the test build** (hooks for an init script; they exist in the test build only):

| Part | Default | The other one |
| --- | --- | --- |
| Pictures | blue circles | `useRealPictures` (`window.__soaptankRealPictures`) |
| Game | blue circles | `useRealRenderer` (`window.__soaptankRealRenderer`): the photoreal game. With `{ unpainted: true }` the whole renderer runs but WebGL fills no triangle, so it is fast in any window: only for specs that read what it publishes (`data-hud-*`, `data-art-*`, the canvas size), never a pixel |
| Fixture page | photoreal | none |

**What it draws**: a flat background and one plain blue circle per bubble (tanks and XP bubbles), on a 2D canvas. No WebGL, no files, no animation of its own. Chooser, portrait and editor pictures are blue circles too. The HTML HUD is real. Not drawn: shots, effects, walls, the fields' lettering, and the HUD parts that live on the canvas (minimap, bars, health rings). So `data-hud-*` and `data-art-*` are not on its canvas; `data-test-look` is. `data-captions` and `data-avatar` on `.game-canvas` work as with the real one.

**How it stays out of players' reach**
- One entry point, `R/look/index.ts`, gives the game renderer, the picture maker, the device check and the file loader. The game imports them from there, only as `@/game/render/look`.
- `SOAPTANK_TEST_LOOK=1 next build` replaces that one module with `tools/test-look/index.ts` (webpack's `NormalModuleReplacementPlugin` in `next.config.ts`) and builds into `.next-test`.
- There is **no** address parameter, storage key or setting for it. In the normal build the code does not exist.
- `next.config.ts` stops with an error when the flag comes together with `BUILD_RELEASE`, `BUILD_PREVIEW_PR`, `BUILD_COMMIT` (any image) or `VERCEL`. The Dockerfile copies `.next`, never `.next-test`, and `.dockerignore` leaves `.next-test` out.
- `e2e/shipped/test-look-absent.spec.ts` searches the shipped build, all of `.next/standalone` included, for the marker text and fails when it finds it. Until step 10 it did not look at `.next/standalone/.next-test`, where Next copied a test build left in the checkout (`sw.js/route.ts` names that folder); `next.config.ts` now leaves it out.
- The fixture page is its own bundle (`tools/visual-fixtures.ts`, `Bun.build`), so webpack's swap does not reach it. Its fixtures draw with the real photoreal renderer (see "As built in step 12").

**Same surface as `GameRenderer`**: the interface `StageRenderer` (`R/picture-renderer.ts`), which both classes implement, so the two cannot drift apart. `draw` still empties `world.drainFx()`, as the real one does.

**Two test groups**

| Group | Build | Where in CI | Specs |
| --- | --- | --- | --- |
| `rules` (`bun run test:e2e`) | `.next-test` | the 18 slices | everything else |
| `shipped` (`bun run test:e2e:shipped`) | `.next`, real photoreal | the "Bot playthrough" job, so the job count stays the same | the list below; now there: items 1 to 4 (`first-start`, `load-progress`, `loading-states`, `loading-report`, `offline`), the start screen's pictures (`start-screen`) and one real update. Items 5 to 10 still run in the slices, on the real renderer |

**Must run in real photoreal** (folder `e2e/shipped/`, window 600x400: software drawing gives 1 to 2 frames a second at 1200x1000 and 13 to 31 at this size):
1. First start: bar, all files, run starts, run saves.
2. Second start from cache, and offline (`offline.spec.ts`).
3. A file that fails, then loads; a file cut short.
4. Cannot start (WebGL2 blocked): only Try again; after a failed retry also Report, and the same after a reload; form pre-filled.
5. Chooser release does not break the game: pick an upgrade, hide the page and return; and the idle release after 10 s (exists in `photoreal-switch.spec.ts` since `a68227da`; keep it, and add the idle case if it is missing).
6. Context lost and restored: playing and paused. Reef pixels compared before and after. Never repaired: the world stands still, one pop-up after 10 s, contexts do not grow, reload and Continue bring the run back.
7. Three failing draws: repaired, same run.
8. Upgrade cards, portrait, editor canvas and part icon show a photoreal picture; at most 2 contexts.
9. One crossing with the journey; one beam and one busy fight, with no page errors.
10. HUD drawn on the canvas (minimap, health rings).

Budget: this group under 8 minutes on a runner [value]. If it does not fit, trim the list with Ian's agreement; do not add a 20th job.

**The size of the test work** (counted at `34ba765c`):

| Group | Spec files | Tests | Time in CI run 51013235409 |
| --- | --- | --- | --- |
| Real game, drop or Classic look | 48 | 349 | 4323 s |
| Fixture page with `look=classic` | 59 | 88 | 425 s |
| Everything on an old look (overlap removed) | 103 of 178 | 420 of 1047 | 4501 of 8499 s |

- Rough text search: about 30 of the fixture specs and 16 of the real-game specs look at pixels. No spec compares stored screenshots. 29 of 378 unit test files mention a look, the drop code or the HUD skin.
- The switch reaches many specs through four helpers: `helpers/photoreal.ts`, `helpers/journey/app.ts`, `helpers/wide-window.ts`, `helpers/run-edit.ts`.
- The slices were cut again in `e138b4d2` (longest 625 s, limit 900 s). CI time won by the test renderer is **unknown until measured**: record slice times before and after, then cut again.

**As built in step 11**
- `data-art-density` is always empty in photoreal: the player's tank has no artwork pictures there. The bucket (`data-art-bucket`) and `data-art-extra` still work and are what the specs check.
- The minimap's glass paints exactly its rectangle. Classic had an outline 2.5 wide round it (`MAP_STROKE`).
- The photoreal layer wraps the draw calls of its context (`P/draw-counter.ts`) and puts back what it found when it is attached again: a spec that counts draws must patch `WebGL2RenderingContext.prototype` before the game starts.

**As built in step 12**
- The fixtures page is photoreal, and its server gives out `public/photoreal/`:
  - `tools/fixtures/fixture-renderer.ts` gives the game renderer. `settle(world)` waits for the first whole picture as the game does; a draw before it, or one that is not whole, throws.
  - `tools/fixtures/photoreal-tanks.ts` gives lone `TankView`s with the film, guns and domes.
  - `tools/fixtures/picture-pixels.ts` counts what something paints: the photoreal ground is opaque, so it is the difference from the same scene without it. `?reducedMotion=1&renderTime=1000` holds the scene still.
- **Deleted specs** in step 12: none. **Reduced checks**:

  | Spec | What went | Why |
  | --- | --- | --- |
  | `mounted-art` | the count of pink charge pixels | photoreal's charge (decisions 298 and 302) is checked instead: what differs from the same frame at rest is visible, grows, has the side's colour and is gone afterwards; both guns still stay put |
  | `part-motion` | part 4020 must change its picture | it stands still in photoreal (decision 299); its bubbles' circles are checked instead |
  | `part-motion`, `body-motion` | a weapon at half alpha keeps 0.5 of its paint, now 0.75 | gun and bubble are two layers; accepted (decision 300) |
  | `artwork` | the live guns' gold against orange | photoreal's guns carry the side's colour, which is checked instead |
  | `pickup-ownership` | the picture object of a removed pickup is destroyed and made again | photoreal pools its sprites; order, presence and history are checked |
  | `pause-backdrop` | the held-picture check no longer covers the panel's own pixels | the browser's blur differs between screenshots |
  | `damage` | the damaged player equals the full enemy | the sides have different colours; each is compared with itself |

- **The Massive Cannon's charge** (decisions 298 and 302, "Boiling muzzle"): `cannon-charge-pack.ts` and `cannon-charge-layer.ts`. The barrel's three rings heat up and bubbles boil out of the muzzle until the shot blows them apart. All charging cannons share one instanced draw call (at most 37 small quads each, 48 cannons), read from the circles the gun is drawn from, so it turns, fades and goes with the part. It follows the pending shot through a small record on the gun (`simulation/shot-charges.ts`, drawing only, not saved), which moves only on steps that can fire the shot: a paused game, an open menu or a repair hold stands still, and the burst comes with the shot. The pending shot's own clock also runs while paused and wraps there, so after a pause the shot may come sooner or later than before it, which stays so (decision 306); the boil never shrinks meanwhile. Reduced motion and Efficiency Mode hold the boil still, and reduced motion also leaves out the blowing apart. Cards and editor pictures show the gun at rest.
- **Faults found in photoreal and fixed**: the Massive Cannon (3008) jumped 26 or 46 px forward in about half of its charges, and the Sapper Drone (4012) could jump as well, because their art adds or takes away bubbles and the gun sat on the biggest one; now it stays on the part's own bubble. A flak was still painted after its fuse; a gun's collar stayed when its tank had phased out; the film's time did not follow the render clock.
- **Not a fault**: the ally mine is always visible, where the old looks let it blink (decision 301). It goes off in either half of the blink.

**As built in steps 13 and 14**
- The `Look` type, the setting and every `look=` are gone. A fixture's address is read by `tools/fixtures/query.ts`.
- Deleted specs: `field-disc`, `settings-look` (`settings-reduced-motion` takes its place), `under-avatar-paint`, and with the orb menu `menu-look` and `menu-pointer` (`foam-menu` checks the keyboard and the focus ring). Deleted unit tests: `beam-view`, `look-compare` and `menu-hit`.
- The walk over a part's bubbles (`TankView`, `SymbolView.walkBubbles`) and the part art stay: the film gets the gun's bubble from them (`gunBubble` in `R/tank-shapes.ts`, `FILM_OWN`).
- The menu overhaul (decisions 292 to 297) replaces the glass panels and HUD. `hud-glass` changes again when its screens arrive.

---

## 8. Saved `look` field (276)

Done. No field is new.

- `validateSettings` (`core/profile-validation.ts`) does not read `look`. It copies known fields only, so an old value is ignored and gone at the next save. Profile version stays 13: a version 14 would make an older build refuse the profile after a rollback.
- Upgrade step 12 to 13 (`profile-upgrade.ts`) stays. Imported profile files with `look` still load.
- The two `sessionStorage` keys: `soaptank.photoreal = '0'` and `soaptank.photoreal.failed` are ignored and removed (`services/photoreal-store.ts`).
- No notice to Classic players.
- The server holds no look setting [read].
- Tests: `tests/profile-storage.test.ts`.

---

## 9. Deleting the old looks (275)

### Deleted

| What | Where it was | Note |
| --- | --- | --- |
| Look type, setting, default | `core/types.ts`, `core/constants.ts`, `core/profile-validation.ts` | section 8 |
| Look row in both settings screens | `core/settings-screen.ts` | the main menu's page with rows of its own is gone (decision 304: `C/settings-screen.tsx`). In pause only Reduced motion moves (50 px up), because both volume sliders must stay clear of the tank (`e2e/settings-screen.spec.ts`) |
| Failed mark, `off` mode, `?photoreal=0` | `core/photoreal-switch.ts`, `services/photoreal-store.ts` | the modes are `auto` and `test`. `test` (`?photoreal=1`: readout, depth) stays for developers |
| `stage.look`, `html[data-look]` | `C/game-shell.tsx`, `services/stage-runtime.ts`, `globals.css` | |
| Fallback switch-over | `disablePhotoreal` and its callers in `R/pixi-renderer.ts` | repair takes its place (step 5) |
| Classic shots and pickups | `R/pixi-renderer.ts`, `R/projectile-view.ts` | |
| Drop shots | `R/dewdrop-shot-view.ts` | |
| Drop beam and its splash | `R/beam-view.ts`, `R/fx/beam-splash.ts` | photoreal draws both beam kinds itself (`P/shots-map.ts`). The textures that hit effects shared with `beam-splash.ts` are in `R/fx/bake.ts` |
| Flat arena | `R/field-disc.ts`, `R/field-gates.ts` | |
| Flat bubble under the avatar | `R/field-under-avatar-view.ts` | the `avatarShown` flag for phones stays |
| Drop tank sprites and flat shield | `R/tank-view.ts` | |
| Gold ring set | `R/dewdrop-weapon.ts` | only the deleted tank sprites used it |
| Old portrait, drawn part icon, mini-map dots | `R/old-portrait.ts`, the editor | |
| Drawn chooser pictures, `paintShapes` | the `TankCardRenderer` and `PictureCache` classes in `C/tank-card-renderer.ts`, the old branches of `C/tank-preview.tsx` | |
| The menu of round orbs | `C/main-menu.tsx`, its styles, fixture and tests | the foam menu (`C/foam-menu.tsx`, decision 293) is the home |
| Classic background gradient and its data | `R/main-background-view.ts`, `src/game/data/main-background.json` | the water stays |
| Look comparison tool | `tools/look-compare.ts`, its test and `look:compare` in `package.json` | |
| Fixtures of the drop look | `field-disc`, `under-avatar-paint`, `heavy-shot`, `projectiles`, `hit-effect`, `dewdrop-tanks`, `dewdrop-atlas` | `perf-tanks` and `bench:tanks` measure the photoreal tank views only |

### Changed

| Where | Change |
| --- | --- |
| `R/pixi-renderer.ts` | the layer attaches and detaches as one step (`attachLayer`, `detachLayer`); no look branches |
| `C/game-viewport.tsx` | no `photorealWanted`; hold, repair and "cannot start" states |
| `C/game-shell.tsx` | the HUD waits for the first picture |
| `R/tank-view.ts`, `R/symbol-view.ts` | the bubble walk stays; the mode without bubbles is gone |
| `R/hud-skin.ts`, `hud-view.ts`, `minimap-view.ts`, `tactical-hud-view.ts` | the skin is always there |
| `R/combat-effects-view.ts`, `R/fx/fx-system.ts` | no look argument |
| `src/app/globals.css` | the glass rules are the normal rules |
| `tools/bench-tanks.ts`, `tools/fixtures/` | no look choice |
| `tools/tank-design` | photoreal by default since 2026-12-26 (user), with the game's own picture maker in headless Chromium; the flat drawing is behind `--flat` and in `tank:fit`. `--look` and `--light` are gone |

### Kept: looks old, but is still used

| Code | Who uses it |
| --- | --- |
| `R/dewdrop-atlas.ts`, `dewdrop-palette.ts` | `P/film-atlas.ts` (size classes), hit effects, HUD colours |
| `R/dewdrop-tank.ts` | the colours, the size class and the matrix maths |
| `R/dewdrop-drops.ts`, `R/dewdrop-sprites.ts` | the XP bubble's drop, with the photoreal glow added |
| `R/dewdrop-shots.ts` | the art radius of shots and pickups (`P/shot-pack.ts`, the renderer) |
| `R/fx/*` | hit, degrade, pop and heavy-burst effects run in photoreal too |
| `R/water-background.ts` | the menu background |
| `R/tank-shapes.ts` | hit tests, photoreal pictures, asset pack, world poses |
| From `tank-card-renderer.ts`: `cardKey`, card clock | `C/photoreal-pictures.ts`, `C/tank-preview.tsx`, editor animation |
| `AssetPack`, `art-buckets.ts`, `art-textures.ts`, `symbol-view.ts`, `glow-filter.ts`, `color-filter.ts` | parts that are not bubbles, and the bubble walk itself. Some may turn out unused later [inferred]; do not delete in this job |
| Minimap, HUD, tactical HUD, edit slider, captions | same views in every look |
| Feedback screenshot | `renderer.present()` reads the game canvas |
| Test hooks `__soaptankPhotoreal`, `data-art-*`, `data-hud-*` | browser specs |

### Every old way out of photoreal

Each of these ends in photoreal, a loader or the loading screen. All 22 are checked in the code after step 14.

| # | Trigger at the base | Goes to |
| --- | --- | --- |
| 1 | No WebGL2 | "cannot start" (2a) |
| 2 | Photoreal code does not load, or takes over 8 s | when the game opens: retried (1); at a run's start: quick tries, then "cannot start" (5); no time limit (2a) |
| 3 | Attach throws at the start | quick tries, then "cannot start" (2a, 5) |
| 4 | Reef, arena film or atlas fails to load | loader retries the download (1); a picture that still fails in the renderer is repaired (5) |
| 5 | Not ready within 8 s | no limit (2a) |
| 6 | The wait itself throws | as 3 |
| 7 | 3 failed draws in a row | repair (5) |
| 8 | Lost context, also when it never comes back | repair (5) |
| 9 | Player picks Classic | gone (13) |
| 10 | Tab marked as failed | gone (5, 13) |
| 11 | Film shader does not compile | "cannot start" (2a, 6) |
| 12 | Shot layer cannot be made | failed attach (6) |
| 13 | Too many shots | skip the extra picture (6) |
| 14 | Gun still loading or failed | no ring (6); portrait and editor after 5 failed tries: the tank without that gun, no loader, until a new occasion (row 18) |
| 15 | Journey shader fails | plain slide, stays |
| 16 | Reef or film not ready at draw time | stays behind the hidden canvas or frozen picture (5) |
| 17 | Chooser picture not made yet | loader box (7) |
| 18 | One picture takes over 5 s, or its gun fails | retry (7); after 5 tries until a new occasion: a card or icon is an empty box, the portrait and editor show the tank without the gun that failed |
| 19 | Picture maker cannot start | retry (7); after 5 tries no loader until a new occasion: a card or icon is an empty box, the editor has no tank, the portrait keeps its last picture of this tank or none |
| 20 | Picture context lost | new maker (7) |
| 21 | `?photoreal=0` or stored `'0'` | gone (13) |
| 22 | Pixi cannot start at all | "cannot start" (2a) |

### What is lost on purpose

Playing with only WebGL1; a light start without the download; Classic as a way out for slow phones. Efficiency Mode stays and works in photoreal (no wobble or ripples, still water light, smaller reef), but nobody measured whether that is enough on a weak phone [measure].

---

## 10. Build steps

Every step: `bun run check`, `bun run format`, only the affected browser specs locally with one worker and software GL. Never the whole browser suite, never `PHOTOREAL_GPU=1` (it crashed the development machine). Visual steps deliver before/after pictures. Deliver as `docs/delivery.md` says and remove build output from the worktree.

### PR 1: Loading

| Step | Files | Needs | Tests | Done when |
| --- | --- | --- | --- | --- |
| **1. File loader** | `services/photoreal-files.ts`, `P/files.json`, `tools/photoreal-files.ts`; `P/assets.ts`, `reef.ts`, `film-atlas.ts`, `gun-cache.ts`, `gun-live.ts`; `app/sw.js/*` | PR #455 | unit: order of sources, progress, short file, retry, full storage, list up to date, worker keeps the shared cache; `offline.spec.ts`, `update-notice.spec.ts` | second start makes no `/photoreal/` request; a new build fetches only changed files |
| **2a. Loading states** (in the current start-screen style) | new `C/loading-screen.tsx`; `C/asset-gate.tsx`, `C/game-shell.tsx` (`startProfile` keeps the artwork), device check in `P/`, helper `enterRunFromLanding` | 1 | unit: state table, retry mark (reload, other attempt, success, no storage); browser: slow, offline, failing, no WebGL2 | loading starts without a tap; Play appears when all is in; the bar never moves in "cannot start"; Report only after one failed retry |
| **2b. Loading screen look** | `C/loading-screen.tsx`, `globals.css`, `tools/loading-reef.ts`, `tools/app-icons.ts`, `public/loading/`, `src/app/layout.tsx` (preload), `src/app/startup/*`, `startup-images.ts`, `manifest.ts`, `sw.js/route.ts` | 2a | browser: small reef with the network blocked after the page; upright and wide | every state uses the values of decisions 278 and 289; reef and icon show without JavaScript; sizes within section 2 |
| **3. Report button and privacy text** | `C/loading-screen.tsx`, `C/feedback-dialog.tsx`, `C/game-shell.tsx`, `core/feedback-details.ts`, `core/feedback-form.ts`, `C/legal-text.ts` | 2a | unit: exact fields sent, nothing else; error text unchanged but cut to length; legal text; browser with a faked feedback service | form opens pre-filled without a profile; "Show everything" equals the details that are sent; nothing is sent before Send; the privacy text and the list name the chip and say that error text is sent as it is |

### PR 2: Repair

| Step | Files | Needs | Tests | Done when |
| --- | --- | --- | --- | --- |
| **4. Re-attach and black reef** | `R/pixi-renderer.ts` (attach and detach as one function), `P/index.ts`, `P/reef.ts`, `P/gun-live.ts`, `R/held-picture.ts` | 1 | unit: attach twice, order of layers; browser: loss while playing and paused | reef matches before and after; the cause is written in the PR |
| **5. Repair steps and frozen picture** | new `R/repair.ts` (pure decision logic), `C/game-viewport.tsx`, `R/pixi-renderer.ts`, `P/first-frame.ts`, `P/startup-guard.ts`, `services/run-saves.ts` | 2a, 4 | unit: every trigger, the whole pace, hidden tab, tap, 100 failed tries without leftovers, save at the start of a hold; browser: no restore, 3 failing draws, reload and Continue | same run goes on; world frames stand still during repair; repair never ends by itself; no drop look on any failure path; copy cost measured |
| **5b. Crash pop-up and report** | new `C/crash-host.tsx`, `services/crash.ts`; `(frame)/layout.tsx`, `C/main-stage.tsx`, `services/stage-runtime.ts`, `C/game-viewport.tsx`, `C/game-shell.tsx`, `C/tank-preview.tsx`, `services/error-capture.ts`, `services/run-saves.ts`, the feedback files of step 3 | 3, 5 | unit: three triggers and all non-triggers, once per crash, fields and size limit, no save after a broken step; browser: forced step error, forced page error, failing repair, repair that succeeds with the form open, broken chooser, failed request | one pop-up per real crash and none for the others; a text being written survives a repair; the run does not move until Continue; reload and Continue work after each kind; pop-up and form match section 4b; pictures of every state go to Ian |
| **6. Inside photoreal** | section 6 | 5 | unit: overflow, no ring, neighbour guns; existing gun and shot tests | triggers 11 to 14 of section 9 end in photoreal, repair or "cannot start" |

### PR 3: Pictures

Built before PR 2 (steps 7 to 9, then 4 to 6). Step 7 needed only one piece of step 6: the picture maker never draws the gold ring or the old gun art, so it waits for its guns and retries a failed one (`GunLive.status`). The rest of step 6 is unchanged.

| Step | Files | Needs | Tests | Done when |
| --- | --- | --- | --- | --- |
| **7. Shared maker and choosers** | `P/thumbnail.ts`, `C/photoreal-pictures*.ts`, `C/tank-preview.tsx` | 1 | unit: queue order, retry, release; browser: loader box, no drawn picture | phase timings before and after are in the PR; at most 2 contexts |
| **8. Portrait** | `C/tank-portrait.tsx` | 7 | browser: damage visible, no third context | no `new Application` left in `C/` |
| **9. Editor canvas and icons** | `C/editor/editor-canvas.tsx`, `part-icon.tsx` | 7 | existing editor specs unchanged in behaviour; drag timing | pictures approved by Ian |

### PR 4: Tests

| Step | Files | Needs | Tests | Done when |
| --- | --- | --- | --- | --- |
| **10. Test build** (the build, its start, the two groups and the marker check came in PR 1, the picture maker in PR 3; this step adds the renderer, opt-in) | `R/look/index.ts`, `R/picture-renderer.ts`, `tools/test-look/`, `C/game-viewport.tsx`, `next.config.ts`, `e2e/helpers/photoreal.ts` | 5, 9 | unit: refuses release and preview, `test-look-renderer.test.ts`; browser: `test-look.spec.ts`, the first test of `continue-run.spec.ts`; marker check on the shipped build | both groups run in CI, 19 jobs |
| **11. Real-game specs** | about 48 spec files, `e2e/helpers/*`, `e2e/shipped/`, `tools/test-look/index.ts` | 10 | CI | the test renderer is the default of the test build; `useDropLook` and `useClassicLook` are gone; the two skipped tests of #457 are back or replaced |
| **12. Fixture specs** (two coder runs: with and without pixel checks) | about 59 spec files, `tools/fixtures/*`, `visual-fixtures.ts` | 10 | CI | no `look=` left; deleted specs are listed |

### PR 5: Old looks out (last)

Built. The slice times of step 15 are not measured on a runner yet.

| Step | Files | Needs | Tests | Done when |
| --- | --- | --- | --- | --- |
| **13. Setting and field** | section 8; `core/settings-screen.ts`, `stage-runtime.ts`, `globals.css`, `hud-skin.ts`, `main-background-view.ts` | 11, 12 | profile unit tests; settings specs | settings before/after picture; no `data-look` |
| **14. Delete Classic, then drop** (two coder runs, in this order) | section 9 | 13 | `bun run check` | a search finds no `Look` type, `beam-view`, `dewdrop-shot-view`, `field-disc`, `disablePhotoreal` |
| **15. Close** | docs (section 11), slice weights | 14 | CI | slowest slice under 12 min [value]; docs match the code |

Side by side: 2b and 3 after 2a, one after the other where they share `loading-screen.tsx`. 4 can start with 2a. 5b and 6 after 5, one after the other. 8 and 9 after 7. 11 and 12 after 10. The rest goes in order; steps 4 to 6 share files.

**Why 5 PRs, not one**: each has its own question for the reviewer, and PR 1 to 3 can be tried on the iPhone while the old looks are still there. One PR would touch over 150 files, and a recovery fault would hide between deletions.
**No release between PR 2 and PR 5** is preferred: in between, Classic players download the photoreal files without using them.

**Ian's iPhone check** after PR 2, PR 3 and PR 5: first start on mobile data, second start in flight mode, leave the app for a minute and return (playing, paused, upgrade menu open), 15 minutes of play, choosers, editor.

---

## 11. Documents

### `docs/decisions.md`

Done. Decisions 275 to 291 and 298 to 306 are in, and the older rows are marked:

| Decision | Mark |
| --- | --- |
| 147, 172, 222, 267, 268 | replaced by 275 (172: the Look wording) |
| 153, 171, 223 | no longer apply (default look, one-time move, hidden switch) |
| 169 | the Look row is gone; the Reduced motion row stays |
| 237 | added to by 284: always photoreal, and no old picture while waiting |
| 250, and the sprite part of 201 | in part: no baked-sprite fallback (286) |
| 3 | in part: report button also on the loading screen and in the crash pop-up |
| 161, 164, 165, 173 | no longer apply: that drop art is gone, and nothing stands in for a loading gun (287) |
| 168 | the drop and its trail are gone; the end effect stays |
| 142, 143 | in part: the XP bubbles, the hit effects and the menu's bubbles are still Dewdrop; the glass-capsule menu and HUD stay until 294 is built |
| 270 | refined by 309: a tank whose gun would cross the edge of its card is a little smaller |
| Unchanged | 89 and 130 (consent, files left out), 132 and 133 (error text cut, not cleaned), 170 (reduced motion), 200 (20 MB), 247, 269, 272, 274 |

### Other

Done.

| File | What changed |
| --- | --- |
| `docs/photoreal-test-spec.md` | section 12 (look switch, fallback) and section 3 (route A) are short notes |
| `docs/art-direction-plan.md` | the look choice has ended |
| `docs/architecture.md` | offline, start screen, renderer, picture maker |
| `docs/feedback-plan.md`, `docs/feedback.md` | entry points, `loading` and `crash` groups, "Show everything" |
| `docs/delivery.md` | two builds, slice weights |
| `docs/deployment.md` | the test build is never deployed |
| `docs/open-questions.md` | no change: it holds no open item |
| `C/legal-text.ts` | the text in section 4b (step 3). "On your device" does not name the stored game files |

---

## 12. Open for Ian

Nothing. No server or database change is asked for anywhere in this spec.

## 13. Verified and not verified

| Verified in source | Not verified |
| --- | --- |
| Pixi 8.22.0: `destroy(true)` on a renderer empties shared pools; other renderer teardowns are safe | cause of the black reef parts |
| start screen, worker, feedback form and server behaviour | anything on a real iPhone: speed, memory, storage clearing |
| file sizes and count, gun list complete | which phase makes chooser pictures slow |
| CI layout and 19 jobs | CI time won by the test renderer |
| the portrait has its own context | a new renderer on a living `World` (step 5 must prove it) |
| nothing catches loop or page errors at the base; report limits; when a run can be saved | what the player sees at the base after a page error |
