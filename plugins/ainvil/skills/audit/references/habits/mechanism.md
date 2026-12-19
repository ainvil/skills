# Building its own mechanism without looking for the one that exists (`mechanism`)

**Known as.** Duplicated Code (Fowler, *Refactoring*); repetition (Ousterhout, *A Philosophy of Software Design*); reinventing the wheel.

**What the assistant does.** When a task needs a mechanism, such as a way to start a process, load code or reach a file, it builds one of its own.
It does not first look for one that already does the job, in the tool that it uses or elsewhere in the code base.
So it never weighs its mechanism against the existing one, and the code base ends up with two ways to do one job.

**What the user wants instead.**

- Before building a mechanism, look for one that already does the job: in the tool's reference and vignettes, and in the code base, its other repos included.
- If one exists, investigate the two rather than accept either, and determine which is better for the job.
- Then settle on one.
  Either the new case uses the existing mechanism, or the existing cases move to the new one.

**Why it fails.** An established mechanism often has thought and iterations behind it: cases that someone met and handled, and a shape that has settled.
A mechanism built anew lacks that refinement, so it is often worse, though it reads well and passes its tests.
That is not always so: a fresh approach can be better, and the existing mechanism may have been put there without much thought.
Without a comparison, nobody knows which holds.
And two mechanisms for one job stay side by side, so every reader learns both, and each change has two places to touch.

**Examples.**

- A helper that does a job for which the tool documents a mechanism, such as starting an app, loading a package or finding a file.
- Code that handles a case in one way when the code base handles cases of the same kind in another, such as where a kind of file lives and how code reaches it.
- A PR that adds a second way to do a job and says nothing of the first.
- A copy of a function from another repo of the code base, made because that repo does not export it, when exporting it would let both repos call one.
- A helper for a type that a dependency defines, which each package that uses the type writes for itself, such as a check of the type's values, the text that names a value, or a conversion that puts a value in JSON.
  The copies drift from one another and from the rules of the package that defines the type.
  That package could offer the helper with the type, or shape the type so that it needs none.
- A copy of what a sibling package draws, its markup and its styles, made because neither package can import the other, when the package that both depend on could offer it to both.
- A copy of a rule by which another package decides something, applied to what the copy can observe of the outcome, when that package could hand back what it decided.
  The copy goes stale when the rule changes, and it gets wrong each case in which what it observes does not show what the rule reads.
- A look that a part of the page takes from what it measures of the parts around it, such as the colour behind it, when the part that owns the look could set it for every part.
  The measurement guesses at what the owner decided, and it gets wrong each case in which what it can measure does not show that.
- An algorithm that the tool's own reference application already runs, such as when a chat compacts its history and how much it keeps.
  The assistant rebuilds it with rules of its own, or copies some of the reference's rules and makes up the rest, when it could have followed the reference whole.
- A conversion in the code that reads a tool's output, which undoes what the tool does by default, such as a word that a parser reads as a boolean, when the tool takes an option that does the job as the code needs.
- A conversion that each client of a server runs on what the server sends, to undo what a tool on the server does by default, such as the escapes that a formatter adds for a terminal.
  The server could have the tool leave them out, by the tool's option, or strip them with the tool's own function, as the value leaves the server.
  Instead each client keeps a copy of the conversion, and a fix that has the clients share one copy keeps a conversion that none of them needs.
- A second way for callers to tell the framework what they show, such as an option of the call that mounts a view, beside the call through which they already tell it what they show for another use, such as which parts to compute.
  Each caller then tells one fact through two calls, and the two can disagree.
- A message that a module shows in a place of its own, such as a box in the middle of its view, when the app's notifications, which the frontend shows as toasts, carry a message that has no place of its own.
- A handler of a key that does what the browser does for the key, such as one that reads the clipboard as the user presses the key for paste.
  The browser's own paste hands the page the clipboard with its event, while a page that reads the clipboard of its own accord gets it only once the user agrees.
- A parser of its own for a format that a maintained library already reads, such as CSS.
  Often nothing needs to read the format at all: the facts sit in a text that the code base writes from data, such as values that the code writes out as CSS rules.
  A check can then read the data before it becomes text.
- A second implementation of one of the package's own functions, in the language of its build, made because the build cannot call the function where it runs, such as a job of CI that installs the package's dependencies but not the package.
  The two implementations then drift apart, when removing what keeps the build from calling the function, such as by having that job install the package, would leave one.
- A scan that reads which names the sources import from a library, such as with the parser of their language, to decide what a bundle of that library holds.
  The code base already lists what such a bundle holds in a module of its own, from which the code imports.
  A list needs no rules for the forms of import that a scan cannot read, and the type checker catches a name that the list lacks.

**Verifying a candidate.** The code often works, so there may be no input that it gets wrong.
The evidence is the existing mechanism, with where the tool documents it or the code base uses it, set against the new one: what each handles that the other does not.
A finding names both, says which is better for the job, and says whether the existing cases should move to the new one or the new case should use the existing one.

**Not this habit.** A mechanism for a job that neither the tool nor the code base does yet.
Also not this habit: a second mechanism that a comparison found to serve a different job.
Also not this habit: a new mechanism that replaces the existing one, with the existing cases moved or their move proposed.

**The question that decides a candidate:** does a mechanism for this job exist already, and which of the two should every case use?
