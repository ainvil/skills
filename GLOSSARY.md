# Glossary

**Frontend**:
Where the person reads a session and answers it: the Claude desktop app (`claude`), herdr or zed.
The renderer's value `frontend` names it, and the renderer takes the layer `frontend/<frontend>/` for it.
A session in none of these, such as Claude Code in a plain terminal, has no frontend.
_Avoid_: front end, client

**Harness**:
The program that runs a session and gives it its tools: Claude Code or pi.
The renderer's value `harness` names it, and the renderer takes the layer `harness/<harness>/` for it.

**Issue**:
One change that makes one PR in one repo.

**Parent issue**:
An issue that states the problem and the decisions that its child **issues** share.
Each child makes a PR, and the parent does not.

**Part**:
One repo, or one area of a large repo, in a rewrite.

**Phase**:
A step of a **roadmap**.
A phase ends in something that works.

**Roadmap**:
The document that says what a project is for and lists its **phases** in order.
_Avoid_: plan

**Spec**:
The design document that a **phase** or a feature gets before its **issues** are filed.

## Relationships

- A **roadmap** holds a few **phases**, and each **phase** is done through its **issues**.
- A **spec** is not a level between a **phase** and its **issues**: it describes the **phase**.
- In a rewrite, each **part** becomes a **spec** once it is settled.
- A session has one **harness** and one **frontend**, written as the pair harness × frontend, as in claude × claude or pi × herdr.

## Flagged ambiguities

- "Plan" was used for the **roadmap**, but `/fix` also plans a fix, and Claude Code has a plan mode.
  The document is always the **roadmap**.
- "Phase" also names a step of a release in the `release` skill.
  Outside that skill, it always names a step of a **roadmap**.
- The value `claude` names Claude Code as a **harness**, and the Claude desktop app as a **frontend**.
  Under `harness`, `claude` is Claude Code; under `frontend`, it is the Claude desktop app.
