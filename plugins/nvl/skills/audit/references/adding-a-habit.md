# Adding a habit

When `/retro` looks back over a session, or the user asks to add a habit, look for a habit that the catalogue does not hold yet, the general one or the project's.
The catalogue covers most of what sessions show by now, so most look-backs find none: propose a habit only when one passes every point below, and otherwise say nothing about it.

- **What qualifies.** The habit shows in the code that an assistant writes.
  It runs counter to how the user wants code written.
  The user corrected it more than once, or it was obvious in hindsight.
  A one-off mistake is an issue, and a habit of conduct or of prose, which does not show in code, is a rule.
- **As general as it holds.** State what the assistant does, not what it did in the session: no names, values or cases from the session's code.
- **One already here.** Read the indexes, `habits.md` next to this file and the project's `audit/habits.md`, then the entries of the habits that the session's case may belong to.
  If it belongs to one of them, add nothing, not even an example: the entries' examples are enough for a subtask to recognise a case.
- **Ground it in what is known.** Most habits are a code smell, a design principle broken or an anti-pattern that the literature already names, as in Fowler's *Refactoring*, Ousterhout's *A Philosophy of Software Design*, Meszaros's *xUnit Test Patterns* or Evans's *Domain-Driven Design*.
  Name the established concept and its source, and say where the habit differs from it.
  If it fits one already in the catalogue under another name, it is that habit, not a new one.
  If nothing known fits, say so: the habit may still be real, but say why.
- **General or the project's.** A habit that holds beyond the project goes to the general catalogue, if the `public-text` rule allows it there: the general catalogue is public.
  A habit goes to the project's catalogue if only the project's code shows it.
  It also goes there if its examples rest on a private repo or a detail of a client's.
- **An entry** is a new file, `habits/<id>.md` in the catalogue, headed ``# <Name> (`<id>`)``, with the habit's name and its ID, a word or two that the user agrees to.
  Under the heading, a "Known as" line names the established concept, as above.
  It gives what the assistant does, what the user wants instead, why it fails, its examples, what is not the habit and the question that decides a candidate, as the existing files do.
  If a finding may have no input that the code gets wrong, the entry also says how a candidate is verified.
  A new habit also gets a row in the index, `habits.md`, after the rows of its group: its ID, its name, what the assistant does in a line, the concept it is known as, in a few words, its group, whether it bears on an issue's request, and what it applies to: code, tests, comments, or more than one of them.
- **The user's call.** Draft the entry and its row in the reply, rendered, and add them only once the user says yes.
- **Where the files live.** The general catalogue is part of this skill, in `references/` of its source repo; a project's additions are in its settings directory.
  An installed copy of either, such as a plugin cache or a copy that a workspace provisions, is replaced on its next update, so never edit it there.
  Hand an addition to the general catalogue to the `contribute` skill, which files an issue for it in the source repo and offers a session that adds it.
  Make an addition to the project's in a clone of the repo that holds its settings, pull first, commit and push; if this session has none, give the user the entry to add there.
