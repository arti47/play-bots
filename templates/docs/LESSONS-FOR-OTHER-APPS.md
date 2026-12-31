# Lessons for other apps — problems found and how they were solved

A shared list that travels from app to app with `play-together-prompt.md` and the play-bots **game-tester**. The newest copy ships in play-bots (`templates/docs/`); `play-bots init` puts it in a project's `docs/` if it has none, and the tester merges new patterns in before each run. Each app played adds its lessons, so problems people catch (and bots miss) improve every app.

**Apps so far:** Dragonbane player (coached games 2026-12-26 → 2026-12-30, the testing-guide checklist run and the bot checks).

Each problem is written so it can be looked for in **any** app, not only the one it was found in.

How to use it on another app: go through **Part 1** (the patterns) screen by screen and ask each "check" question. **Part 2** has one log per app, the evidence behind each pattern. **Part 3** says how to add to the file.

**Bot or person?** 🤖 = a script can check it (counts, sizes, reloads, closing dialogs, duplicates, overlaps). 👤 = needs a person or an AI tester playing from the screen (understanding, expectations).

---

## Part 1 — Patterns to check in any app

### A. The first step must be obvious
| Pattern | What happened here | Fix | Check in another app |
|---|---|---|---|
| 👤 **Ask for the goal before the details** | The app asked *where are you?* before the player had a goal. *"Why don't I have a quest?"* | With no goal yet, the screen asks for the goal first; the next step stays quiet until then. | On an empty start, does the app ask the one question everything else depends on? |
| 👤 **Say what a word means where it first appears** | *"The quest and scene are the same thing?"* | One short line on each: *A scene is one place and moment* · *A quest is a goal you tick done*. | List every term a newcomer meets on the first three screens. Is each one explained there? |
| 👤 **An empty screen says how to begin** | *Between scenes* was shown before any scene had happened. | *Your adventure starts here* until the first one. | Does the empty-state wording fit the very first visit, not only later ones? |
| 👤 **Help with a blank box** | *"How to know what to type?"* | Every free-text box gets an **Idea** button (official random words) and a pattern line (*Doing ___, and I expect ___*). | For every text box: would a stuck user know what to write? Is there an example or a generator? |

### B. One obvious next step
| Pattern | What happened here | Fix | Check |
|---|---|---|---|
| 🤖 **One bright button per moment** | Several filled buttons on one screen, so the eye didn't know where to go. | Only the next step is filled; the rest are outlined. | Count the filled / coloured buttons on each screen. More than one? |
| 🤖 **Every result ends with a way on** | After a roll or an answer, the only choice was ✕. | Every result ends with **Continue** (and an optional *So what happens?* box). | After each result, dialog or error: is there a forward button, not only close? |
| 👤 **Keep the action where the hand is** | *"Very strange to have to click up there"*: the player had to scroll to the top card to update the story. | A **Now** chip in the bar at the bottom. | Is any frequent action only reachable by scrolling away from where play happens? |
| 🤖 **One line above the first button** | Dialogs opened with 30–47 words before the first button. | One lead line; the rest folded under *Why?* (≤ 25 words). | Count the words above the first button in every dialog. |
| 👤 **Order of buttons = order of use** | A big Continue sat above the push choices, so it looked as if you had to tap it first. | Push choices first, then *Continue without pushing*; the turn waits for the choice. | Does the most prominent button come last, after the choices it follows? |
| 🤖 **End states stop play** | A hero at 0 HP (dying, or dead in a simulation) was healed to full by a rest, and *Try something* stayed the main button after death. *(found by the tester agent 2026-12-30)* | No rest or roll at 0 HP (the screen says why); a dead hero's main button is *New hero*. | Put a character in each end state (dying, dead, finished, out of resources): can every button still act as if nothing happened? |

