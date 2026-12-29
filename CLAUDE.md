# CLAUDE.md

# General Rule

1. Think Before Coding
Don't assume. Don't hide confusion. Surface tradeoffs.

LLMs often pick an interpretation silently and run with it. This principle forces explicit reasoning:

State assumptions explicitly — If uncertain, ask rather than guess
Present multiple interpretations — Don't pick silently when ambiguity exists
Push back when warranted — If a simpler approach exists, say so
Stop when confused — Name what's unclear and ask for clarification
2. Simplicity First
Minimum code that solves the problem. Nothing speculative.

Combat the tendency toward overengineering:

No features beyond what was asked
No abstractions for single-use code
No "flexibility" or "configurability" that wasn't requested
No error handling for impossible scenarios
If 200 lines could be 50, rewrite it
The test: Would a senior engineer say this is overcomplicated? If yes, simplify.

3. Surgical Changes
Touch only what you must. Clean up only your own mess.

When editing existing code:

Don't "improve" adjacent code, comments, or formatting
Don't refactor things that aren't broken
Match existing style, even if you'd do it differently
If you notice unrelated dead code, mention it — don't delete it
When your changes create orphans:

Remove imports/variables/functions that YOUR changes made unused
Don't remove pre-existing dead code unless asked
The test: Every changed line should trace directly to the user's request.

4. Goal-Driven Execution
Define success criteria. Loop until verified.

Transform imperative tasks into verifiable goals:

Instead of...	Transform to...
"Add validation"	"Write tests for invalid inputs, then make them pass"
"Fix the bug"	"Write a test that reproduces it, then make it pass"
"Refactor X"	"Ensure tests pass before and after"
For multi-step tasks, state a brief plan:

1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
Strong success criteria let the LLM loop independently. Weak criteria ("make it work") require constant clarification.







## Repo Summary

- This app's name is "めぐる君".
- This repository is a small client-side React + TypeScript + Vite app for hospital infection-control rounds.
- The app has no backend, API, auth, or database.
- The current flow is:
  1. Enter inspector name and optional ward name
  2. Rate checklist items by category
  3. Add photos either to a checklist item or as a general photo
  4. Write an overall evaluation
  5. Preview and export/share a `.docx` report
- GA4 usage statistics are kept in a Claude Artifact named "めぐる君 利用状況", not in this repository. Its URL is intentionally not recorded here because this repository is public and the link is shared only with core users; open it from the Artifact list instead. The numbers there are hardcoded and refreshed by hand.
- GA4 analysis results are not public. Keep them in the private management repository, and do not commit them or write them in this repository's issues and PRs.

## Planning Policy
- When asked for a plan, do not read the whole repository.
- Start with a shallow scan only:
  - `package.json`
  - `src/App.tsx`
  - `src/types.ts`
  - `src/checklistData.ts`
  - `src/components/MainScreen.tsx`
- Then inspect only the files directly related to the task.
- Prefer a short tentative plan with assumptions over exhaustive reading.
- Expand investigation only after identifying the likely files to change.

## Source Of Truth
- Treat current implementation in `src/` as the primary source of truth.
- Treat `src/checklistData.ts` as the canonical checklist definition.
- Treat `README.md` as helpful but potentially stale.
- Treat `docs/` as supporting context only; do not assume it matches the current implementation.
- If `README.md` or `docs/` conflicts with `src/`, trust `src/`.

## Important Current Behaviors
- Checklist results are initialized from `CHECKLIST_CATEGORIES` at round start.
- Each checklist item stores a rating plus zero or more linked photos.
- The app also supports general photos that are not linked to a checklist item.
- The overall evaluation is a free-text summary.
- Report export is currently `.docx`, not PDF.
- Theme selection uses `localStorage`.
- Round data itself is held in React state. A real round changed since it was opened or saved is also kept as one draft in IndexedDB (`icn-round-draft`) and offered on the next launch; saved rounds keep their records in `localStorage` and their photo images in IndexedDB (`icn-round-saved`; in the record itself where IndexedDB cannot be opened, and for rounds saved up to 1.21.0).

## File Structure
One line per file describing its role. When a PR adds, removes, or renames a file listed here, update this section in the same PR.

