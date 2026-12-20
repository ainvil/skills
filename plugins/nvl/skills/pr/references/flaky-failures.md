# A flaky failure is not a free pass: diagnose it, then decide

A CI failure you judge to be a pre-existing flake (environment, infrastructure, a test race, not your change) still turned a PR red or ejected it from a queue, so it earns a diagnosis before you re-run.
What it does not automatically earn is an issue.

## Diagnose first

Read the actual failure: the run and job URLs, the exact failing test and location, the verbatim error, the check status (such as `Status: 1 ERROR` or `FAIL 1 | PASS N`).
When `gh run view --log` is empty, pull it from the check-results artifact (for an R package, `00check.log` / `testthat.Rout` in the `*-results` artifact).
You cannot judge what a failure deserves until you know what it was.

## Then ask what we could act on, not whether it might recur

Recurrence is the wrong gate: everything might recur, so by that test you would file everything.

- **Something in our code or config could prevent it:** a test race, a missing wait, an unreclaimed resource, our own workflow logic, a knob we set.
  File it, or enrich the existing issue (search first), with the evidence above.
  Better still, land the fix when it is cheap and low-risk: a bounded retry around the flaky call, a teardown sweep, a guard that skips a test when the runner lacks a service it needs.
- **Nothing between us and the failure:** a transient network blip, a third-party download that already retries, a runner or registry outage.
  Do not file.
  Re-run, and say in your report what it was and why nothing here would have prevented it.
  An issue with no owner and no work attached is clutter, not a record.

The check is concrete: name the change that would have prevented it.
If you cannot, there is no issue to write.
An issue whose body concludes "nothing to do here" is the sign that this gate was skipped; close it.

## When the lever is not ours, default to not filing

- **File it where the fix would land, or not at all.** An issue belongs in the repo that owns the lever.
  Filing on our package something only a dependency, a GitHub action or a third-party key server can fix puts a ticket in front of a maintainer who cannot act on it.
  Being unwilling to file upstream is a reason not to file at all, not a reason to file downstream.
- **Do not reopen a "not planned" issue because the failure recurs.** If the recorded answer was "nothing at this layer prevents it", a fresh sighting does not change that.
  Add the sighting to the closed thread if it is genuinely new evidence, and leave it closed.
- **Read your own notes before writing anything.** A prior session's recorded verdict on this exact failure is evidence; do not re-propose a direction it ruled out from source.

## Three ways the gate gets misread

- **The failure is inside a third-party action or tool: check its tracker first.** A widely used action with a systemic problem has an issue open against it.
  Silence there is evidence that what you hit was transient, and you never file downstream for an upstream defect you have not confirmed.
- **Failures clustered in one window are one occurrence.** Two ejections fifteen minutes apart are the same bad patch sampled twice.
  Recurrence means separate days or separate incidents.
- **The change you name has to be one you would want on its own merits.** Replacing a maintained, pinned action with a bespoke step, purely to route around someone else's blip, buys version skew and a thing to maintain for nothing.

"It's just a known flake, re-running" with no diagnosis is never acceptable: that is how a real defect in our own tests gets waved through as weather.
