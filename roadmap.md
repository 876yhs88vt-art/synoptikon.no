# Production ingestion recovery
- [x] Diagnose the paused job using schedules, execution logs and ingestion settings.
- [x] Publish the tested fix and restore the active half-hourly schedule.
- [x] Identify the cancellation cause: the cloud cancels background work ~30 s after the scheduler response.
- [x] Make runs finish within a 24 s deadline with resumable batches and refreshes; keep the lease and failed/paused locks.
- [x] Track and label last successful run separately from last saved news update.
- [x] Publish, add the 5-minute queue schedule, complete one production run (22:00 UTC) and verify the next scheduled run (22:05 UTC).

# Clean public URLs
- [x] Omit default filter/view parameters while preserving nondefault and legacy links.
- [x] Point page metadata and sharing images at the primary domain.
- [x] Verify navigation, legacy links and metadata on all three pages (25 tests and browser checks passed).

# Card design update (24. nov)
- [x] Source column left of each article row, with a clickable explanation of the stated source.
- [x] Group rows that state the same source; keep unknown and in-house sources ungrouped; stable order.
- [x] Larger raised place/topic labels overlapping the card top edge, with per-topic colours and physical depth.
- [x] Weak blue card surface, thin blue-grey border, soft shadow, discreet row dividers.
- [x] Responsive checks at 1280/768/390/320 px and keyboard open/close of the source explanation.
- [x] Publish the new design to synoptikon.no (user approved).
- [x] Lift the ingestion pause so the front page fills again (resumed 24. nov 22:47, run completed, front page filled).

# Separate origin and cited sources
- [x] Implement versioned evidence, origin/authors, cited media, reporting and documents; preserve legacy results.
- [x] Validate three original articles, add 18 regression tests (117 total passing) and check preview.
- [x] Publish, requeue last three days and verify all three examples through the 23:17 UTC automatic run and the live archive; normal news ingestion succeeds with no pending analysis.
- [x] Enqueue 404 additional legacy results from the last three days without removing old evidence; background completion remains in progress, not yet claimed complete.

# Agency credits and origin-owned reporting
- [x] Inspect original agency credits and the ambassador article before changing classification (NTB-TT, NTB-Reuters, NTB-AFP, NTB-Ann Fredriksen).
- [x] Correct agency/person roles and origin-owned references without losing external sources or grouping; 30 new regression tests, 147 total passing.
- [x] Publish, requeue 133 affected articles through the automatic source queue; no affected old assessments remain. All five examples rechecked at 23:32 UTC and verified live in archive/mobile front page; ordinary news ingestion succeeded at 23:32 UTC with pending analysis 0.

# Precise source-display wording
- [x] Clarify unnamed-journalist status and actor-owned information in shared source explanations; preserve compact cards and stored analysis.
- [x] All 147 existing tests pass; preview and published front/archive verified on five real articles each, with mobile overflow and runtime checks. No article reprocessing or source-identity changes.

# Source origin and stable groups (28 Nov)
- [x] Inspect Moscow, Minde, Rauma and original newspaper credits.
- [x] Correct extraction and deterministic origin-first groups; improve compact/source rows.
- [x] Run regression tests and verify preview on real articles.
- [x] Publish, requeue last three days in bounded batches and verify live outcomes/counts (origin-first grouping, compact rows, «Aktuell dekning» and the sort control are live on synoptikon.no).

# Shared angle variants and comparison (28 Nov)
- [x] Trace headline-tone labels, origin groups and angle-summary generation through the current refresh pipeline.
- [x] Build shared angle variants from documented origin and normalized headline, preserving meaningful evidence differences and composite credits.
- [x] Generate and validate «Hva avisene vektlegger» from the same groups, with safe group-data fallback and media-membership checks.
- [x] Show variants consistently in compact, expanded and archive views; correct the NTB variant count and media links.
- [x] Add MDG/UD and evidence-difference regressions; all 212 tests pass and the budget card is checked in preview.
- [x] Recompute MDG and UD through normal processing, publish, fix the 240-character run failure and verify the four-media comparison in production.

# Remaining operational follow-up
- [ ] Verify the budget card's final placement on the live front page after the refresh.
- [ ] TV 2 article whose text could not be read: origin evidence may stay incomplete until the page can be parsed; the UI now states this accurately.
- [ ] After publication, let the automatic minute queue reassess older articles marked «vurderes»; the four named examples are complete.