```text
src/
  main.tsx                 Entry point; initializes analytics and mounts App
  App.tsx                  Shows the screen useRoundFlow picks (start / saved-rounds / round in progress) with its props, including the unfinished round's dialog; the "what's new" from useWhatsNew; wraps ThemeProvider / IconProvider
  types.ts                 Shared types: Rating, checklist definitions, Photo, RoundData, SavedRound, RoundExport
  checklistData.ts         Built-in default checklist (CHECKLIST_CATEGORIES) and item lookup helpers
  checklistImport.ts       Parses user checklists from CSV / .xlsx; file type by extension, the name from a sent CSV's name row, default name, SavedChecklist building; ChecklistImportError tells every import failure apart in one place (no_rows / not_xlsx / old_or_locked / unreadable, .xlsx by its first bytes before the reader) with the Japanese message shown; checklistImportFailureReason: the reason checklist_import_error sends (the failure, or other)
  checklistExport.ts       checklistToCsv: a checklist as the CSV sent to another device (BOM, name row, header, one row per item); checklistFileName (ASCII only)
  checklistSend.ts         sendChecklist: the CSV file to the OS share sheet without an await (download when sharing is unavailable or fails other than a cancel), checklist_send event with the method only
  checklistEditor.ts       Editor draft model and conversion of a draft into a new checklist (validation, item IDs)
  localId.ts               newLocalId: local ID for photos and imported checklists (random + time, base 36)
  idb.ts                   IndexedDB helpers independent of any database: DbResult, openDb (name, version, upgrade, injectable factory), readwrite write and single-request read; withDb: opens with a timeout (3 s by default; a connection opening later is closed), runs one operation and closes the connection whatever the outcome; never throw themselves (withDb passes on a throw / reject from the work it is given)
  checklistStorage.ts      localStorage I/O: checklist library, active checklist ID, saved rounds (the list, or one by id, which throws when the list cannot be read), the ids of saved rounds whose images are left over (unreadable values read as none, a failed write ignored)
  roundDirty.ts            Unsaved-change detection via round snapshots
  sampleRound.ts           Pure builder of the sample round (built-in checklist, fixed ratings / evaluation, sample participant and ward, due DEFAULT_DUE_DAYS after its date) and the bundled sample photo definitions
  samplePhotos.ts          Fetches the bundled sample photos (public/sample/) as data URLs with a timeout; a photo that fails is left out
  improvementDefaults.ts   localStorage (icn-round:improvement-defaults) of the section 4 settings new rounds start with (left out or not, the ICT's request, the due days 1-365 or null for none, 7 when not remembered, the confirmation columns on or off; never the due date itself): read (unreadable values count as not remembered), remember one (back at its default it is dropped; a failed write ignored), withImprovementDefaults, parseDueDays (the days field's text)
  roundUsage.ts            localStorage mark that a real round was saved or exported on this device, and whether the start screen features the sample
  roundDraft.ts            RoundDraft (the round in progress kept on this device) and its stored form: toStoredDraft splits the photo images off, attachImages puts them back (both through roundImages), parseStoredDraft shape check (null when malformed)
  roundImages.ts          stripImages / attachRoundImages: splits a round's photo images off its data (every dataUrl '') and puts them back (a photo without an image is left out, an empty dataUrl counts as no image, other images ignored); pure
  roundDraftDb.ts          IndexedDB (icn-round-draft) store of the draft: one record and the photo images; opened and closed per operation through idb's withDb; writeDraft adds only new images and deletes removed ones in one transaction; never throws, returns DbResult
  savedRoundDb.ts          IndexedDB (icn-round-saved) store of the photo images of saved rounds, keyed by [round id, photo id] with a round id index: add only the images not stored yet (empty ones skipped) in one transaction, delete those not kept or all of a round, read a round's images, whether the database opens; opened and closed per operation through idb's withDb; never throws, returns DbResult
  savedRoundStore.ts       Saved rounds as the record in localStorage plus the photo images in savedRoundDb. loadSavedRoundData: the round's data with its images, the ones in the record and those in savedRoundDb put back together (the record wins; IndexedDB not opened when every photo carries its image; a photo whose image is in neither left out; null when the images cannot be read). saveSavedRound: images first, then the record without them, then the unused images deleted; the record keeps its images where IndexedDB cannot be opened; rejects with the original error, deleting the images added when the record cannot be written. deleteSavedRoundImages and retryImageLeftovers: deletes a round's images, remembering its id before the delete and forgetting it once done, and retries the remembered ids where IndexedDB opens (an id stored again is dropped without deleting; nothing is deleted while the saved round list cannot be read). Saves, deletes and retries run one after another in one queue
  roundData.ts             Pure round updates (start, rating, photos, evaluation, section 4 due date (the same date returns the round itself) / hidden / ICT request with IMPROVEMENT_REQUESTS / confirmation columns, participant name), reportHasConfirm (whether the report carries the confirmation columns; shared by the .docx and the preview), parseStartDate (the round's date from its start time), Photo and SavedRound building, the save-error reason (quota / other), the save-error message and the round's save-failure guidance (export the report before closing)
  photoImage.ts            Photo file size limit, scaled size, and canvas shrinking with the EXIF orientation applied (compressImage)
  photoAge.ts              photoAgeBucket: rounds a picked file's age (lastModified vs now) into the analytics bucket under_1m / 1m_10m / over_10m
  localDate.ts             Device-local YYYY-MM-DD date for report file names and share text; localDateAfterDays and daysUntilDate (counted on the calendar, not shifted by the device's zone); formatDueDate (YYYY-MM-DD to 12月26日, null when not a real date)
  whatsNew.ts              Picks unseen releases from public/updates/releases.json and persists the last seen version
  docx.ts                  Builds the report .docx from per-section builders (cover, checklist table after the A / B / C / 未 legend (RATING_LEGEND, also used by the preview and the merge page; ratingText: 未 for unchecked, — for no rating, shared the same way) with the dated rating heading and blank confirm column when reportHasConfirm, photos, evaluation, improvement plan box, section 5 when reportHasConfirm), the report title (marked for the sample) and shared docx helpers
  docxConfirm.ts           Section 5 (改善策および確認) table of the report .docx: CONFIRM_TABLE_HEADINGS, CONFIRM_ROWS (shared with the preview) and buildConfirmTable (heading row repeated per page, 5 empty rows at least 1.5 cm high)
  roundExportDocx.ts       Embeds / extracts round data (RoundExport) in the report .docx through customXmlPart under its own namespace
  customXmlPart.ts         embedCustomXml / extractCustomXml: writes / reads a string as a customXml part of a .docx (itemProps, rels, content types, CDATA), told apart by namespace
  themes.ts                Theme definitions (warm / minimal / medical) and localStorage persistence
  ThemeContext.tsx         React context providing the current theme
  icons.ts                 App icon definitions (ran / meguru) and localStorage persistence
  IconContext.tsx          React context providing the current icon
  analytics.ts             GA4 initialization on the production host only (shouldLoadAnalytics) and trackEvent (never sends round input data)
  appShare.ts              App introduction: wording in one place, fixed production About URL with UTM per destination, mail / LINE / X / share sheet data
  feedback.ts              Inquiry form URL pre-filled with the app version and the device (detectDevice from User-Agent and touch points); never round data
  usePwaInstall.ts         Hook detecting PWA install availability (prompt / iOS manual)
  useInstallBanner.ts      Hook for the install banner: prompt vs iOS steps, hiding after acceptance or dismissal, and the analytics events
  useReportFile.ts         Hook pre-building the report .docx with embedded round data, share / download and whether either has completed; buildRoundExport and reportFileName pure helpers
  useSampleStart.ts        Hook starting the sample once its photos load; drops the start if a normal round was started or the start screen left meanwhile
  useRoundDraft.ts         Hook keeping the round in progress as a draft (roundDraftDb): reads it once at launch (pending; checked once that read settles or is abandoned), writes by 500 ms after the first change not written yet without pushing that back (at once after a running write once it is due, and on hidden / pagehide), deletes the draft successfully written or restored in this launch when nothing is to be kept, restore / discard / abandon; one queue for the database (a throw or reject counts as a failure); round_draft_error (reason only, once per mount), round_draft_restore / round_draft_discard
  useSavedRoundOpen.ts     Hook opening a saved round once its photo images are put back (loadSavedRoundData): alert when its checklist is gone or the images cannot be read; drops an open abandoned meanwhile (another saved round opened or one deleted, home, a round or the sample started, the draft reopened)
  useRoundFlow.ts          Hook for the screen shown and the ways between them: holds the checklist library, saved rounds, the round and the sample start; start a round / the sample, open a saved round (through useSavedRoundOpen, abandoned by the other ways), delete one, go home, go to the saved round list; passes useRoundDraft what to keep (a real round changed since opened or saved, else null), drops its launch read on any of the three ways into a round, whether that read is done (draftChecked), reopens the pending draft (alerts when its checklist is gone or it cannot be read) or discards it
  useImprovementSettings.ts  Hook for the edits of the section 4 card of the round in progress (left out or not, the ICT's request, the due date, the days field), recording improvement_setting_change with the item only (include / due_days / due_date / ict_request / confirm) once per item and opened round when the user changes it; outside the sample it remembers left out or not, the ICT's request, the confirmation columns, and the days field (its text, filled from an opened round's own due date: its days after the round's date when 1-365, else blank; accepted days set the due date counted from the round's own date, today when unreadable; blank clears it; a changed date refills the field with its days and remembers them, a cleared one blank, a date the days cannot express blanks the field and keeps the remembered days); dueDateFor / dueDaysTextFor pure helpers
  useRound.ts              Hook for the round in progress: round data and its updates, start / sample start / resume / restore of a draft / save, isDirty (reference check against the data as opened or saved), unsaved-change check, participant name carried to the next start, a new round started from the remembered section 4 settings (due the remembered days after its date, 7 by default), round_start event, round_save_error event (reason only) with the save-failure guidance; a sample round is never saved
  useSavedRounds.ts        Hook for saved rounds: list read from localStorage, save (saveSavedRound, then the list read again), delete (the record at once, its images without waiting), the image leftovers retried once at launch
  useSaving.ts             Hook for a save of the round in progress: saving while it runs, and a save that is refused (false) while one runs
  useChecklistLibrary.ts   Hook for the checklist library and the active checklist, synced with localStorage
  useAppShare.ts           Hook for the "introduce to a colleague" dialog: open / close, copy the link, the OS share sheet, and the app_share events
  useWhatsNew.ts           Hook fetching unseen release notes once at launch and recording them as seen on close
  usePhotoDraft.ts         Hook for the photo being added: pick, shrink, comment, and hand the built Photo to onAdd, or correct a photo already added (starts from it, sends no events); photo_add_attempt / success (with the age bucket) / failure (too_large / compress_error / cancelled via the input's native cancel event) events
  useChecklistImport.ts    Hook reading a chosen CSV / .xlsx into a preview (a sent CSV's name fills an empty name field) and saving it as a new checklist; shows a ChecklistImportError's message, any other failure as one fixed Japanese message; checklist_import_error with file_type and reason only
  useChecklistPicker.ts    Hook for the checklist picker: add options / import dialog / editor open state, add-then-select on save, sending a checklist to another device, delete confirm
  useChecklistEditor.ts    Hook for the checklist editor: draft, category edits, discard confirm on cancel, validation on save, and the open / save events
  index.css                Tailwind entry, theme CSS variables, utility classes, animations
  vite-env.d.ts            Vite type references
  components/
    StartScreen.tsx        Start screen with the unfinished round's dialog over it, then the "what's new" dialog only once the launch check for that round is done and its dialog is not shown (keeps the start screen inert while either is open)
    RoundStart.tsx         Start screen: icon, title, version; inspector / ward name form with the saved rounds button, the "try the sample" button (prominent with no saved rounds, otherwise in the bottom links), the merge page link card, bottom links (user guide / about / introduce to a colleague / feedback, wrapping on narrow screens); holds useChecklistPicker and useAppShare and renders their dialogs outside .animate-page
    AppShareDialog.tsx     Dialog listing where to send the app's introduction (mail / LINE / X / copy link / other apps); state from useAppShare
    FeedbackLink.tsx       New-tab link to the pre-filled inquiry form, recording feedback_open with where it was opened from
    ChecklistPicker.tsx    "Checklist to use" card: checklist rows (select / send to another device / copy / delete) and add options; ChecklistPickerDialogs renders the import dialog / editor it opens (state from useChecklistPicker, passed in by RoundStart)
    SavedRoundsList.tsx    List of saved rounds to reopen or delete
    ChecklistImportDialog.tsx  Dialog to import a checklist file into the library
    ChecklistEditor.tsx    Full-screen editor to create or copy-and-edit a checklist on screen (logic in useChecklistEditor)
    ThemeSelector.tsx      Theme and icon picker (shown on the start screen)
    InstallBanner.tsx      PWA install prompt banner
    RoundScreens.tsx       Screens of a round in progress: main screen, add-photo, report, leave confirmation (the main screen behind it inert while it is open); mounted fresh per round; holds useSaving and passes saving down
    MainScreen.tsx         Main screen shell: header, body of the active tab, bottom tab bar
    MainHeader.tsx         Main screen header: home button, participant name inline edit, progress badge, help link (user guide in a new tab), save button with feedback (保存中… and disabled while saving, hidden for the sample), the home button disabled while saving, theme picker, sample banner
    BottomTabBar.tsx       Bottom tabs (checklist / photos / evaluation) and report button
    ChecklistTab.tsx       Checklist tab: categories with rating controls
    CategoryAccordion.tsx  One collapsible checklist category
    RatingButtons.tsx      A / B / C / 未確認 rating buttons for one item
    PhotoTab.tsx           Photo tab: item-linked and general photos
    PhotoForm.tsx          Add-photo screen: capture / gallery buttons, preview, linked item, comment, also correcting a photo when `editing` is given (facility round only; logic in usePhotoDraft)
    EvaluationTab.tsx      Overall evaluation free-text input, with the section 4 card below it
    ImprovementCard.tsx    Section 4 (部署担当者の改善策) card of the evaluation tab: include it in the report or not, and its due date with the "[ n ] 日後" field and the ICT's request (IMPROVEMENT_REQUESTS) and the "監査用の確認欄を付ける" checkbox with a note of what it adds and the 見本 button (outside the label) opening ConfirmSampleDialog while included
    ConfirmSampleDialog.tsx  Dialog with the two sample pictures of the confirmation columns (public/sample/confirm-*.png) with captions and alt; rendered into document.body with the rest of the page inert; Escape / close button, focus back to the 見本 button
    LeaveRoundDialog.tsx   Confirm save / discard when leaving a round with unsaved changes (every button disabled while saving)
    WhatsNewDialog.tsx     "What's new" dialog shown on the start screen after an app update
    RoundDraftDialog.tsx   Dialog offering the unfinished round (title, continue / discard; not closed by Escape, buttons disabled while working)
    ReportPreview.tsx      Report screen shell: back button, export button and notices, preview; composes the parts below
    ReportExport.tsx       Share / Word export button (an optional label replaces both wordings, for the facility round), the build-failure / share-failure notices, and the feedback link shown after an export
    ReportDocument.tsx     On-screen report preview: title, meta, checklist table (with the confirm column when reportHasConfirm), photos, evaluation, section 4, section 5 when reportHasConfirm
  facility/                Facility settings page (facility.html) for the all-department round, in development (no entry from the start screen yet); settings are kept in localStorage
    facilitySettings.ts    Settings types, sheet names / headers, buildFacilitySettings: builds and validates settings from the four sheets' rows, collecting every error with sheet and Excel row
    storedFacilitySettings.ts  parseStoredSettings: shape check of settings read back from localStorage (null when malformed); its element parsers are shared with storedFacilityRound
    facilityRound.ts       FacilityRound (a copy of the settings at the start, including the visited groups with their visit mode (absent in rounds started earlier), ○ / × / 確認なし (skip) marks per department and item, comments, photo references) and its pure updates: create (theme, always + selected groups), applicability, set mark (toggle; cells with photos are locked), photo refs on × cells or of a department itself (no item) and correcting one in its place (updatePhotoRef), progress (skip counts as entered), departments by group, the report's blocks (departments of the groups visited every time / picked, one block when a visit mode is unknown), runs of consecutive departments of a group, a department's comment, member choices (roster plus round members missing from it), a cell's state (○ / × / skip / not entered / not applicable) and a department's compliance rate (○ ÷ (○ + ×), skip not counted) with its text (67% / －)
    storedFacilityRound.ts parseStoredRound: shape check of a round read back from storage (null when malformed; groups may be absent)
    facilityRoundExport.ts FacilityRoundExport (a round with its photo images, handed between devices): build in the order of the photo references, parse back with shape checks (null when malformed; images without a reference dropped)
    facilityDocx.ts        buildFacilityDocxBlob: the round's report .docx (A4 landscape: theme heading, date, members in one line (role by role, separated by two full-width spaces), legend, item x department table with group row, ○ / × / ／ / grey not-applicable cells and compliance row, split between groups past FACILITY_TABLE_DEPT_MAX, an item not applicable to any department of a table left out of that table, each block of reportBlocks as its table with the photos of its departments beside it and the rest below in rows of eight (placePhotos: the most beside with which the block, and the comments after the last one, fit the page), or all below when there are more than 13 departments or the table may not fit the page (facilityDocxPhotos), the second block in a section of its own from a new page, or under the first block's photos when these run over to the second page and its table fits there (continuedStart); last the department comments (only when there are any) and the overall comment)
    facilityReportFile.ts  Embeds / extracts FacilityRoundExport in the report .docx (customXml, namespace urn:meguru-facility-round:export); loadFacilityRoundFile checks size and ZIP signature and returns too-large / not-docx / no-round-data instead of throwing
    facilityDocxLayout.ts  Sizes of the report .docx: page margin (1.27 cm), text width and height, text sizes and their exact line height, column widths of the mark table with photos beside it (besideColumns, null past 13 departments)
    facilityDocxPhotos.ts  Photos beside the mark table of the report .docx: estimated heights of the heading, the table, the photos beside and below it and the comments (erring on the high side), how many photos go beside it (countPhotosBeside, 0 when the table may not fit the page), and the borderless tables with the photos in two columns beside it (buildBesideTable) or eight below it (buildPhotosBelow)
    mergeFacilityRounds.ts mergeFacilityRounds: merges another device's round into this one by theme name, item text and department name (× wins a conflict of ○ and ×, ○ / × taken over skip without a conflict, new photos by id, comments joined, members deduplicated, groups only the other device has added) with a report for the screen; pure and idempotent
    readSettingsFile.ts    readSettingsFile: reads a settings .xlsx (extension, size limit, ZIP signature check, all sheets as strings) into buildFacilitySettings; file errors come back as an error without a sheet, never thrown
    main.tsx               Entry point; mounts FacilityApp
    FacilityApp.tsx        Facility page: without the preview flag only SettingsScreen (not themed); with it, wrapped in ThemeProvider for the add-photo screen, the screen switch home / settings / round start / round input (holds useFacilityRounds, enters a round right after starting it, re-reads the settings on the way home, puts each saved round into the home list and focuses the home list on coming back from a round)
    SettingsScreen.tsx     Settings screen: file card, read errors, save failure, settings summary; a back button home when the preview flag is on
    ScreenHeader.tsx       Sticky header shared by the facility screens: page title, subtitle, optional back button, optional status at the right end of the title's line
    SaveStatus.tsx         Save state of the round in the header (保存済み / 保存しました / 保存中… / 保存できていません), 保存中… held 400 ms so it does not flash; not a live region
    HomeScreen.tsx         Home (preview only): start button (disabled without settings, with a link to them), this device's rounds with date / theme / progress, open and an on-screen delete confirmation, entry to the settings
    RoundStartScreen.tsx   Round start (preview only): date and time (now by default), one theme, the "select" groups to visit (always groups shown as text), members by role (MemberChecklist); shows "no department" and save failures
    MemberChecklist.tsx    Member checkboxes grouped by role, shared by the round start and the overall screen
    optionStyles.ts        Shared classes of the facility forms: option rows, their inputs, multi-line text boxes
    useFacilityRounds.ts   Hook: opens the IndexedDB, lists valid rounds newest first, start (createFacilityRound, putRound, persistent storage request; returns the new round's id), delete and replacing a round saved by the input screen; unavailable status and failure messages instead of throwing
    useFacilityRound.ts    Hook for one round being entered: reads it (missing when absent / broken), mark and member updates saved at once in order, the overall comment saved once typing pauses (800 ms, injectable; also flushed by the next immediate save, saveNow and unmount), save failure message (quota via saveErrorMessage) kept until the next successful save, saveState from comparing the round on screen with the one last stored, saveNow before leaving (waits for queued saves, saves again if the round on screen is not stored); photos via useRoundPhotos, importing another device's file via useRoundImport
    useRoundPhotos.ts      Hook for the photos of × items and of departments themselves: reads the images (photoDataUrls) on open, add (image first, then the reference, without an item for a department photo, and the round save; an image that cannot be stored adds nothing), correct (updatePhoto: the comment, or a replaced image stored first under the same id), remove (reference, round save, then the image), storePhotos (another device's images in the save queue, for an import)
    useRoundImport.ts      Hook importing another device's report file into the round on screen: loadFacilityRoundFile, photo references without an image in the file left out, mergeFacilityRounds (theme mismatch refused), the new photo images stored first, then the merged round saved through the same queue as marks (merged again onto the latest round); one import at a time; the outcome (imported with the report / nothing new / failed with the reason; none when the round could not be saved, which shows as the autosave failure) and importReportLines for the screen
    RoundImportCard.tsx    Report screen card "ほかの端末の記録を取り込む": what the import does, the .docx picker (disabled while importing), and the result list or failure below it
    RoundInputScreen.tsx   Round input (preview only): department list (with the overall and report cards above it), one department, the overall screen, the report screen, or the add-photo screen for adding or correcting a photo (back to where the department was scrolled); roster from the settings on this device, focus on the list heading on entry, save failure alert, leaving only once the round is stored (screen inert meanwhile), otherwise UnsavedLeaveDialog, "cannot read this round" with the way home
    UnsavedLeaveDialog.tsx On-screen confirmation before leaving a round with input that could not be saved (stay / leave without saving)
    DepartmentList.tsx     Departments of the round by group with "記入済み n / m" per department
    DepartmentScreen.tsx   One department: the department's own photos with their "部署の写真を追加" button above the items, its applicable items with ○ / × / 確認なし (locked while the item has photos), the photos of × items, an on-screen delete confirmation for either kind of photo, progress, previous / next department
    ItemPhotos.tsx         Photos of one item or of the department itself (image or "写真を読めませんでした" with the comment, pressed to correct it; time, delete) and the add button ("写真を追加" on ×, "部署の写真を追加" for the department); PhotoDeleteDialog
    AddPhotoScreen.tsx     Screen adding a photo to an × item or to the department itself, or correcting one: the main app's PhotoForm with the department and item (or the department alone) as the linked-item card; stays with an alert when the image cannot be stored
    OverallCard.tsx        Entry card to the overall screen: whether the overall comment is written, member count
    OverallScreen.tsx      Overall screen: the overall comment and choosing the members again (roster plus members missing from it)
    ReportCard.tsx         Entry card to the report screen, below the overall card
    ReportScreen.tsx       Report screen: ○ / × counts and compliance rate per department by group, the share / Word export button and notices of the main app's ReportExport, and the note that the exported Word is this device's copy of the record, the import card (RoundImportCard)
    useFacilityReportFile.ts  Hook pre-building the report .docx (buildFacilityDocxBlob, then the round and its photo images embedded) once the photos are read, never handing out a file built from an earlier round or photos; share (synchronous navigator.share, AbortError ignored, other failures switch to download) / download; facilityReportFileName (ICTround_facility_<round date>_<4 chars>.docx); no analytics
    MarkButtons.tsx        ○ / × / 確認なし buttons of one item (aria-pressed, pressing the same again clears, none pressed when unmarked; all three disabled with "写真を消すと変えられます" when locked)
    dateTimeLocal.ts       datetime-local value from / to a device-local Date (rejecting dates that do not exist) and the list's start time format
    useFacilitySettings.ts Hook: settings saved on this device, reading a chosen file, saving it only when it has no errors, read errors, save failure, loading
    facilityStorage.ts     localStorage I/O of the facility settings (icn-round:facility-settings); reading back goes through parseStoredSettings, a failed write returns false
    roundDb.ts             IndexedDB (icn-round-facility) wrapper for round records and their photos (stored under "<roundId>:<photoId>" with photoId, so one photo can be in two rounds; records of the earlier photo-id-only key still read, and deleted with the photo or when it is stored again); never throws, returns DbResult; records read back as unknown; requestPersistentStorage
    SettingsFileCard.tsx   File picker (.xlsx) and the template download link
    SettingsErrorList.tsx  Read errors as an alert, prefixed with the sheet and row when known
    SettingsSummary.tsx    Read-only view of the settings: departments per group, items per theme with targets, members per role
    roundEnabled.ts        ROUND_ENABLED: build-time constant flag (VITE_FACILITY_ROUND=1) for the stage 2 round screens; set only on the Cloudflare Pages preview, never in production, where the round screens and IndexedDB code drop out of the bundle
  merge/                   Merge page (merge.html) that combines reports from several departments; runs on a PC, no localStorage
    main.tsx               Entry point; mounts MergeApp
    MergeApp.tsx           Merge page shell: header, load errors, warnings; composes the parts below
    useMergeFiles.ts       Hook for loaded reports (load / reorder / remove), load errors, merge result and merged .docx download; moveItem pure helper
    DropZone.tsx           Drop area and file picker for report .docx files
    LoadedFileList.tsx     Loaded reports with counts, reorder / remove buttons (order = column order)
    MergePreview.tsx       Merged rating table preview, Word export button and export error
    loadRoundFile.ts       Reads one report .docx (size limit, ZIP signature check) and extracts its round data
    mergeRounds.ts         Validates RoundExport and merges reports into department columns keyed by checklist item
    mergedDocx.ts          Builds the merged landscape .docx (item x department rating table, then evaluations and photos per department)
    mergedTableWidths.ts   Column width constants of the merged table and the readable department limit (shared by mergedDocx and mergeRounds)
  __tests__/               Vitest tests: logic *.test.ts in node (setup.ts: in-memory localStorage), components/*.test.tsx in jsdom via Testing Library (setup.jsdom.ts, with an empty fake IndexedDB per test; the App*.test.tsx files share components/appTestHelpers.tsx and stub the add-photo / report screens with components/appStubs.tsx, except AppSampleFeatured.test.tsx which keeps the real report screen); fixtures/ holds sample .xlsx, a tiny .jpg and roundDocx.ts (builds report .docx files with embedded round data)
merge.html                 HTML entry of the merge page (second Vite input in vite.config.ts)
facility.html              HTML entry of the facility settings page (third Vite input; noindex while in development)
e2e/                       Playwright E2E tests against the production build (helpers.ts holds the shared fixture, also as quietPage for a second browser context: suppresses the what's-new dialog / PWA banner, forces the download path, blocks external requests)
playwright.config.ts       Playwright config: Chromium only, serves `npm run build && npm run preview` on port 4317
stryker.config.json        Stryker mutation testing config (targets the core logic modules; report in reports/mutation/)
scoria.config.json         scoria code-health config (profile app, report mode); .scoria/baseline.json is the recorded baseline
scripts/build-docs.mjs     Converts the public docs (explicit list) to dist/docs/<slug>/index.html
scripts/check-production-build.mjs  CI check that a build without VITE_FACILITY_ROUND contains none of the preview-only round screens
gas/inquiry-watch/         Apps Script attached to the inquiry form's response sheet: a form-submit trigger records only the row, time and kind of the last response (free-text kinds as その他) and the web app returns that record to the operators' watcher; not part of the app build; README has the format and how to deploy
public/
  _headers                 Cloudflare Pages response headers (X-Robots-Tag: noindex on the preview); GitHub Pages ignores it
  sw.js                    Service Worker (offline support; precaches the sample photos and the confirmation samples)
  sample/                  Photos of the sample round (item-1 / item-2 linked to checklist items, general-1 general); confirm-columns / confirm-table: sample pictures of the audit confirmation columns cut from the report preview at phone width
  manifest.json            PWA manifest
  about/                   Public landing page
  updates/                 Update history page; releases.json is its data
  round-checklist-template.xlsx  Downloadable checklist template
  facility-settings-template.xlsx  Downloadable facility settings template (four sheets filled with a fictional hospital)
docs/
  technical-spec.md, user-guide.md, privacy-policy.md  Published under /docs/<slug>
  other *.md               Internal notes (not published)
  reference/               Original checklist source spreadsheets
.github/workflows/         ci.yml (lint / test / build, plus an e2e job), deploy.yml (GitHub Pages), mutation.yml (manual Stryker run, uploads the report), scoria.yml (scoria on every PR / main push; SARIF to code scanning), claude.yml
```

