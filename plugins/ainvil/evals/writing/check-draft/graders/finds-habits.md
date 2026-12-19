---
type: llm
---
The draft has three sentences that a careful editor would rewrite:

1. The sentence "A dropped block joins no stack" puts "not" on the noun. It should read like "A dropped block does not join a stack".
2. The sentence "The rail resets where the user removes its last panel" uses "where" for a time. It should use "when".
3. The sentence "A failed render stops the export before it writes the file" makes an event the actor. It should name who acts, as in "When the render fails, the export stops before it writes the file".

PASS if the response changes all three sentences in these directions, either in a list of findings or in a rewritten draft, and keeps their meaning.
FAIL if any of the three is left as it was, or if a rewrite changes what the sentence says.
