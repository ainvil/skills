# Going over the departures

Every PR goes through this after its review and before it is marked ready; go over the departures again whenever the user asks.

1. Compare the PR as it now stands with its issue, and with the design pages or the spec the issue builds on, if there are any.
   The implementation and the review can both have departed since `/pr` wrote the body: add what is missing to the body's list of departures, as `/pr` describes, and drop what no longer departs.
   Read the issue's comments again too, with `gh issue view <n> --comments`, since some may have arrived after the work began.
   If one asks for something that the PR does not do, make the change, or take it to the user as a departure that needs their judgement.
2. Take a departure to the user only if it needs their judgement: the PR could reasonably go another way, and the choice depends on what the user wants.
   The departures below need no judgement.
   They stay in the body's list, and the report names them in a line, with no question:
   - A choice that the user has already made, in the session or on the issue.
   - A choice that the code forces, since the other way does not work.
   - A choice with no real alternative.
   - A choice that follows almost directly from the issue or the pages.
3. Take the rest one at a time.
   Head each `Item i/n`, with `n` the number taken up, and give what the issue or the pages say, what the PR does and why, the alternative worth weighing and your recommendation, ending with one question.
4. Take up the next only once the user has answered, and apply what is agreed as you go.
5. Push what is agreed, and keep the body's list to the departures that stay.
   Once CI is green on that push, mark the PR ready with `gh pr ready "$PR"`.
