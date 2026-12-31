# LESSONS — game-tester (read before every run)

Rules the tester follows in this project. Add a row (with the owner's OK) when a run goes wrong.

| ID | Rule | Why | Check |
|---|---|---|---|
| L1 | Never say done, fixed or tested without evidence. State what was run and the result. List what was not checked. | Untested work was reported as finished | Report has a "Verified" and a "Not verified" line |
| L2 | Never invent facts, quotes, sources, links, page numbers or API methods. If unverified, say so. | Made-up facts and sources | Each claim traces to a source opened in this run |
| L3 | Reread the spec and lessons before starting and before delivering. Earlier instructions stand until the user changes them. | Format drift, repeated mistakes | Spec compared line by line at review |
| L4 | Change only what was asked. List other problems as suggestions; do not fix them. | Unrequested edits | Diff contains only requested changes |
| L5 | Bots tap by hidden tags and never get confused: a clean bot run is not proof the app is easy. Ask every lesson's check question by reading the screen. | An owner found 8+ problems in one coached game that every bot run had passed | Report lists each lesson with passed / failed / not checked |
| L6 | A long run that times out or is cut short is "not verified", never "passed". | Background checks can be killed | Each command's exit / summary line quoted in the report |
| L7 | A check that sets game state in code (HP, death rolls, dice) is "simulated", not "observed". Only what happened through the screen, or in a saved transcript, is "observed". | A pilot report called a code-set death "observed"; the checker rejected it | Each "observed" finding cites a screen step or a saved log line |