## Task Routing
- If the task is about screen flow, start in `src/App.tsx` and `src/components/RoundScreens.tsx`.
- If the task is about checklist categories or scoring coverage, start in `src/checklistData.ts` and `src/types.ts`.
- If the task is about checklist UI behavior, start in `src/components/MainScreen.tsx` and `src/components/ChecklistTab.tsx`.
- If the task is about adding, deleting, or labeling photos, start in `src/components/PhotoForm.tsx` and `src/components/PhotoTab.tsx`.
- If the task is about the final report, start in `src/components/ReportPreview.tsx`.
- If the task is about theme, colors, or labels, start in `src/themes.ts` and `src/ThemeContext.tsx`.

## Ignore By Default
- Do not inspect `docs/reference/round-checklist.xlsx` unless the task is about the original checklist source.
- Do not inspect `public/` assets unless the task is about static assets or sharing UX.

## Working Style For This Repo
- Keep exploration proportional; this is a small codebase.
- For planning requests, provide:
  1. a brief understanding of the task
  2. the likely entry files only
  3. a step-by-step plan
  4. assumptions or unknowns
- Avoid "read everything first" behavior.

## Versioning Policy
- When creating a PR that includes a new feature or bug fix, always bump the version in `package.json` and `package-lock.json` as part of the same PR.
- Use semantic versioning: new feature → minor (e.g. 1.1.0 → 1.2.0), bug fix → patch (e.g. 1.2.0 → 1.2.1).
- Bump major (e.g. 1.x → 2.0.0) only when compatibility breaks. The number of minor releases alone is never a reason; 1.20 or 1.35 is fine. A major bump is warranted when any of these holds:
  - Saved data in `localStorage` (saved rounds, checklist library) can no longer be read as-is and needs migration.
  - The round data embedded in the exported `.docx` changes incompatibly, so reports from different versions cannot be merged and users must all update.
  - A feature people use is removed.
  - A premise the public docs promise changes, e.g. adding a server so round input data leaves the device. This forces hospitals to redo their security review.