# Concrete development cards (28 Nov)
- [x] Qualify each article as current, background, outside or pending with an auditable reason; re-evaluate roles before refreshing titles.
- [x] Use qualified current articles consistently for coverage, source radar, ranking, blindspot, latest article and the three-hour angle-selection window on front page/archive.
- [x] Show same-text groups and coverage explanations without implying independent confirmation; preserve distinct agency versions and composite credits.
- [x] Complete source-evidence details, zero-character access wording and legacy/unknown evidence labels without journalist names.
- [x] Standardize card hierarchy and update Metode & kriterier with the exact active rules and period labels.
- [x] Add UD, MDG, Norse and Malmö/Köln regressions plus role, window, grouping, source-evidence, archive and accessibility tests.
- [x] Recompute the four named cards through the normal refresh path and verify compact/expanded desktop/mobile preview; 200 tests pass.
- [x] Publish and verify all four live cards, the updated method page and the next automatic queue run at 22:53 UTC (six more events completed).

# Unified cards and emphasis descriptions
- [x] Diagnose three visibility/count gates and malformed model group references; add ordinary bounded backfill. Real sample: 5/7 stored descriptions; Rauma and Holmestrand show honest status pending valid output.
- [x] Stable shared article columns, unified same-incident list and separate current-period counts/credits.
- [x] Instrument Sans, keyword frames, matching reading sizes and three filter rows.
- [x] Existing tests and preview checks at 360/390/768/1440, including real example cards.
- [ ] Publish updated ordinary backfill before remaining missing descriptions can be regenerated automatically in production (publication not requested this turn).

# Original article identity
- [x] Persist publisher/stable article identity; leased RSS save updates existing content/current URL and requeues changed articles.
- [x] Merge existing URL aliases before grouping, analysis and compact selection; preserve independent articles and source evidence.
- [x] Holmestrand ezK87Q: one active original, two internal aliases; exactly one row on front/archive/390px, five publishing media unchanged. 227 tests pass; ordinary hourly run completed in 18.4 seconds (10 processed, 6 refreshed).
- [ ] Publish the updated article-identity application code (not requested this turn).

# Five presentation refinements (29 Nov)
- [x] Capitalize the existing intro without changing its remaining wording.
- [x] Separate geography, sorting, density and blindspot into four left-aligned rows.
- [x] Add 6 px above keywords and limit only the left-aligned comparison paragraph on desktop.
- [x] Keep the source-group toggle below its entries, preserving focus, arrow and expanded state.
- [x] Verify real cards at 1280/838/390 px, archive controls and keyboard group expansion; 34 relevant tests pass. Changes remain unpublished.

# Glass surfaces and action lines (29 Nov)
- [x] Add restrained glass density controls and source explanations with solid fallback, clear selection and focus.
- [x] Persist validated three-part Gemini action lines through ordinary leased refresh; retain keyword fallback. Schema verified and real Netanyahu line saved/read back; incomplete source-attribution output safely falls back.
- [x] Verify proposal, disagreement and attributed-claim rules plus desktop/mobile reading, focus and scrolling at 1280/390 px. Ordinary full refresh hit its deadline and kept titles queued as designed; application changes remain unpublished.

# Floating light-glass front-page controls
- [x] Shared four-row glass controls and light sliding density capsule; preserve existing state and data.
- [x] Floating desktop controls and mobile filter panel after the top controls leave view; fixed overlay leaves document layout unchanged.
- [x] Denser source glass, fallback and reduced-motion handling; verified shared selections, focus, colored tabs through glass and no horizontal overflow in Chromium/WebKit at 1280/838/390 px. Preview only; not published.

# Liquid Glass control buttons
- [x] Apply convex pill surfaces, optical highlights, pointer-following glare and tactile press states to all four control rows without changing news cards.
- [x] Verify all selections, keyboard toggles, pointer glare, scrolling, mobile panel, reduced motion and no overflow in Chromium/WebKit at 1280/838/390 px; three sorting tests pass. Preview only; not published.

# Shared glass and visible-list controls (29 Nov)
- [x] Derive the bottom article-list action from visible entries and open groups; synchronize compact reset with density controls.
- [x] Remove the enclosing top-control surface and share explicit glass material between control buttons and card frames.
- [x] Test grouped/ungrouped selections, keyboard focus, mobile layout and shared-material propagation; 241 tests pass. Real four-media group reset, Holmestrand remaining-hidden selection, archive and 838/1280/390 px checked without browser errors. Preview only; not published.

