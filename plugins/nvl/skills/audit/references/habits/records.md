# Writing a message for the user from the code's records (`records`)

**Known as.** A match between the system and the real world, and error messages in plain language (Nielsen's usability heuristics); implementation details that leak into the UI.

**What the assistant does.** Code that tells the user what happened builds its message from the records that it holds.
It writes one line per record, names each by its ID, and puts them under a heading that names the module that acted.
Two records that are one fact to the user, such as a lost object and the missing package that caused the loss, become two lines.
The assistant takes the message as complete, since every record is in it.

**What the user wants instead.**

- A message names objects as the user sees them, by the names that the UI shows, never by IDs that the UI hides.
- It names actors that the user knows, such as the app or the board, and never an internal module.
- It says what the user lost or must do, and why.
  An object and the cause of its loss go in one sentence.
- Objects of the same kind and cause share one sentence, so that the message grows with the causes rather than with the records.

**Why it fails.** The user has to translate IDs into the objects they know, and pair up lines that describe one fact.
A message that grows by a line per record buries the cause in a list.
An internal actor tells the user nothing about what they did or can do.

**Examples.**

- A warning that lists a missing package and each object lost because of it as separate lines.
- A notification that names an object by its ID or by its class's ID, when the UI shows the object's name.
- A heading that names the module that acted, when the user only saw the result of their own action.

**Not this habit.** A log line or an error meant for a developer, which may name IDs and modules.
Also not this habit: a message where an ID is the only name that exists, such as for a class that the app no longer has.

**The question that decides a candidate:** does the message name what the user sees, and could the user act on it without knowing the code?

**How a candidate is verified.** The code works, so there may be no input that it gets wrong.
The evidence is the text that the user sees: an ID, a module's name or a line per record in a message that a frontend shows, as a test that pins the message spells it out.
