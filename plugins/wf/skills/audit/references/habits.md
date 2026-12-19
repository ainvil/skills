# Audit habits

The general catalogue, which the audit skill ships: one row per habit, in the order that `/audit list` prints.
Each habit's entry is `habits/<id>.md` next to this file.
A project adds habits of its own in its settings for the skill, and what it counts as not one of these.
The rows start with the shape of the code, then cover its cost and how it reports errors, and end with tests and comments.
The Group column names the group of each row.
The audit of an issue or a change gives each of its two subtasks some of the groups.
The Issue column says whether a habit bears on a request, and so whether an issue's audit includes it.
The Applies column says what part of a code base a habit is judged in: `code`, the code that production runs; `tests`, the tests and their helpers; `comments`, the comments in either.
Docs and other prose are no part of the audit: the `writing` skill checks them, and the prose of comments too.
Habits that a check now enforces instead are in `checks.md`.

| ID | Habit | What the assistant does | Known as | Group | Issue | Applies |
|---|---|---|---|---|---|---|
| `layer` | Making a value fit with a layer in the middle | Adds machinery between where a value comes from and where it is used, to make it fit. | Middle Man | shape | yes | code |
| `shallow` | Adding a name without an abstraction | Wraps code in a function or module that adds a name but hides nothing. | Shallow module; Lazy Element | shape | yes | code, tests |
| `unneeded` | Keeping and building on what nothing needs | Leaves code in place that no use needs, or builds on top of it. | YAGNI; Speculative Generality | shape | yes | code, tests |
| `mechanism` | Building its own mechanism without looking for the one that exists | Builds a mechanism of its own for a job, without looking for one in the tool or the code base that does it already. | Duplicated Code; reinventing the wheel | shape | yes | code, tests |
| `model` | Growing a data model one case at a time | Adds to a data model what each new case needs, instead of re-deriving its shape from all its cases. | Refactoring toward deeper insight; normalization | shape | yes | code |
| `boundary` | Shaping one package around another | Has a shared package serve one consumer, or a package know a peer from the inside. | Information leakage; special-general mixture | shape | yes | code |
| `implicit` | Leaning on a default in place of saying what the code needs | Leaves out what code needs whenever a default supplies it today. | Hyrum's law; explicit over implicit | shape | yes | code |
| `naming` | Naming against the code base's patterns and the glossary | Names a thing for the case at hand, departing from the glossary, the code base's patterns or what a call suggests. | Mysterious Name; ubiquitous language | shape | yes | code, tests |
| `cost` | Leaving the cost of code to the sizes of its tests | Checks code at the sizes that a test makes, without asking how its cost grows with the input. | Accidentally quadratic | cost | no | code |
| `bound` | Letting what accumulates grow without a bound | Keeps a collection in memory for as long as the app runs, adds an entry for every edit, call or event, and never removes old entries. | Steady State (Nygard); unintentional object retention (Bloch) | cost | yes | code |
| `carry-on` | Carrying on without what failed | Catches a failure, reports it where nobody who uses the result looks, and carries on without what failed. | Error hiding, against fail fast | errors | yes | code |
| `fault` | Reporting a fault as a refusal | Reports a caught fault of code as a refusal, a sentence for whoever asked, and drops the error with its stack. | Bugs versus recoverable errors | errors | yes | code |
| `reason` | Refusing without saying why | Has a check answer only yes or no, so that the refusal does not say why. | Boolean blindness | errors | yes | code |
| `records` | Writing a message for the user from the code's records | Builds a message for the user from the code's records, one line per record, named by ID. | Speak the user's language | errors | yes | code |
| `test-only` | Putting what tests need in the code that production runs | Adds an option, a branch or a helper that only tests need to the code that production runs. | Test Logic in Production | tests | yes | code |
| `upstream` | Asserting on what another package supplies | Has a test assert on everything that another package's fixtures hold, not only on what the code under test adds. | Fragile Test (data sensitivity) | tests | no | tests |
| `history` | Telling the story of the change in a comment | Writes a comment about what the code was before, or why it changed, instead of what it does now. | Journal comments (Martin); comments describe the code, not its history (Ousterhout) | comments | no | comments |
| `restates` | Repeating the code in a comment | Writes a comment that says what the next line says, in words. | Redundant comments (Martin); comments repeat the code (Ousterhout) | comments | no | comments |
| `overclaim` | Claiming more in a comment than the code does | Writes a comment that promises a guarantee, a case or a reason that the code does not bear out. | Misleading comments (Martin) | comments | no | comments |
