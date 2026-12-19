# Going over the departures

Every change goes through this after its review and before its PR is ready: `/fix` does it before the PR opens.
Go over the departures again whenever the user asks.

1. Compare the change as it now stands with its issue, and with the design pages or the spec the issue builds on, if there are any.
   List each departure for the PR's body, as `/pr` describes.
   If the PR is open already, add to the body's list what is missing, and drop what no longer departs.
   Read the issue's comments again too, with `gh issue view <n> --comments`, since some may have arrived after the work began.
   If one asks for something that the change does not do, make that change, or take it to the user as a departure that needs their judgement.
2. Take a departure to the user only if it needs their judgement: the change could reasonably go another way, and the choice depends on what the user wants.
   The departures below need no judgement.
   Keep such a departure in the list, and name it in the report without a question:
   - A choice that the user has already made, in the session or on the issue.
   - A choice that the code forces, since the other way does not work.
   - A choice with no real alternative.
   - A choice that follows almost directly from the issue or the pages.
3. Take the rest one at a time.
   Head each `Item i/n`, with `n` the number taken up, and give what the issue or the pages say, what the change does and why, the alternative worth weighing and your recommendation, ending with one question.
4. Take up the next only once the user has answered, and apply what is agreed as you go.
5. Commit what is agreed, and keep the list to the departures that stay.
   If the PR is open as a draft, push, and mark it ready with `gh pr ready "$PR"` once CI is green on that push.