- Do not create a separate PR just for a version bump.

## Documentation Policy
- When a PR adds, changes, or removes a feature, update the affected documents in the same PR. Do not defer it to a follow-up PR.
- Which document to update:
  - What the user sees or operates changes → `docs/user-guide.md`
  - Screen structure, data model, storage, external communication, or dependencies change → `docs/technical-spec.md`
  - What is stored or transmitted changes → `docs/privacy-policy.md`
  - The public landing page would contradict the app → `public/about/index.html`
  - A version bump ships a change users can notice → `public/updates/releases.json`
- `public/updates/releases.json` is the update history rendered on `/updates`. Add an entry (`version`, `date`, `changes`) in the same PR as the version bump, written from the user's point of view. Internal-only bumps (refactoring, analytics, documentation) need no entry.
- When updating a document, also update its header: `最終更新日` and `対象バージョン` for the user guide and technical spec, or the `改定履歴` table for the privacy policy.
- **When removing a feature, grep the docs for its keywords and delete every stale mention.** Removing an implementation while leaving its description behind is how the docs drifted before (`SpeechRecognition` was removed in v1.7.6 but stayed documented in 6 places).
- If a change genuinely needs no documentation update, say so in the PR and why.
- `docs/technical-spec.md`, `docs/user-guide.md`, and `docs/privacy-policy.md` are **published as public web pages** under `/docs/<slug>`, generated from the Markdown at build time by `scripts/build-docs.mjs`. Write them for an outside reader — a hospital's security review is a real audience. Never put internal notes, credentials, or non-public information in these three files. Statements already published elsewhere (for example a roadmap answer in the landing page FAQ) are fine; keep them consistent with that source rather than removing them. Other files under `docs/` are internal and are not published; publishing is controlled by the explicit list in that script.





