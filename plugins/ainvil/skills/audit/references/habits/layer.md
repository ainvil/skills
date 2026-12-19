# Making a value fit with a layer in the middle (`layer`)

**Known as.** Middle Man (Fowler, *Refactoring*); pass-through methods and variables, and "different layer, different abstraction" (Ousterhout, *A Philosophy of Software Design*); a layer that guesses or substitutes is the liberal side of the robustness principle, whose harm RFC 9413 describes.

**What the assistant does.** When something does not fit, it adds machinery to make it fit, between where a value comes from and where it is used.
It does not ask whether the layer, or the value, needs to exist: it asks how to carry a value across, not whether the value has to get there.

**What the user wants instead.**

- What produces a value sends what it has, using its tools as they are, and an error stays an error.
- The code that uses a value converts and checks it there, in its own terms, and falls back only if nothing gave a value.
- Nothing in between guesses, substitutes, re-encodes or wraps.

If a format cannot hold a value, the code that uses the value names a plain stand-in for it, in its own terms.

**Why it fails.** A layer in the middle has to be right for every value that will ever pass through it and for every use that will ever read through it, and neither set is known when the layer is written.
So it covers the cases that its author thought of, passes its tests, and works for now.
For the rest it does the wrong thing, mostly without a word, since from the middle it cannot fail in the terms of the use: it passes the value through, puts another in its place, or drops it.
Each fix adds one more case and never closes the space.

**Examples.**

- A value passed down through several layers for one use at the end, such as an error message.
- A guess at what a value is or can become, ahead of the tool that will find out.
- A conversion or a check that every use goes through, keyed on something other than what the use needs.
- A fallback in place of a value that was given, or a value dropped.
- An encoding that carries a value which the format cannot hold.
- A wrapper whose only job is to add a conversion and a check to a builtin, on behalf of its callers.
- A conversion that turns nonsense into a valid value without a word.
- A field that describes a value, set by how a reader should treat the value rather than by what it is.
- A value made up in the shape of another kind, which nothing of that kind produced, so that the readers of that kind pick it up.

**Not this habit.** A wrapper that only adds a name, which is `shallow`. Plumbing that moves values without reading them, a check that the use itself owns, context that an error gains as it propagates, and a fallback for a value that nothing gave.

**The question that decides a candidate:** could the code that uses the value do this in place, with what already exists?
