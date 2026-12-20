# Shaping one package around another (`boundary`)

**Known as.** Information leakage (Ousterhout, *A Philosophy of Software Design*); the special-general mixture, code for one use inside a general-purpose module (Ousterhout); Insider Trading, formerly Inappropriate Intimacy (Fowler, *Refactoring*); depending on an abstraction rather than a concrete package (the dependency inversion principle).

**What the assistant does.** It lets one package know another from the inside, beyond any interface that every package of the kind offers.
It takes two forms:

- **A shared package shaped around one consumer.** A package downstream needs something that a shared package does not offer, and the assistant adds it to the shared package: an argument that carries the consumer's own fields through a shared object, a field or a hook that only that consumer reads, or a work item that ports the consumer's feature.
- **A package that knows a peer from the inside.** A package works beside others of its kind, such as other plugins or frontends, without depending on them, and the assistant has it name one peer's ids, read the shape of the peer's state, and list the peer in `Suggests` for a vignette, an example or a test.
  When the peer runs, the package does something of its own with it, and otherwise it does nothing.

**What the user wants instead.**

- A shared package offers a mechanism only if it is generic: every consumer of its kind can use it, and a contract says what each side may rely on.
- A need that one consumer alone has is the consumer's, which it meets with what the shared package offers, or by changing itself.
- A package treats each peer as one of its kind, through what every package of that kind offers, such as the description of a state's schema, or a skill that the peer ships.
  What a package needs to know of a peer, the peer tells it.
- If no interface lets a package say or learn what it needs, one is designed for every package of the kind, as a project of its own, or it is not built.
  A package goes without only if no use needs what the other would tell.
- A package's checks run without its peers installed, and its docs show a peer's code without running it.

**Why it fails.** Knowledge of another package beyond an interface has no contract.
Nothing says what it holds or who may rely on it, so no other package can use it, and the package that holds it keeps it for as long as that one other package reads it.
When the other package changes, the knowledge breaks without a word, while tests that build the other's state themselves go on passing.
A peer in `Suggests` is installed in every check, so the package's tests run under it, and a change that the peer has yet to follow fails them too.

**Examples.**

- An argument such as `...` on a shared constructor, which carries a consumer's own fields through the shared object, for that consumer alone to read back.
- A port of a feature that one consumer reads, planned as the shared package's work.
- A hook with a generic name and signature, such as an argument that the shared package would pass to every callback of a kind, which only the consumer that asks for it would read.
  Its generic look passes it off as a mechanism for every consumer, while every reader still sits in one consumer.
- An argument or a field that a framework adds to an interface that all its extensions share, such as one it reserves in every plugin's call.
  Only one extension reads it, and that extension could already get the value through the framework's existing API.
- A specialized component in a framework that supplies generic ones, or a specialized behaviour of a generic one, such as one that an issue asks for because another design system has it.
  A consumer that needs something specific builds it from what the framework offers.
- A module that names another plugin's class and walks the shape of that plugin's state, to put it in what the package sends.
- A peer in `Suggests` and `Remotes` for a vignette that runs the peer's code, an example that runs under the peer, and a test of that example.
- A fix that deletes what a package knows of a peer, and with it what a use of the package needs, when the peer could tell the package through an interface that every package of the kind can offer.

**Not this habit.** A mechanism that a shared package defines for every consumer of a kind, with a contract, even if one consumer uses it first.
A fix in a shared package for a bug that one consumer found.
A package that depends on another by design and uses its exported interface.
Docs that show two packages together in code that does not run.

**The question that decides a candidate:** would the code read the same if another package of the same kind took the place of the one it serves or reads?

**How a candidate is verified.** The code often works, so there may be no input that it gets wrong.
The evidence is the code that reads the addition, or the other package's names in this one: if every reader sits in one consumer, or the package names one peer's package, ids or state outside docs that do not run, the candidate holds.
