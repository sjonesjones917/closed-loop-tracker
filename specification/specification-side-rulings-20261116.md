# Specification-side rulings, 2026-11-16

Dated 2026-11-16 (US Central time). Repository: sjonesjones917/closed-loop-tracker. Release: batch 4.

An audit compared the application with its controlling specification and found 116 differences. Each one was ruled on. For 35 of them the ruling is "specification-side": the application's behaviour stands, and the specification text is what is out of step. This note states each of those 35 rulings in plain language, so a later reader can see why the application differs from the text. It does not change the controlling specification file (`specification/closed-loop-reliability-controlling-implementation-specification.txt`, SHA-256 `3e1efd11b7f2b10995fe48f325d3639016ecbcbed78dd918046cc1131f831be9`, 5,851 lines). Line numbers below ("L" plus a number) refer to that file. Where this note and the specification text differ on a listed item, this note records the ruling. The rulings were made on the owner's behalf under the owner's recorded principles, because the owner instructed that no further questions be asked until the application is live. The owner has not reviewed this wording. Where the owner's own words and this wording differ, the owner's words control. This note records no human observation, no device result and no review. It does not claim that any requirement has been proven.

## Terms used

- **Agent**: the outside AI assistant that does the work of each stage. The owner carries files between the application and the agent.
- **Stage**: one of the 30 numbered steps of a project (Stage 01 to Stage 30).
- **Gate**: the application's own check that decides whether a stage may close.
- **Hash**: a SHA-256 fingerprint of exact bytes or text. Two different inputs give different hashes.
- **Intake unit**: one piece of the owner's input (a line, a field, a file) that the Stage 01 agent must account for.
- **Test IR**: the application's own language for defining tests it can run itself.
- **Projection contract**: the version label the application uses to tell old saved projects from new ones.

## The owner's principles

Every ruling rests on one or more of these. They are quoted from the owner, word for word.

- **P1, reduce human work.** "I don't think human checks are required. That's the point. Reduce human computation. The human can inspect whatever it wants. Why are you trying to hardcode reasons the human has to be involved? The human already said what it wanted. The app increases reliability of the agent."
- **P2, human checks only where truly needed, never forged.** "If human checks are needed then human checks are needed. Don't let ai forge human observation, but don't make it a requirement unless it truly should be for each particular case"
- **P3, definition of done (2026-11-13).** "Working deployed and accepted on my iPhone. I need my app working whatever it takes. If you can do it without proving every requirement then remove that from the spec and finish the app"

