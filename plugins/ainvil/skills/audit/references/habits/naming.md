# Naming against the code base's patterns and the glossary (`naming`)

**Known as.** Mysterious Name (Fowler, *Refactoring*); vague names, and names that are hard to pick (Ousterhout, *A Philosophy of Software Design*); one name per concept, the ubiquitous language (Evans, *Domain-Driven Design*).

**What the assistant does.** It names a function, a variable or a type for the case at hand, often in the form of a name nearby that does something else.
The name then departs from something a reader can check: what the glossary calls the concept, the pattern that the code base's names for things of the kind share, or what a call with the name suggests the thing does.

**What the user wants instead.**

- A name says what the thing is or does to someone who reads only the name, as at a call.
- A name follows the patterns that the code base already has for things of its kind.
- A name of a concept is the one that the project's glossary gives it, if it has one; the project's settings for this skill say where the glossary is.

**Why it fails.** A name is read at every use, mostly by someone who sees the name and not what it names.
A name that says something other than what the thing does misleads each of them, and one outside the code base's patterns has each of them learn one more.
A concept under a name other than the glossary's has two names, one in the code and one on the pages.
And names are copied, since each new one follows those around it, so a poor one spreads as a good one does.

**Examples.**

- A name that, read where it is used, suggests something other than what the thing does, such as a conversion named like a lookup.
- Two patterns of name for things of one kind, such as for the functions that convert, or one pattern for things of different kinds.
- A name of a concept that the glossary names otherwise, as a field for what it calls a property.
- A name that uses one of the project's terms for something other than what the term means.
- A rename of the word for a concept that stops at identifiers and comments.
  The old word stays in the text that the code produces, such as an error message or the name of a trace span, and in the titles of tests.
  Nothing that reads that text depends on the old word.
- A pattern of name that many names in the code base share, such as a noun with a trailing preposition, and that each new name copies, when the pattern is hard to read at a call or the user has asked to rename it.
  The pattern is then one finding, of which each name is an instance, and no reason for the next name to follow it.
- A name of a function that reads one thing out of another, or turns one into another, that says what it returns but not from what, when neither its parameter nor its calls make that plain, or that sets the two side by side with no word for which is which.
  A name in the form `bFromA` says both.
- A name of a function that gives things, made only of a word for a state they share, such as a participle or an adjective, so that a call says neither what the function gives nor which of them.
- Two functions that undo each other under names that do not mirror each other, so that neither name says that the other undoes it.
- A form of name carried over from another language of the code base, such as R's prefix `new_` for a constructor, when the language at hand or the code base has its own for things of the kind.
- A word that could name a piece of anything, or a place in it, such as part, item, entry or top, when the field that the code works in, or a standard that it follows, has a term for the thing, as a tree has a root.

**Verifying a candidate.** A name changes nothing that the code does, so there is no input that it gets wrong.
The evidence is the name set against what the thing does, against the names of things of its kind across the code base, and against the glossary.
A finding names the thing, what its name suggests or the pattern or term that it departs from, and the name that fits, with one of its calls written with each name.
If the call reads no better with the new name, there is no finding.

**Not this habit.** A name that a builtin, a library, a protocol or a format fixes.
Also not this habit: a name that is meaningful and follows the code base's patterns, when another would do as well.
Also not this habit: a name that breaks a pattern or is like an example above, if it reads as clearly at its calls, such as a conversion whose parameter says what it converts.
The patterns and the examples serve legibility, and making names uniform is no reason of its own to rename one.

**The question that decides a candidate:** does the name tell someone who reads only it what the thing is or does, in the patterns and the terms that the code base and the glossary already use?