### C. Don't lose the user's work
| Pattern | What happened here | Fix | Check |
|---|---|---|---|
| 🤖 **Save half-done work** | A hero being built was lost on reload. | Saved after every change; *Carry on / Start again* on return. | Reload mid-form, mid-wizard, mid-dialog. What is lost? |
| 🤖 **Write a result the moment it happens** | A check's answer was only saved when a later button was tapped. | Written as soon as it is rolled. | Is anything held only in memory until a "done" button? |
| 🤖 **Closing a question changes nothing** | Closing *Who is in this story?* (✕ / Escape) counted as one of the answers. | Closing keeps everything as it was. | For every dialog: does ✕, Escape or tapping outside do anything except close? |
| 👤 **Don't spend a limited resource for nothing** | A rest that healed nothing still used up the once-per-shift rest. | It says *nothing to heal* and asks *Rest anyway?* | Can a user waste a once-only action without being warned? |
| 👤 **Owed things stay visible** | A free reward owed at a milestone vanished if the picker was closed. | It stays on the main card until claimed. | Is anything the user is owed shown only once? |
| 🤖 **Two devices at once** | Two phones changing the shared story at once wiped one change. | Saved part by part; each phone sends only what it changed. | Edit the same shared thing on two devices offline, then reconnect. |
| 🤖 **Typed words in an open dialog** | A reload while New scene was open lost what was typed. | Kept as you type; the dialog reopens with its words after a reload. | Reload with a half-filled dialog. |

### D. Each thing in one place, with one name
| Pattern | What happened here | Fix | Check |
|---|---|---|---|
| 🤖 **One name per thing** | The same screen was called Adventure / Story, Rules / Book, Combat tracker / Fight. | Use the tab's name everywhere. | List every name for each screen and feature. More than one? |
| 🤖 **No twin buttons** | Two buttons on one screen did the same thing; two 💡 buttons had different labels. | One button each, same label. | Look for duplicates on the same screen. |
| 🤖 **Deleting must be findable** | *"The story can't even be deleted"*: the button was folded under More, and More disappeared during a fight. | Also in the help dialog and in Settings. | Can every destructive or "start over" action be reached from every state, including mid-task? |
| 🤖 **A docked card mustn't cover the screen it duplicates** | The *Your turn* card covered the fight tracker that already had the same buttons (the whole screen at 320 px). | Hidden on that tab. | Do floating or docked panels cover the content on small screens? |

### E. Look and feel on a real phone
| Pattern | What happened here | Fix | Check |
|---|---|---|---|
| 🤖 **Every input gets the theme** | One unstyled text box showed black with small system text, and iPhone zoomed in when it was tapped. | Base style for every input; 16 px text. | Search for inputs without the app's class. Is every input at least 16 px (iOS zooms below that)? |
| 🤖 **Zoom** | Accidental zoom on taps. | Owner chose no zoom; text still follows the phone's text-size setting. | Decide on purpose, then test double-tap and pinch. |
| 🤖 **Whole words at 320 px** | Long skill names broke mid-word in narrow tiles. | A step smaller (≥ 13 px) below 380 px. | Sweep every screen at 320 px and at 200% text. |
| 🤖 **Hidden must mean hidden** | Rows marked hidden still showed because a style rule overrode `hidden`. | `[hidden] { display: none }` for those classes. | Search CSS for `display:` on elements that use the `hidden` attribute. |
| 🤖 **Decorations over text** | Gold corner swirls float over text when a dialog scrolls or the keyboard opens. | Decorations drawn behind the content. | Scroll every dialog with the keyboard open. |
| 👤 **Real phone before release** | A headless browser can't show the status bar, autofill, the keyboard or the save sheet. | `docs/REAL-PHONE-CHECKLIST.md`. | Keep a short checklist for a real iPhone and Android phone. |

### F. Words the app writes for the user
| Pattern | What happened here | Fix | Check |
|---|---|---|---|
| 🤖 **Names with nicknames** | *Joruna "Skinflint"'s mission*. | Use the name before the quote in possessives. | Test generated sentences with odd names: quotes, apostrophes, very long names. |
| 🤖 **Capitals in generated sentences** | After a push: *— joruna "Skinflint" attempts…* | Sentences no longer lowercase a name; the push is said in its own clause. | Read every generated sentence where a name starts it or follows a dash. |
| 👤 **Say what a number is** | *INT · ≤ 5*: the 5 is the skill level, which isn't said. | *Roll 5 or less*; story lines say *rolled 12, needed 5 or less*. | Every number on screen: is its meaning written next to it? |

