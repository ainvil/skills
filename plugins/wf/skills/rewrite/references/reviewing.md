# Reviewing a rewrite page with the user

Reviewing a page with the user starts with a pass of your own over it: fix what is yours to decide, and gather the rest into a set of questions, ordered so that those whose answers shape others come first.
Then take the questions up one at a time rather than in a list.
The user cannot answer several at once, and a list falls apart when two of its questions need a back-and-forth.
Every edit, the pass's fixes included, stays local until the end.

1. **Have the page read by an implementer** as part of your pass.
   Give a fresh subagent the page and the pages it links, and ask it to list every question it would have to ask before building from them.
   If the page already answers a question, make the answer easier to find.
   If the code settles a question, settle it in the page and tell the user it is your call.
   Add the rest to the set of questions.
2. **Open each question with `Question <i>/<n>:`,** so the user knows where the review stands.
   The reply with the first one also says in a few lines what the pass fixed.
   Each question stands on its own, with the passage it concerns and the answer you recommend, worded so that "yes" accepts it.
3. **Edit the clone as each question settles,** and say briefly what changed before asking the next.
   A question the user leaves open goes into the page's Open questions, with what it blocks and what would settle it.
4. **The set grows as you go.** A new question, branched off another or raised along the way, joins the set at the end, and the count grows by one: a branch off Question 3/5 becomes Question 6/6, and the next is Question 4/6.
   A question keeps its number: when an answer also settles a later one, say so, and pass over it when its turn comes.
5. **Read the page once more before recording the edits.** Once every question is settled, read it through, with every other page the edits reached, and fix what no longer fits together.
   A question this raises joins the set like any other.
   Then commit the edits as one change, with a message that says what each question settled.
   Record the change as the publishing reference describes, and land it on the user's go-ahead.
   An edit to an issue or a spec needs that go-ahead as well.
