# Growing a data model one case at a time (`model`)

**Known as.** Refactoring toward deeper insight (Evans, *Domain-Driven Design*); one fact in one place, the aim of normalization in relational design (Codd); Temporary Field, a member only some cases fill (Fowler, *Refactoring*).

**What the assistant does.** It shapes a data model on the first case that it serves, such as the one source of records there is at first, and takes that shape as given when the next case comes.
For each new case it adds what that case needs: a member, a value of an enum, an optional field, or a new meaning for a member that is there.
It does not ask how the model would look had all of its cases been known from the start.

**What the user wants instead.**

- When a model gains a case, re-derive its shape from all of its cases, as if designing it anew, and change the existing cases if that shape asks for it.
- Each member means one thing whatever the kind of record, and each fact has one place, whichever case it comes from.
- Facts that differ stay apart, such as who made a record and what it is about.
- What belongs to one case alone, such as the format of its own source, stays inside that case's part of the model.

**Why it fails.** Each addition fits the case at hand and passes its tests, so the model works for each case on its own.
Taken together, the members stop agreeing: one means different things for different kinds, one fact is told in several ways, and a case gets members made for another, filled with values made up to fit.
Every reader then has to know which members each kind fills and what each means there, and the next case finds less that fits.
The longer the additions go on, the more code reads the model, and the costlier the redesign gets.

**Examples.**

- A member shaped on one source of the records, which the other sources fill with values made up to fit it.
- An enum of kinds whose values need different members, beside members that some kinds leave empty.
- A member whose meaning depends on the kind of record.
- One fact told in different places, or in different ways, depending on the kind.
- A member that says who made a record beside one that says what it is about, which overlap, so that one record names a thing twice and another names it nowhere.
- Optional members added one per case, each documented by the case that needed it.
- A member that one kind of record always leaves empty, because the data that the records are built from never held the fact, when the fix is to record the fact where it starts, such as in a saved format, rather than to accept the gap.

**Verifying a candidate.** The model often works for each of its cases, so there may be no input that it gets wrong.
The evidence is a table of the model's kinds against its members, with what each member means for each kind, in which a member that means two things, a fact in two places or a value made up to fit shows.
A finding gives the table and the shape that all the cases take together.

**Not this habit.** A member that every kind fills alike.
A union of kinds that each carry their own members, where each member means one thing.
A model that a protocol or a format from outside the code base fixes.

**The question that decides a candidate:** would the model take this shape if every case that it holds now had been known when it was designed?