Decision records cited: OWNER-DECISIONS-20261115-1 (the twelve-item record of 2026-11-15, section 5); D46 and D49 (rulings of 2026-11-16 in the project's resolution log); D23 and its correction in D45.

## Major findings (13)

### M0. Stage 01 intake manifest derived differently from the named algorithm

- **Specification:** L418 fixes the version name `closed-loop-raw-units/1`. L436 onward ("Source hashes and binding are closed as follows.") sets out seven unit kinds, the exact text each hash is computed over, and locators with byte offsets.
- **Application:** The intake manifest carries the name `closed-loop-raw-units/1` but builds its units its own way. Its unit kinds are JOB_FIELD, HUMAN_DECISION, ORIGINAL_USER_INPUT, HUMAN_ANSWER, SUPPLIED_MATERIAL and SUPPLIED_MATERIAL_CONTENT. Each hash is taken over the unit's text in the application's canonical form. Locators give page and line, not byte offsets. The accounting itself works: one unit per non-blank line, one per file, one per span of verified text, and the agent must echo each application-issued unit identity exactly once. What fails is only recomputing the hashes from the specification text.
- **Ruling:** The application's derivation stands, and the specification's derivation is read as a reference for a future version, not a requirement of this one. The agent only echoes identities the application issues, so matching the specification's exact hash inputs would not make its work more trustworthy. Changing the derivation would re-key every unit and reopen Stage 01 in every existing project, so the owner would redo intake for nothing.
- **Basis:** P1, P3. OWNER-DECISIONS-20261115-1 section 5.1.

### M9. Files never given a disclosure class; all stay UNKNOWN

- **Specification:** Section 19.8, L1752: every file and package member carries a disclosure class: PUBLIC, INTERNAL, CONFIDENTIAL, RESTRICTED, CREDENTIAL_SECRET or UNKNOWN.
- **Application:** Every file is UNKNOWN. UNKNOWN is a permitted class, and the application treats every file with the strictest handling short of "secret". The scan for secrets looks for six private-key markers only; a hit blocks export until a person records that it is not a credential. Because everything is UNKNOWN, each new export needs a typed disclosure authorization from the owner. That last point was read from the code, not run.
- **Ruling:** The all-UNKNOWN default stands. An honest class for a user's file can only come from a person. Asking for it on every file would be a blanket human step, and letting the agent lower a file's class would be an unchecked claim that removes a protection. The specification is read as: the application assigns UNKNOWN unless an explicit human decision or a registered detector assigns another class, and no human classification step is required.
- **Basis:** P1, P2. OWNER-DECISIONS-20261115-1 section 5.2.

### M15. Renaming job title or owner reopens Stage 01 and later work

- **Specification:** Section 15 labels JOB_TITLE and JOB_OWNER as "Human decision" fields. It defines no decision purpose under which a title could be recorded.
- **Application:** The title and owner name are typed on the project form, saved with the owner's job input and sent to the Stage 01 agent as intake units. Changing either after work has started creates a new input version and restarts Stage 01. The owner sees a review first and can keep current progress. A separate "Display name" control relabels the project with no consequence.
- **Ruling:** The application's behaviour stands. Whatever the owner typed is given to the agent and versioned, so nothing the agent saw can change silently. The two fields are read as project-form labels saved with the job input, not as human-decision records. Making them pure labels would change the intake of every existing project and break the rule that existing backups stay byte-identical.
- **Basis:** P1. OWNER-DECISIONS-20261115-1 section 5.3.

### M17. Stage 26 conclusions written by the agent, not the app

- **Specification:** L1140, rule 2: every field named STAGE_DECISION, DECISION_EVIDENCE, `*_DETERMINATION`, CONTROLLING_REASON, CONTROLLING_EVIDENCE or `FINAL_*` is a gate summary derived by the application.
- **Application:** Eight such fields are registered as agent fields: five at Stage 26, and CONTROLLING_EVIDENCE at Stages 25, 29 and 30. Seven of them are accepted from the agent: the five at Stage 26 through 26:COMPLETE and 26:RECONCILE, and CONTROLLING_EVIDENCE through 25:COMPLETE and 29:INVESTIGATE_MISSING_EVIDENCE. No Stage 30 operation accepts agent stage data (CALCULATE_TERMINAL is an application command, EXPORT_OR_SHARE_AUTHORIZED_ARTIFACTS and RECORD_DELIVERY_EVIDENCE are operator actions, and the Stage 30 failure-test and regression replies allow no stage data), so the Stage 30 CONTROLLING_EVIDENCE is never filled. The application never reads them. The Stage 26 gate, the release decision and the final state are computed from the application's own audit and release records. The screen shows these fields under "Accepted agent data", apart from "Application-derived values".
- **Ruling:** The application's behaviour stands. The application, not the agent, decides the Stage 26 gate, the release and the final state, and the agent's narrative is stored and shown as the agent's. These eight fields are read as the agent's accepted explanation, never an input to any gate. Converting them would change response contracts, need a migration and change stored bytes, for no gain in trust. Section 14.5 itself allows an explicit statement to override the default rule.
- **Basis:** P1, P3. OWNER-DECISIONS-20261115-1 section 5.4.

### M18. Change-permission rule covers only response intake

- **Specification:** L1038 to L1046: one shared permission rule must govern every write to the project, along eight named paths.
- **Application:** The shared rule governs response intake, which is the only path by which agent content enters the project. The other paths (owner input, human decisions, import, migration, the application's own test runs and its derived values) are commands the owner or the application issues. Each enforces field ownership by its own means, for example by requiring stored derived values to equal a fresh recalculation.
- **Ruling:** The application's structure stands. The specification asks for a particular internal structure, not a behaviour anyone can observe. The agent's only way in already passes through the rule, and no human observation can be forged through the other paths. Threading the rule through seven more paths would be a rewrite that changes nothing an agent can do.
- **Basis:** P2, P3. OWNER-DECISIONS-20261115-1 section 5.5.

### M19. Deferred test operations bound to a narrower scope than specified

- **Specification:** Section 14.7 (through L1237) lists, stage by stage, which project versions each operation is bound to.
- **Application:** The 38 deferred test operations (failure tests at Stages 08 to 30, regressions at Stages 16 to 30) bind the requirements version and the test-suite version, plus the exact subject, test, fixture and target records with their hashes. A test receipt stops counting as current when any of those identities or hashes changes. At Stages 17 and 19 the run identity is treated as a fixed referenced target, which section 14.7 allows.
- **Ruling:** The application's binding stands. A later amendment added these 38 operations and said what each must keep, but section 14.7 was never updated for them. Binding exact records and hashes detects a stale receipt more precisely than version labels can. Adding the per-stage labels would make every existing reservation and receipt stale, for no gain.
- **Basis:** P1, P3. OWNER-DECISIONS-20261115-1 section 5.6.

### M23. Evidence freshness stamped CURRENT and never re-checked

- **Specification:** Line 2765: time-sensitive evidence records when it was observed, the basis for that time, a validity window, supersession, a freshness requirement, a status and a reason. Required freshness that cannot be established is UNKNOWN.
- **Application:** Every accepted agent observation is stamped CURRENT. There are no time fields, and nothing ever expires because time has passed. Evidence does stop counting when the project version it was made against changes.
- **Ruling:** The application's behaviour stands. This is a static web app with only the phone's clock. Under the specification's own trusted-time rule, time-based freshness could never be established here, so such evidence would stay UNKNOWN and block release until the owner supplied outside proof of time. That adds human work and does not make the agent's output more reliable. The specification is read as: version 1 has no trusted clock; evidence stops being current through scope change, supersession or invalidation, never through elapsed time. The application does not warn when accepted evidence ages; an operator who needs newer evidence re-runs the stage that produced it.
- **Basis:** P1. OWNER-DECISIONS-20261115-1 section 5.7.

### M25. Shared evidence check lacks per-class requirements

- **Specification:** Section 29.1 sets requirements for each class of evidence (byte identity, programmatic results, meaning comparisons). Section 29 gives the evaluator a wider set of inputs.
- **Application:** One narrow gap remains. For a test run outside the application whose wording mentions hashes or bytes, the byte-identity requirement is met by any attached file whose bytes the application verified, even if that file is not the item under test. The other parts of the finding cannot be reached: intake refuses meaning results and verification results with empty required fields. Where byte identity really matters (Stage 28, and the application's own tests) the application computes it itself.
- **Ruling:** The application's behaviour stands. Byte identity is established only by the application. A result from a test run outside the application stays an outside claim and is never recorded as byte identity the application established. Tightening the check by word-matching would block ordinary outside tests that merely mention bytes, which is more human work for little gain.
- **Basis:** P1, P2. OWNER-DECISIONS-20261115-1 section 5.8.

### M26. Product-audit counts never computed; their checks never fire

- **Specification:** L3908: "Application owns identity and all counts" on the product audit. L3654 says identities and counts are derived by the application.
- **Application:** No count is written on the Stage 26 product-audit record, the agent may not supply one, and the three gate checks that read counts never fire. Stage 27 computes the same numbers itself and blocks or rejects release on exactly those conditions (open critical or major defects, unknowns, unproven mandatory requirements). A wrong product audit therefore cannot produce a wrong release.
- **Ruling:** Counts are kept in one place, on the Stage 27 release record, derived once by the application. The product audit stores no counts. Stamping counts at Stage 26 would catch no agent error Stage 27 misses, would create a second copy that can go stale, and could wrongly block Stage 26 for projects Stage 27 correctly accepts, because some requirements are legitimately not yet due.
- **Basis:** P1, P3. OWNER-DECISIONS-20261115-1 section 5.9.

### M28. Backup policies exist only on paper

- **Specification:** L4101 names a backup policy and a human policy selection. L3210 says the checkpoint is exported "under the backup policy".
- **Application:** No backup-policy record is ever created, and the owner is never asked to choose one. The one backup rule the specification actually defines is built in and enforced: before Stage 30, a pre-delivery checkpoint must have been exported.
- **Ruling:** The application's behaviour stands. The backup policy has no selectable choice in this release, because the specification fixes the only trigger and its enforcement. Offering a choice would add a human step, or a record nobody reads, on every project, with no gain in reliability.
- **Basis:** P1. OWNER-DECISIONS-20261115-1 section 5.10.

### M29. Stage 04 trace is a text scan of an agent field

- **Specification:** L3737 asks for a typed trace from each Stage 04 obligation to the requirements that implement it.
- **Application:** The link is read from obligation identities that appear in an agent's free-text field. A sentence saying a requirement is not derived from an obligation still counts as covering it. But every obligation identity must appear and is checked against the application's own list; unknown, missing, duplicated or both-mapped-and-disposed identities are refused. A requirement that names more than one obligation triggers an independent check of whether it should be split.
- **Ruling:** The identity-checked trace stands. The guarantee that matters (no obligation from the owner's input silently disappears) is already enforced against the application's own list. A typed list would not stop an agent from listing an obligation it did not really cover; that question belongs to the independent checks of section 9.6. A typed field would need new contracts and compatibility work, and would cause more re-prompting.
- **Basis:** P1. OWNER-DECISIONS-20261115-1 section 5.11.

### M33. Regression success shows 100% when none are due

- **Specification:** L2933 (mirrored at L4741 and L5593): an empty set counts as satisfied only when a separately reviewed "empty set" determination exists; otherwise the measure is UNKNOWN or BLOCKED and never automatically 100%.
- **Application:** When no regression test is due at Stage 18, regression success is reported as 1 (100%) and convergence passes, with no reviewed empty-set record. From a reading of the code, not an end-to-end run, this happens only when every registered regression is scheduled for a later stage. Those regressions are still enforced when they fall due (Stage 24 gate, Stage 27 release). The Stage 18 screen shows the count 0 beside the value 1.
- **Ruling:** The application's behaviour stands. Where the application derives the set itself from accepted records and due-stage timing, its own derivation is the empty-set determination and needs no separate review. The specification defines no record, operation or reviewer for that review, so building it would add a round trip the owner must carry, for a fact the application already knows. Changing the value would also make existing convergence records stale.
- **Basis:** P1. OWNER-DECISIONS-20261115-1 section 5.12.

### Major 22 of 50 (no M label). Target-availability condition uses a grammar the specification forbids

- **Specification:** L2043 and L2045: each test's availability condition is an object with exactly one property, PROOF_EXPRESSION_ID, pointing to an accepted proof expression. L2050: no other condition grammar is introduced.
- **Application:** The application uses its own published grammar (`closed-loop-target-availability/1`, with forms such as PHASE_TARGET, CURRENT_RECORD, ALL_OF and ANY_OF) and refuses any other shape. The agent receives this grammar in its machine-readable contract. The conditions an agent writes are reviewed by the independent Stage 06 proof review.
- **Ruling:** The application's grammar stands. The specification form cannot be completed as written: every leaf of an availability expression must itself declare an availability condition (L1359 to L1367, L2757), and the text gives no base case. L2050 also allows existing evaluators to be kept when bound to the accepted proof contract. Replacing the grammar would make every stored test stale and reopen accepted work. Batch 4 corrects the one misleading Stage 07 instruction sentence, which pointed the agent at the specification form; it now names the published form.
- **Basis:** P1, P3. D46.

## Minor findings (22)

The second look at each minor (2026-11-16) read the batch 3 code. The rulings below are D49 unless stated.

### m00. Blank-looking lines dropped; numbers turned into text in intake units

- **Specification:** L426, L436: only lines made of tab, line-break and ordinary space characters (U+0009 to U+000D and U+0020) are dropped as blank. The finding reads these lines as also keeping a number as a number.
- **Application:** A line holding only other kinds of space (for example a no-break space) is treated as blank and gets no unit. A number such as a source count of 3 becomes the text "3".
- **Ruling:** Kept. A line of only space characters carries no content for a person or an agent, and no gate reads a unit's type. A change would alter unit identities on every project with a numeric job field. Intake treats a line as blank when it contains only Unicode white space; scalar values are accounted as their decimal text, and the unit records its source field, so the type stays recoverable.
- **Basis:** P1, P3. D49.

### m12. Instruction wording written outside the prompt module

- **Specification:** L798: `prompt-engine.js` is the only authority for prompt text.
- **Application:** Some policy sentences (the external-action boundary, the compare-mode rule, and since batch 3 the source-search checklist) come from the modules that also enforce those policies, and are passed into the prompt module.
- **Ruling:** Kept. `prompt-engine.js` is the only module that assembles and hashes prompt text. Policy sentences returned together with their enforced rule are inputs to it, and the prompt hash covers them. Moving the text would separate each policy from its enforcement, which is worse.
- **Basis:** P3. D49.

### m14. Storage runs as a second worker loading the whole engine

- **Specification:** L939 allows only `test-worker.js` as a background worker.
- **Application:** `project-store.js` also runs as a same-origin background worker, for storage and for isolated, time-limited archive reading. The security policy allows workers from the application's own site only.
- **Ruling:** Kept. This keeps the phone screen responsive and reads hostile archives in isolation with a time limit. Both workers carry the page's build identity, and `worker-src 'self'` is the intended policy.
- **Basis:** P1. D49.

### m15. Field registry has placeholders and duplicates

- **Specification:** L1121 to L1136, L1256: the field registry states which operation writes each field and when it is required.
- **Application:** The registry is generated. Many entries carry placeholder writer names, and job fields appear twice (as job fields and as their Stage 01 view). Who may write what is actually enforced elsewhere: by the per-stage operation registry, the record ownership rules and intake.
- **Ruling:** Kept. The field registry is a generated description. Write permission is enforced by the stage operation registry and record ownership, and requiredness by the stage gates. The job field is the canonical one; the Stage 01 entry is its proposal view. Making the description the enforcer would be a large rewrite with no reliability gain.
- **Basis:** P3. D49.

### m17. Old-project migration not the specified two-step chain

- **Specification:** L977 to L982, L912: old projects migrate through an intermediate version, and migration is repeatable.
- **Application:** Old `human-project/30` data migrates directly to the current version. The original data is kept in full. The migration records when the original was preserved, so migrating the same data twice gives different hashes.
- **Ruling:** Kept. Migration runs once per old project and the result is then stored, so the timestamp is never compared with anything; it is useful evidence of when the original was kept. No intermediate version is produced, and the preservation time is excluded from the equivalence the direct path must satisfy.
- **Basis:** P1, P3. D49.

### m18. Some commands named in the specification do not exist

- **Specification:** L1209 to L1210 name commands such as RECORD_HUMAN_OBSERVATION, EXPORT_PROMPT_FILE, EXPORT_EXECUTION_PACKAGE and SELECT_RETURNED_FILES.
- **Application:** Four of the command names in those lines have no occurrence in the code: RECORD_HUMAN_OBSERVATION, EXPORT_PROMPT_FILE, EXPORT_EXECUTION_PACKAGE and SELECT_RETURNED_FILES. The actions exist under other names. RECORD_HUMAN_OBSERVATION is the "record human inspection" action, which saves the observation through the engine's `recordHumanInspectionEvidence`. EXPORT_PROMPT_FILE is the instruction-file export, recorded as PROMPT_FILE_EXPORTED_OR_SHARED. EXPORT_EXECUTION_PACKAGE is the stage package download, recorded as LOGICAL_EXECUTION_PACKAGE_EXPORTED. SELECT_RETURNED_FILES is the returned-file selection, recorded as RETURNED_FILE_SLOTS_SELECTED. SAVE_HUMAN_INPUT and RECORD_HUMAN_DECISION appear under their own names, as the write operations the field registry gives to human and human-decision fields. CAPTURE_DELIVERY_INTENT, SELECT_RESPONSE_JSON_FILE, EXPORT_OR_SHARE_AUTHORIZED_ARTIFACTS and RECORD_DELIVERY_EVIDENCE also appear under their own names.
- **Ruling:** Kept. Renaming receipt types would change stored history and backup bytes; no data is lost and no gate is affected.
- **Basis:** P3. D49.

### m22. Agent date-times not checked against the standard format

- **Specification:** L1595: date-times follow the RFC 3339 standard format.
- **Application:** Dates written by the agent (run start and end, source retrieval and publication dates, execution times) are stored as plain text. A value like "yesterday around lunch" is accepted. No engine, intake or screen code reads these fields.
- **Ruling:** Kept. Dates reported by the agent are stored as the agent's text and are never used for gating or freshness. Times the application observes itself (receipts, staging, history) use the standard format. Refusing a response over a date nobody relies on would cost the owner a hand-back to the agent.
- **Basis:** P1. D49.

### m23. No file-format detection or polyglot blocking

- **Specification:** L1758: detect each file's format and block a file that is ambiguously two formats at once (a "polyglot").
- **Application:** The format and polyglot fields are declared but never filled. The application reads bytes in only three places, each chosen by content: the text reader, the ZIP reader and the Test IR parsers. Every other file is stored and passed on as exact bytes.
- **Ruling:** Kept. A polyglot is a danger only to the outside tool that opens it. Blocking would need a format detector for many formats and would stop jobs over harmless files, which is human work. The format and polyglot fields stay empty, and supplied files are passed on as exact bytes with their claimed media type.
- **Basis:** P1. D49.

### m25. Proposals do not record schema or runtime versions

- **Specification:** L1550 to L1551, L1560, L1575 to L1576: each proposal records the response schema and the Test IR runtime version, and manifest entries record their validation results and the raw-response hash.
- **Application:** The proposal stores eight bindings, but not those two versions. Manifest entries list a fixed set of rules and the result "SATISFIED". The raw-response hash is held on the raw-response record.
- **Ruling:** Kept. The schema and runtime are bound through the response-contract hash and re-checked in full when the response is accepted. An entry is committed only when every rule passes, so "SATISFIED" is accurate for every committed entry.
- **Basis:** P3. D49.

### m30. Some allowed regular expressions are refused

- **Specification:** L1966: groups and all repeat operators must be supported in test patterns.
- **Application:** A pattern with an unlimited repeat applied to a group that already contains an unlimited repeat (for example `^(?:\d+,)*\d+$`) is refused. The rule is published to agents in the test-writing contract.
- **Ruling:** Kept. The browser's pattern engine can take exponential time on such patterns, which would turn tests on real files into timeouts that block release and need rework. Authors bound the inner repeat (for example `\d{1,20}`).
- **Basis:** P1. D49.

### m31. Stored test spec binds only the operation registry

- **Specification:** L2026 to L2032: an accepted test definition binds the identities of every registry it uses.
- **Application:** An accepted Test IR definition binds the operation registry only. The selector, pattern and parser registries are bound on every result, and a build-to-build check pins their identities.
- **Ruling:** Kept. Any change to those meanings must also change the operation registry version, which makes accepted definitions stale. Adding more bindings would make every stored test definition stale now. The second look read the pinning check's list but did not run it.
- **Basis:** P1. D49.

### m35. Package manifest lacks scope hash and validity conditions

- **Specification:** L2395 to L2396, L2405: the exported package carries a scope hash, an expected revision and validity conditions.
- **Application:** The package carries the scope (including the project revision), the reservation revision and a one-time challenge value. The application decides whether a returned response is still valid when it comes back.
- **Ruling:** Kept. Checking when the response returns is the reliable place to check. The scope hash is the SHA-256 of the scope and can be recomputed from it. Adding fields would change the bytes of new packages, which test fixtures pin.
- **Basis:** P3. D49.

### m41. Several hashes use ad hoc inputs, not registered kinds

- **Specification:** L3065 (the finding cited L3063): hash inputs are registered kinds.
- **Application:** The project hash and some derived-record hashes (delivery, final state, measure scope) are computed over objects built where they are used. Record hash kinds are registered in `hash.js`.
- **Ruling:** Kept. The project hash covers exactly what the rule asks: the whole project minus its own hash. Derived-record hashes cover the exact fields written on the record minus their own hash field. Routing every hash through the registry would change no bytes.
- **Basis:** P3. D49.

### m42. File staging has one state instead of five

- **Specification:** L3218: a staged file moves through five states.
- **Application:** A staged response gets one status, "hashed and re-verified", before its read-back. After a crash between write and read-back, that label would be early.
- **Ruling:** Kept. Bytes are re-hashed on every read and at start-up recovery, so the status is never relied on for integrity. Readiness for proposal and promotion is decided from the main records, not from staging status.
- **Basis:** P3. D49.

### m45. Most stage explanations reworded from the specification

- **Specification:** L3466 to L3679: each stage has a "Visible explanation" sentence.
- **Application:** The explanations shown on screen paraphrase those sentences. Of 16 sentences in this copy of the text, 1 is word for word (the finding said 18).
- **Ruling:** Kept. The words differ but keep the meaning, and some are more accurate now. No paraphrase states something false. The application's text is authoritative for display.
- **Basis:** P3. D49.

### m51. Stage 22 native tests run only on a button press

- **Specification:** L3618: the application automatically runs its own tests at Stage 22.
- **Application:** The tests run when the owner taps "Run N automatic tests". One tap runs every ready test.
- **Ruling:** Kept. "Automatically" is read as one command that runs every ready test with no per-test choice. The application never starts a storage-writing run from drawing a page, which could cause double runs, runs during a restore, and hidden battery use. The tap is the stage's main action.
- **Basis:** P1. D49.

### m53. Two record families not listed in section 38

- **Specification:** L3697, L1256, L1148: section 38 lists the record families.
- **Application:** Two more families exist: proposition-equivalence reviews (Stage 05) and environment dependencies (Stage 06). They carry real Stage 05 and Stage 06 work.
- **Ruling:** Kept, as an extension of section 38. Removing them would lose that work and change every backup that contains them. Some application fields of the environment-dependency family are not written yet. Their gate role, read from the code: every current proposition-equivalence review is one of the records the Stage 05 independent review must bind by identity and hash, and an accepted review bound that way is what lets a proposition's applicability count; every current environment dependency is one of the records the Stage 06 proof review must bind, and each proof obligation lists the dependencies of its proposition. Neither family has a gate check of its own.
- **Basis:** P3. D49.

### m54. Candidate-freeze settings are fixed placeholder text

- **Specification:** L3787: a frozen candidate records its tool configuration, settings, permissions, limitations and component versions.
- **Application:** Those fields hold fixed text such as "CURRENT AUTHORIZED CONFIGURATION" and "APPLICATION-CONTROLLED". The candidate's real identity is its component list and hashes. Configuration for each run is reported by the agent on that run.
- **Ruling:** Kept. The application cannot observe an outside agent's configuration, so these are fixed descriptive labels. A Stage 10 count of configuration records counts that label. Replacing the text could turn that count to 0 and block Stage 10, and would mix old and new wording across candidates.
- **Basis:** P1. D49.

### m55. Source records lack version, local-copy hash, authenticity

- **Specification:** Section 38, L3699 to L3704: the application owns each source's identity, version and local-copy hash.
- **Application:** The application owns the source identity and the source-set version, and stamps each new source as byte identity UNKNOWN, authenticity SELF_ASSERTED and freshness UNKNOWN. It keeps no copy of the source, so the local-copy hash is left absent; an existing test requires that it never be recorded. The per-source version is not filled. Both fields are application-owned. The Stage 02 instruction, including its list of writable source fields and its machine-readable contract, names neither VERSION nor LOCAL_COPY_SHA256, so the agent is not invited to send either.
- **Ruling:** Kept. The agent finds and reads sources itself. A local-copy hash would need the owner to fetch and attach every source, which is new human work. Taking the hash from an agent-linked file would present an agent claim as byte identity the application established. A per-source version would copy the set version the application already owns. Where a source's edition matters, it is carried in the agent's title, publication-date or notes fields.
- **Basis:** P1, P2. D46.

### m56. Blocker fields declared human-owned but written by the app

- **Specification:** L3961 to L3962 place blocker fields in the human-decision group.
- **Application:** The fields are declared human-decision-capable, but the application also writes them from agent responses and from its own custody events. Each blocker records its real source: a human decision, an agent's unresolved item, or the application. The phone offers resolve and reopen only on blockers a person created.
- **Ruling:** Kept. Operators do create and resolve blockers, so the declaration is correct for those. No human authority is ever inferred from the field group, and nothing is presented as a human observation.
- **Basis:** P2. D49.

### m57. Some app-owned run and release fields never written

- **Specification:** L3795, L3804, L3922 declare five application-owned fields: run output hashes, verification independence status, and the release record's not-run validators, failed tests and unresolved defects.
- **Application:** Those five fields are never written. The same information exists elsewhere: Stage 27 and the release record report undetermined or not-run validators, failed validators, and critical and major defects; independence is decided when the gate runs; run outputs have output receipts.
- **Ruling:** Kept. The unwritten field names are reserved. Writing copies into the release record would change a derived record for every project at Stage 27 or later.
- **Basis:** P3. D49.

### m58. Representation inspections lack file name, size and hash

- **Specification:** L3894: an inspection records the file name, version, size, hash and before-and-after hashes, and the Stage 25 gate compares them with the frozen candidate.
- **Application:** Those fields are not written, so the comparison never runs. The gate does require each inspection to sit inside the frozen candidate's scope and to name one of its files.
- **Ruling:** Kept. An inspection binds the inspected bytes through the file identity within the frozen candidate. File records cannot change once made, so name, size and hash are read from the file record, and stamping them could never make the check fail. Before-and-after hashes of an outside inspection cannot be observed by the application.
- **Basis:** P1, P3. D49.

## Specification-side parts of findings that are otherwise fixed

These are not among the 35. Each belongs to a finding that is fixed or partly fixed in batch 4, and the ruling records part of it beside the specification.

- **m44, delivery receipt recipient (D49).** The finding reads specification L3401 as asking the delivery-attempt receipt to keep both the destination and the recipient. The receipt names the destination only. The recipient is bound, through the delivery-intent hash, to the captured delivery intent, which holds both. The filename-order part of m44 is fixed in batch 4.
- **Major 1 of 50, ZIP files at intake (D46).** Batch 4 opens a supplied ZIP and gives each member its own unit. Four parts of the specification are not built: units for ZIP headers, extra fields and comments (L466 to L474, L488 to L490), which would add about 100 header units to a 25-member archive; folder entries treated as blocked items (L488), which with L420 would force an independent review for every zipped folder; expanding document formats built on ZIP, such as Word and Excel files (L478), which keep whole-file treatment; and expanding nested ZIPs or accepting part of a damaged archive (L478 to L488). A nested ZIP is listed, hashed and marked blocked, which triggers review. An archive the reader refuses is kept as one file and an independent review is requested. All of these fail in the safe direction. Basis: P1.
- **Major 5 of 50, Stage 04 reductions (D46).** Batch 4 adds an independent check when a binding obligation is kept as "context only". Obligations reduced to optional stay with the existing Stage 05 review, because specification L2771 names no stage for that check. Basis: P1.
- **Major 10 of 50, criterion 158 (D46).** Section 13.1 (L1008) and acceptance criterion 158 (L4695) say a project without the current contract profile cannot satisfy a current gate. A project from before the profile keeps a "legacy, non-gating" status for life and, from batch 4, shows a lasting notice. Its earlier Stage 01 is reset and its earlier records are archived and cannot satisfy any gate. Every response accepted afterwards is checked against the current profile. The application does not stamp the profile on such a project. Criterion 158 is read as "no pre-profile data satisfies a current gate". Freezing the project instead would make the owner re-enter intake. Basis: P1.

## Recorded limits

These are known limits, not rulings.

- **m03, supplied text stored again in every input version (D49).** A text file the owner supplies is copied in full into each new input version, so each edit to project information stores another copy. Storage, saves, backups and exports grow with the number of edits. The fix changes a stored shape with many readers and is not in batch 4.
- **ZIP archives made by the iPhone "Compress" action are not verified (D50).** The tests use the same layout built by hand and by the Mac's own tools. It is not known whether such an archive contains folder entries, macOS housekeeping entries, extra fields or data descriptors, which decides whether it is listed or blocked.
- **Criterion 158 in its literal form is not met (D46).** This is a recorded choice, described above under major 10.

## Ruling added 2026-11-17: names of ZIP members without the UTF-8 flag

- **Stage 01 intake reads an unflagged UTF-8 member name as UTF-8.** The specification's ZIP mapping allows "UTF-8 or CP437 names". The ZIP format reads a name without general-purpose bit 11 as CP437. But Finder's Compress (ditto) and Info-ZIP's zip write UTF-8 names without that bit and without a 0x7075 Unicode-path extra, so read as CP437 a member named café.txt was recorded as caf├⌐.txt. Because the listing is kept for life from the moment of attach, every later unit label, path and unit ID carried the wrong name. At Stage 01 intake, a name is now read as UTF-8, exactly as its bytes say, with no normalisation, when all of these hold: bit 11 is not set, there is no 0x7075 extra, at least one byte is 0x80 or above, and the bytes are valid UTF-8. Every other name keeps its former reading: flagged UTF-8, the Unicode-path extra check, or CP437. The returned-response path, every refusal and its order are unchanged, and an ASCII-only archive is listed exactly as before. A real CP437 name whose bytes also happen to be valid UTF-8 is read as UTF-8; that is rare and is the same choice the Mac's own tools make. The raw name bytes are not stored as rawFilenameHex in batch 4: adding them would change every listing, including ASCII-only ones. Basis: P1.

## Rulings added 2026-11-17

Added Tuesday 2026-11-17 (US Central time). A check of all 116 findings against the batch 4 code found 15 whose unfixed part had no ruling. One of them (major 5 of 50, Stage 04) also gets a code change in batch 4: an obligation disposed "blocked" is now challenged the same way as one kept as context. Each ruling below states what is not built and why that is acceptable. The same conditions apply as to the rulings above: the owner has not reviewed this wording, and no human observation, device result or review is recorded here.

### Major 5 of 50. Stage 04 material uncertainty and merge equivalence

- **Specification:** L792: an independent challenge is required for nonnormative dispositions of possibly normative language, for material uncertainty and for merges.
- **Application:** From batch 4, a normative obligation kept as context, or disposed "blocked", with no requirement and no mapped twin, requests a disposition challenge. Material uncertainty triggers no challenge. Merges are challenged through ATOMICITY_CHALLENGE, whose instruction asks about atomicity. The merge-equivalence question is written only in the DISPOSITION_CHALLENGE instruction.
- **Ruling:** Kept. The application holds no record it can test for "material uncertainty". A trigger could only come from the agent's own prose, which D20 excludes as a trigger. Merges already receive an independent challenge. Adding the equivalence question to that instruction would change a published instruction for no new trigger.
- **Basis:** P1. D20.

### m03. Supplied text stored again in every input version

- **Specification:** the finding reads the intake rules as storing supplied bytes once.
- **Application:** The bytes of a supplied file are stored once. The decoded text of a text-like file is also kept in the project record, and each new input version copies it into its own payload. Before the text is used it is checked against the stored file's byte size and SHA-256.
- **Ruling:** Kept. Each input version stays self-contained: it can be read and verified on its own, without any other version. Correctness is unaffected. The cost is storage: it grows with the number of input versions times the size of the supplied text, and so do saves, backups and exports. Removing the copies would change a stored shape read in four places, and the backup format. To be revisited if real projects approach the browser's storage limits. This replaces the entry for m03 under "Recorded limits" above.
- **Basis:** P3.

### M27. Regression fixture hash and execution summaries not written

- **Specification:** section 32 (L2993 and nearby): each regression record carries an application-owned fixture hash and pre- and post-correction execution summaries.
- **Application:** These fields are never written on regression records, and no gate reads them. The agent cannot write them: they are refused as application-owned fields. When the deferred execution plan is read, the application computes the fixture hash from the stored failure fixture. Results come from the regression execution records. Batch 3 tested this: three projects with different stored values gave identical Stage 15, 24 and 30 gate reasons.
- **Ruling:** Kept. The values that matter are computed from records the application holds, each time they are needed. A stored copy would be a second value that nothing checks. There is still no retirement path (D21).
- **Basis:** P1, P3. D21.

### m05. Withdrawing a supplied file sends its details to the agent

- **Specification:** L424: the intake unit universe is structural accounting of the human's input and the supplied artifacts.
- **Application:** A withdrawal adds its record (the withdrawn file's name and SHA-256, the reason, the operator label and change identifiers) to the units the Stage 01 agent must account for. These include application bookkeeping fields. From batch 3, the withdrawal panel tells the operator exactly what the next instruction will send.
- **Ruling:** Kept. The agent needs these facts to re-account Stage 01 against the changed input, and the operator is told before anything is sent. Turning the record into one application notice would change the intake units of every project with a withdrawal. Cost: up to eight extra units per withdrawal, each needing a disposition.
- **Basis:** P1.

### m07. Per-file transport filenames not introduced

- **Specification:** L839 to L845: the instruction and the response travel under transport names built from the job, stage, operation and identity.
- **Application:** From batch 3 the downloaded package is named `<job>_STAGE-NN-files.zip`. Files inside keep their canonical names (`instruction.txt` and others), and the response is still expected as `response.json`. The prompt media type in the package manifest has no charset parameter.
- **Ruling:** Kept. The package name tells stages apart in the Downloads folder. A response returned for the wrong stage or instruction is refused by its identity echo, so a mix-up cannot be accepted. Renaming files inside the package would change every package manifest.
- **Basis:** P1, P3.

### m08. Stage 04 obligation items lack attributes

- **Specification:** the Stage 04 obligation manifest rules: each item carries a value hash, current-scope status, source location and artifact identity.
- **Application:** Obligations taken from the Stage 01 job definition and from the Stage 03 research summary have a null location and the class UNCLASSIFIED. This is because three arguments are passed to the wrong function in `obligationManifest`. Statements extracted from supplied files carry the human-authority origin. Items have no per-item value hash, current-scope status or research version.
- **Ruling:** Kept. The obligation identity is a hash over origin, provenance and text, and provenance includes the location. Correcting the arguments or the origin would change the identity of every such obligation, and every project that has accepted Stage 04 would then report its accounting as broken. The batch 4 Stage 04 challenge reads where these items came from, not their stored class, so it is not affected.
- **Basis:** P1, P3.

### m13. Instruction preview not decoded from the exported bytes

- **Specification:** the on-screen instruction is to be decoded from the exported bytes.
- **Application:** The pane shows the saved instruction text, trimmed at 65,536 characters with a visible note, or, before saving, an unsaved preview. From batch 3 the label says which one it is, or that no instruction is exported for the step.
- **Ruling:** Kept. The exported file is what the agent receives. The pane is labelled truthfully and never called authoritative when it is not.
- **Basis:** P3.

### m19. Screen built from HTML strings

- **Specification:** L958: app-core.js renders untrusted values only through safe text and attribute APIs.
- **Application:** `app-core.js` builds markup strings with an escape helper and inserts them as HTML. In batch 3 every interpolation inside HTML-building templates (579) was reviewed, and the one unescaped one (a count) was fixed. The page's content-security policy allows scripts only from the application's own site and one hashed inline script, so injected text cannot run script.
- **Ruling:** Kept for this release. Rewriting the screen to text APIs is a large change across most of the interface. Its risk now exceeds its benefit, given the reviewed escaping and the script policy. A future change that adds an interpolation must escape it.
- **Basis:** P3.

### m34. Different-test results reported as contradictions

- **Specification:** L2803 to L2813: a contradiction is two results about the same proposition.
- **Application:** The detector groups results by requirement. A byte-identity pass with a meaning failure from a different test of the same requirement is reported as a contradiction, and so is a meaning pass with an adversarial failure. From batch 3 the banner says that a violated result is failure evidence in its own right, and that the product is to be corrected rather than the evidence reconciled.
- **Ruling:** Kept. The records link a result to a test and a test to a requirement-level proposition. They do not say what one result establishes, so no filter can separate these cases without also hiding a genuine contradiction. A violated result already blocks release.
- **Basis:** P1.

### m37. Independence dimensions for runs, verification and Stage 23/24 reviews

- **Specification:** L2508, L2520: each independence decision records its basis by dimension.
- **Application:** From batch 4, semantic reviews other than Stages 19 and 26 record the one dimension the application observed (distinct sessions) and mark the other six UNKNOWN. Stage 11 and 17 runs, verification records and the Stage 23 and 24 reviews record a single independence determination, made by the engine, without a per-dimension list. Proof obligations declare no independence requirement.
- **Ruling:** Kept. Independence for those records is still enforced by the engine. A per-dimension list there would record UNKNOWN for most dimensions and change several stored record shapes. The batch 4 change already stops semantic reviews from implying more than was observed.
- **Basis:** P1, P3. D49.

### m39. Responsible-stage map unused; registry findings not classified

- **Specification:** L3375: the responsible-stage map is mechanically derived from each family's declared stage, and each registry finding is classified as terminal-only or premise-refuting, with premise-refuting findings invalidating from the responsible stage.
- **Application:** `RESPONSIBLE_STAGE_MAP` is a partial hand-written table, exported and not consulted by the Stage 30 registry check. Findings are not classified, and every registry problem blocks Stage 30. From batch 3, the blocked Stage 30 action names each defect that has no permanent regression, the stage where it was recorded, and the stage to reopen.
- **Ruling:** Kept. The operator is told exactly where to go back. Automatic premise-refuting invalidation is not built, because it would reopen accepted stages without an operator action.
- **Basis:** P1, P3.

### m46. Unused registry labels

- **Specification:** L3413: the stage operation registry is authoritative for each operation's completion, retry and target rules.
- **Application:** `completionPredicate`, `retryRule`, `targetSlotRule` and `requiredInputFamilies` in STAGE_OPERATION_REGISTRY are generated labels that no runtime code reads. From batch 4 the `independenceRequired` flag matches what the engine enforces.
- **Ruling:** Kept. Completion is decided by the stage gates, and retry and target rules by the reservation and retry logic in `workflow-engine.js`. The registry strings name them; they are not the enforcement.
- **Basis:** P3. D49.

### m50. Instruction sections held in two vocabularies

- **Specification:** Stage 08 holds one current instruction with its sections.
- **Application:** From batch 3 the Stage 08 gate requires exactly one current instruction record. The instruction's sections are captured twice: in the stage data under the specification's names, and in the record under a different set of names. No check compares them.
- **Ruling:** Kept. The defect that mattered (two current instructions) is fixed. Unifying the names would change the Stage 08 response contract and stored records. Trace coverage per mandatory requirement is enforced on the record.
- **Basis:** P3.

### m52. Resulting requirements version not written on resolutions

- **Specification:** L3744: a requirement resolution records the requirements version it produced.
- **Application:** From batch 4, a resolution is PROPOSED until the Stage 05 review bound to its exact record IDs and hashes accepts it (RESOLVED) or records a blocking finding (UNRESOLVED). `RESULTING_REQUIREMENTS_VERSION` is declared in the schema, but no runtime code writes or reads it.
- **Ruling:** Kept. The status that gates Stage 05 is now derived honestly from the bound review. The version a resolution belongs to follows from the scope of the accepted change that recorded it. Writing the field would change a derived record shape for no gate.
- **Basis:** P3. D49.

### m59. Focus after native tests

- **Specification:** the focus table: when a native result is ready, focus moves to the result heading.
- **Application:** After native tests finish, focus moves to the next required action. From batch 3, an "Automatic test results" panel sits directly after it.
- **Ruling:** Kept. Sections 39.11 and 39.12 keep the current state and the next action together in the first screen. Moving focus would scroll the next action away on a phone. The results are one step from the focused panel.
- **Basis:** P3.

### Stage 05 gate reason when a resolution's review has a blocking finding (batch 4, commit 80203bb5)

- **Correction to the record.** The message of commit 80203bb5 says no gate or message changed. One did. A requirement-set resolution whose Stage 05 review has a blocking finding is now set UNRESOLVED by the application. Because of this:
  - the Stage 05 gate now lists its existing reason "A requirement-set defect remains unresolved." ahead of the review-finding reason;
  - Stage 05 UNRESOLVED_CONFLICTS names that resolution.
- **What stays the same.** This was measured on the commit's own resolution journey (`verify-semantic-review-acceptance.mjs`, an accepted and a rejected review), comparing the current engine with the earlier rule restored through the verifier's two built-in faults. The following are identical before and after:
  - the gate result (not complete);
  - the next required action (RECONCILE_REQUIREMENT_SET, "Resolve the requirement review findings");
  - the current blockers (none);
  - the current state (READY_FOR_NEXT_OPERATION).
  The only differences are the added first reason and the UNRESOLVED_CONFLICTS entry.
- **Ruling:** Accepted. The reason is true: the resolution is unresolved until a review accepts it.
- **Basis:** P3. D49.

### Finished projects under projection contract /20 (batch 4, commit e242c28f)

- **What the application does.** A proposition whose evaluation is otherwise unchanged keeps the earlier registered projection contract id it was evaluated under. This applies only while all of the following hold:
  - an active Stage 30 delivery record is AUTHORIZED;
  - it has an active delivery attempt;
  - that attempt has a recorded human observation saying the files were received: an evidence record with source HUMAN_OBSERVATION and observed outcome RECEIVED, which the application writes only through its own delivery-evidence command.
  When these hold, opening a finished project under a later contract does not restate what the recorded delivery relied on. The release binding and the evidence chains stay as they were, and the delivery record is not withdrawn. Any other change to the proposition, a project without that recorded observation, or an unregistered id gets the current contract id as before.
- **What it does not change.** After the Stage 02 capability evidence expires, a refresh still withdraws the delivery record for future use, as before (`test-recoverable-history-expiry.mjs`, finished-project expiry case). Without the recorded human observation the rule does not apply: an authorization not yet used still goes stale on the contract raise and is withdrawn. A built-in fault without the recorded-evidence condition must be detected (same test, unused-authorization control).
- **Why this note.** The /20 contract text in `workflow-schema.js` (PROJECT_PROJECTION_DERIVATION_CONTRACT) does not describe this rule; this paragraph is its description.
- **Not tested.** Only a project finished under /19 is covered by a fixture. A project finished under /18 and opened directly by this build has not been tested.
- **Basis:** P1, P2. D61, D63.

## 2026-11-17: projects saved by an earlier live build

**Native results and test definitions from an earlier live build stay current.** A project saved by a build that has been live must open after an update. A finished project stays finished, and a project keeps its progress wherever the earlier result is what the current build would compute.

- A native test result recorded by the application counts as current when its build identity is the current build or a build listed in `PREVIOUSLY_LIVE_BUILDS` (test-runtime.js), and every other identity field matches exactly.
- For an earlier build, the result must have completed with a real outcome. A failed execution is not kept: the application runs it again, because the batch 1/2 build classed some input-type failures differently.
- For an earlier build, the definition must be on an operation registry that build accepted, and may use no operation whose meaning changed since that build. For the batch 1/2 build it may read only artifact bindings.
- A test definition saved under an earlier operation registry is supported only under the same conditions, through `PRIOR_OPERATION_REGISTRIES`.
- Any other build identity or registry is refused as before. Nothing is taken from project data.

**Release duty.** Every release must do three things before merging:

- add the build identity of the build it replaces to `PREVIOUSLY_LIVE_BUILDS`, with the operations changed since that build;
- add the replaced operation registry to `PRIOR_OPERATION_REGISTRIES`, when the release changes the current registry;
- open a project saved by the live build and confirm it is not refused and a finished project stays finished.