# S–V–O action-line refinement
- [x] Make both SVO arrows visibly dashed and centered; real Kushner preview verified at 838/390/320 px, wrapping before each arrow, no overflow/errors; 10 action-line tests pass. Not published.
- [x] Share arrow-linked action fragments with mobile-safe wrapping and S/V/O data fields.
- [x] Strengthen Gemini sentence/actor instructions and add Kushner regression; 243 tests pass.
- [x] Regenerate the real Kushner event through leased ordinary refresh (11.5 seconds); verified saved S/V/O on 1280/390/320 px, arrow attachment, Saken, keyboard and no overflow/errors. Comparison exceeded 240 characters and was safely rejected; separate delayed refresh remains queued. Application changes not published.

# Position-aware optical buttons
- [x] Shared blue/indigo rail, sharp white labels and a clear refracting rim for density, list actions and top controls; keep texts/actions and four rows.
- [x] Inspect the supplied optical reference; extend the clear lens past the rail and emphasize its top-edge reflection without changing page/card styles.
- [x] Verify midpoint lens colours in Chromium/WebKit, stationary text, real list flow, 1280/838/390px, keyboard focus and reduced motion; 9 regression tests pass. Not published.

# Remove floating filter menu
- [x] Remove scroll observers, duplicate filter menu and fixed positioning; preserve normal four-row controls and optical button design.
- [x] Verify down/up scrolling at 1280/838/390px: exactly one menu, original position restored, 32px news gap, working geography/density/blindspot; 9 tests pass and no browser errors. Not published.

# Single petrol–indigo density lens
- [x] Limit the refinement to Kompakt/Utvidet: one shared petrol–indigo rail, stationary white labels and one oversized lens with a position-aware enlarged copy of the rail at its curved rim.
- [x] Chrome/Chromium and Safari/WebKit show matching raised rail edges through the rim at midpoint; one rail/lens, identical label/rail coordinates throughout switching, petrol/indigo colour tracking, mobile/focus/reduced motion verified; 9 tests pass. Only this control changed; not published.

# Clear density-lens refinement
- [x] Remove centre tint and parallel lens contours; replace the rim's rail edge with a mildly refracted same-source copy, one top highlight and a soft shadow. Density control only.
- [x] Normal-size Chromium/WebKit checks: clear centre, one top reflection, smoothly blended end refraction visible at rest/midpoint, identical label/rail coordinates, working toggles/mobile/reduced motion; 9 tests pass. Only density styling changed; not published.

# Geometric blue density refraction
- [x] Replace only the density rail with saturated blue and a moving sharp SVG contour: 16 px outside, 11 px at the inner edges, 24 px at the centre; keep clear glass and stationary labels/click areas.
- [x] Both positions visually verified at normal size in Chromium/WebKit: sharp continuous 16/11/24 px blue contour, 36 px lens, fixed label/click coordinates; keyboard and 390 px mobile pass, no runtime errors, 9 regression tests pass. Not published.

# Density edge corrections
- [x] Remove the white active-label underline in both modes and hover states.
- [x] Keep the blue contour broad through the lens and confine its 11 px pinch to the outermost 4 px at each edge; both positions verified in Chromium and WebKit at 100% zoom. Not published.

# Blue slider density switch (reference bottom-left)
- [x] Light grey rail, blue stripe from the left end to a round tip near the bubble centre; 14 px stripe pinches to 11.5 px at the glass edge, widens to 17.5 px inside.
- [x] Clear 36 px bubble with one contour, short top-left highlight; labels on own layer, dark over grey and white over blue; both positions checked in Chromium/WebKit. Not published.

# Fewer filter rows (29. nov)
- [x] Remove the Kompakt/Utvidet control; cards stay compact by default.
- [x] Remove the Flest aviser/Sist oppdatert control; «Sist oppdatert» is the default order.
- [x] Keep legacy ?expanded=true and ?sort=dekning links working while default URLs stay clean.

# Three-way coverage filter (29. nov)
- [x] Row two becomes Alle / Mest dekket / Minst dekket with the same option width as row one.
- [x] Keep legacy blindspot links working; verify on Forside, Arkiv (selected date) and mobile.

# Mandatory S–V–O regression repair (29. nov)
- [x] Trace the newest front-page card through Gemini, validation, storage and rendering; audit all visible cards (112/130 initially invalid).
- [x] Require subject/verb/object, retry invalid output from «Saken», and remove the public keyword fallback.
- [x] Repair the affected card through the leased pipeline, queue other affected cards, and verify both arrows after reload in compact/expanded mobile views.