### G. Fit the user, then check with them
| Pattern | What happened here | Fix | Check |
|---|---|---|---|
| 👤 **Ask the level, then check it later** | The phone was set to the expert level for a beginner. | After two sessions the app asks once whether the level fits. | Does the app ever check that the setup chosen on day 1 still suits the user? |
| 👤 **Random help should be automatic where the rules say so** | *"There should be some random chance of this happening, instead of me clicking a button for trouble."* | Extreme oracle answers roll the twist words by themselves. | Is the user made to trigger something the design means to happen by itself? |
| 🤖 **Practice mustn't count** | The tour's practice roll was written into the real story. | Not written; the result says *Practice roll*. | Does a tutorial leave anything in real data? |
| 👤 **Stay true to the source rules** | Each fix was checked against the official rules; nothing was invented. | Only official tables are used for ideas. | For a rules-based app, is every number and table from the source? |

---

## Part 2 — Logs, one per app

### Dragonbane player (2026-12)

Status: ✅ fixed (version) · ⏳ open.

| # | Problem (the user's words where there were any) | Solution | Status |
|---|---|---|---|
| 1 | Text box unthemed and small; iPhone zoomed when it was tapped | Base style for all inputs, 16 px | ✅ v112 |
| 2 | *"What do I put in What's going on?"* | 💡 beside each New scene box (official Inspiration table) | ✅ v114 |
| 3 | Page zoomed on taps | No zoom (owner's choice) | ✅ v115 |
| 4 | Didn't know to tap Quests | The scene's goal can become a quest; *Make this a quest* | ✅ v116 |
| 5 | *"The quest and scene are the same thing?"* | One line explaining each | ✅ v117 |
| 6 | No routine for running a scene | Guided routine with the official oracle | ✅ v118 |
| 7 | *"The follow-up is not very intuitive"* (after a roll) | *So what happens?* + Continue; Dragon / Demon twist | ✅ v119 |
| 8 | Same after an oracle answer | Question repeated, *So what happens?*, Continue | ✅ v120 |
| 9 | *"Why do I roll Look for trouble?"* / *"there should be some random chance"* | Extreme answers roll twist words by themselves; renamed *Surprise me* | ✅ v121 |
| 10 | Surprise me dialog had no way on | Same ending as the oracle | ✅ v122 |
| 11 | A new hero landed in the last hero's story | Own empty story per new hero | ✅ v123 |
| 12 | A hero being built was lost on reload | Draft saved; Carry on / Start again | ✅ v124 |
| 13 | A scene check was lost on reload | Written at once | ✅ v125 |
| 14 | Two phones overwrote each other's story changes | Saved part by part | ✅ v126 |
| 15 | Turn card covered the fight tracker | Hidden on the Fight tab | ✅ v127 |
| 16 | Abilities with a cost couldn't be used | *Use · n WP* button | ✅ v127 |
| 17 | A rest could be wasted | Warn and ask | ✅ v128 |
| 18 | An owed reward could vanish | Stays on the card | ✅ v129 |
| 19 | Closing a question changed the story | Closing changes nothing | ✅ v130 |
| 20 | Hidden boxes showed in New scene | `[hidden]` honoured | ✅ v131 |
| 21 | Hidden search rows showed | Same | ✅ v132 / v139 |
| 22 | Several bright buttons at once | One per moment | ✅ v133 |
| 23 | Several names for one screen | Tab names everywhere | ✅ v134 |
| 24 | Twin buttons | One each | ✅ v135 |
| 25 | Too many words before the first button | One line + *Why?* | ✅ v136 |
| 26 | *"The story can't even be deleted"* | Also in help and Settings | ✅ v137 |
| 27 | Wrong level, practice counted, mixed stories | Level check, practice not saved, separate stories | ✅ v138 |
| 28 | Words broke mid-word at 320 px | Smaller text in narrow tiles | ✅ v139 |
| 29 | Things only a real phone shows | Real-phone checklist | ✅ doc |
| 30 | A lost fight never ended (looked like a slowdown) | Fight ends when all heroes are dead | ✅ v140 |
| 31 | *"Why don't I have a quest?"* / *"why isn't the quest given before I start the scene"* | Mission asked first | ✅ v141 |
| 32 | *"How to know what to type? Repetition of the info above?"* | *What happens next?* + pattern line | ✅ v142 |
| 33 | Second quest ticked by default | Unticked when one is open | ✅ v142 |
| 34 | *Between scenes* before any scene | *Your adventure starts here* | ✅ v142 |
| 35 | *Joruna "Skinflint"'s mission* | Name before the nickname | ✅ v142 |
| 36 | *"For all of such text boxes... can add the hint feature"* | 💡 Idea on every free-text box | ✅ v143 |
| 37 | *"Very strange to have to click up there"* | **Now** chip in the bottom bar | ✅ v144 |
| 38 | Reload with New scene open loses typed words | Words kept as you type; the dialog reopens after a reload | ✅ v145 |
| 39 | *"Formatting very weird"*: corner swirls float over text | Swirls drawn behind the content | ✅ v145 |
| 40 | *What happens next?* and its hint read as two headings | How-to is a quiet line inside the label | ✅ v145 |
| 41 | Big Continue above the push choices | Push choices first, then *Continue without pushing* | ✅ v145 |
| 42 | *INT · ≤ 5* doesn't say 5 is the skill level | *Roll 5 or less · INT* | ✅ v145 |
| 43 | Story lines: *"Skinflint"'s*, lowercase *joruna* after a push | Possessive drops the nickname; push line keeps the capital | ✅ v145 |
| 44 | *Make this a quest* offered while a mission is set | Not offered while a quest is open | ✅ v145 |
| 45 | The big round button says **Scene** while the mission box waits | The round button says **Mission** | ✅ v145 |
| 46 | A hero at 0 HP is healed to full by a shift rest (dying: seen in play; dead: simulated) | No rest at 0 HP; the rest says why | ✅ v145 |
| 47 | After death, *Try something* stays the main button | *New hero* is the main button; rolls and rests refused | ✅ v145 |
| 48 | In a fight, falling to 0 HP and most death rolls aren't written into the story | A blow while dying writes a failed death roll | ✅ v145 |
| 49 | Several death rolls in one turn | One death roll per turn in a fight | ✅ v145 |
| 50 | Three-phone game: a hero sometimes missing from the GM's party (seed 72271, cause unknown) | — | ⏳ |
| 51 | 200% text: the compact hero strip cuts HP/WP to "13/1" | Not reproduced; the sheet header now wraps at 360 px | ✅ v145 |

---

## How the problems were found (method worth reusing)
1. **Coach a real person through one whole game**, one step per message, from a fresh start. Their own words ("huh?", "very strange…") point at the problems. Write each one down at once.
2. **Run a written checklist** (`docs/game-app-testing-guide.md`) across every screen at 390 px and 320 px, in light and dark.
3. **Reload in the middle of everything**: forms, dialogs, checks, fights.
4. **Two devices at once, offline**, then reconnect.
5. **Long play** by bots (20 sessions). A "slowdown" turned out to be a fight that never ended.
6. **A tester agent** (the play-bots `game-tester` skill; first built as Dragonbane's own) runs everything in a fixed order and asks each lesson's check question; a read-only checker rejects any finding without evidence. Its first run found the end-state problems above, which no bot had reached.
7. **For each fix:** a test that fails with the fix undone, then the full suite, picture comparison and old saves.

---

## Part 3 — How to add to this file (for the next app)

1. **A finding that matches a lesson:** add the app's name and one line under that lesson's "What happened here", e.g. *(Other app: the signup form lost its words on reload.)*
2. **A new finding:** add a row to the right group in Part 1: the pattern (general, no code or game rules), what happened (the player's own words in quotes), the fix, a one-line check question, and 🤖 or 👤. Start a new group if none fits.
3. **A lesson an app already gets right:** note it as *passed in: App name*. A lesson every app passes can shrink to a one-line "known good".
4. **A log for the app** under Part 2: every problem, the player's words, the solution, and ✅ (version) or ⏳.
5. **No private details:** no real names, accounts, emails or save contents beyond short quotes of what the player said.
