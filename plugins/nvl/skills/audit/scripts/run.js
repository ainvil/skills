export const meta = {
  name: 'audit-run',
  description: 'Audit a repo, a change or an issue against the habit catalogue with subtasks, and merge what they find',
  whenToUse: 'Started by the audit skill for its run, change and issue commands, with the args that the skill describes',
  phases: [
    { title: 'Read', detail: 'subtasks read each part in full for the habit, or the issue or the change for one of two questions' },
    { title: 'Merge', detail: 'one subtask merges the duplicates across all parts' },
  ],
}

// args.mode picks what is audited: 'repo' (the default), 'change' or 'issue'.
//
// The args of a repo, as the skill's Run section describes them:
//   habit     the habit's ID, as 'layer'
//   entry     the absolute path of the habit's entry, audit/habits/<id>.md in the project's catalogue
//   repo      the repo, as 'owner/pkg'
//   branch    the branch that the worktree holds
//   base      the commit that the worktree starts from
//   env       the absolute path of the work env, whose scratch/ directory the subtasks may write to
//   worktree  the absolute path of the repo's worktree in the env
//   parts     what parts.py prints: [{ name, bytes, files }]
//   readers   the number of subtasks that read each part, 2 by default
//   filed     the repo's open issues with the label audit: [{ number, title }]
//   models    the model of each tier of models.yml, as { light, standard, strong },
//             as the skill renders it; a tier whose model is "" runs on the session's model
//   notes     optional: lines that the project's settings add to each reading subtask's prompt,
//             such as how to run the code, where other repos of the code base sit, or where its glossary is
//
// The args of an issue or a change, as the skill's section on them describes:
//   repo      the repo, as 'owner/pkg'
//   tree      the absolute path of the code: the change's head, or the checkout that an issue is read in
//   diff      a change only: the absolute path of the diff of its code files against its base, as split-diff.py writes it
//   issue     the issue's number; for a change, that of the issue it closes, if there is one
//   catalogues the absolute paths of the directories that hold habits.md and habits/<id>.md: the general one, then the project's
//   models    as above
//   notes     optional, as above

const SITE = {
  type: 'object',
  properties: {
    file: { type: 'string', description: 'The path of the file, relative to the worktree' },
    lines: { type: 'string', description: 'The lines, as 120-134' },
  },
  required: ['file', 'lines'],
}

const FINDING = {
  title: { type: 'string', description: 'The instance of the habit, in a few words' },
  sites: { type: 'array', items: SITE, minItems: 1 },
  what: { type: 'string', description: 'What the code does that is the habit, in a sentence or two' },
  evidence: {
    type: 'string',
    description: 'The input with the wrong outcome that it gets, or the evidence that the entry asks for, and whether it was run',
  },
  replacement: { type: 'string', description: 'The replacement, as the entry describes it, in a sentence or two' },
  failure: {
    type: 'string',
    enum: ['silent', 'loud', 'none'],
    description: 'Whether the input goes wrong without a word (silent) or with an error (loud), or whether no input goes wrong (none)',
  },
  pages: {
    type: 'array',
    items: { type: 'string' },
    description: 'The glossary entries and the design pages that define what the finding is about, as "Glossary: Undo step"; empty where none do',
  },
}

const FINDING_FIELDS = ['title', 'sites', 'what', 'evidence', 'replacement', 'failure', 'pages']

const READ_SCHEMA = {
  type: 'object',
  properties: {
    findings: { type: 'array', items: { type: 'object', properties: FINDING, required: FINDING_FIELDS } },
    unread: { type: 'array', items: { type: 'string' }, description: 'Each file of the part that was not read in full' },
  },
  required: ['findings', 'unread'],
}

const MERGE_SCHEMA = {
  type: 'object',
  properties: {
    groups: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          members: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'The ids of the findings in the group' },
          ...FINDING,
        },
        required: ['members', ...FINDING_FIELDS],
      },
    },
  },
  required: ['groups'],
}

const POINT = {
  id: { type: 'string', description: "The finding's ID: a name from the list in the prompt, or the habit's ID" },
  site: { type: 'string', description: 'The file and lines, or the sentence of the issue' },
  problem: { type: 'string', description: 'What is wrong, in a sentence or two' },
  evidence: { type: 'string', description: 'The input or the order of events with its wrong outcome, or the code that shows it' },
  instead: { type: 'string', description: 'What to do, or what to ask for, instead, in a sentence' },
}

const POINTS_SCHEMA = {
  type: 'object',
  properties: { findings: { type: 'array', items: { type: 'object', properties: POINT, required: Object.keys(POINT) } } },
  required: ['findings'],
}

// An issue and a change get two subtasks each, which run side by side.
// Each answers one question, with its own kinds of finding and its own groups of habits.
const QUESTIONS = {
  issue: {
    need: {
      ask: 'Does the issue ask for the right thing?',
      kinds: [
        '`need`: nothing needs what the issue asks for, something does it already, or a smaller change would do.',
        '`premise`: the issue takes something as given that the code does not bear out, or blames the wrong cause.',
      ],
      groups: 'neither `errors` nor `cost`',
    },
    gaps: {
      ask: 'Would the fix solve the problem, if someone built it as the issue asks?',
      kinds: ['`gap`: the fix leaves a case of the same problem open, or makes a new one.'],
      groups: '`errors` or `cost`',
    },
  },
  change: {
    scope: {
      ask: 'Does the change do what its issue asks for, and nothing more?',
      kinds: ['`scope`: the change does something that the issue does not ask for, or leaves out something that it asks for.'],
      groups: 'neither `errors` nor `cost`',
    },
    cases: {
      ask: 'What goes wrong with the change?',
      kinds: ['`wrong`: a case that goes wrong. Look at calls that fail, input that is missing or large, two runs at once, and the same run twice.'],
      groups: '`errors` or `cost`',
    },
  },
}

const a = args
// Each subtask names its tier, so that it never runs on the session's model
// by accident. The skill passes the model of each tier in args.models.
// Without them, the script stops.
if (!a.models) throw new Error('args.models is missing: pass the model of each tier, as the audit skill describes')
const tier = name => (a.models[name] ? { model: a.models[name] } : {})
const readers = a.readers || 2
const entry = `the habit \`${a.habit}\`, whose entry is the file ${a.entry}`
const notes = a.notes && a.notes.length
  ? (Array.isArray(a.notes) ? a.notes : [a.notes])
  : []
const filed = a.filed && a.filed.length
  ? a.filed.map(i => `   - #${i.number}: ${i.title}`)
  : ['   - None.']

function readPrompt(part, p, k) {
  const scratch = `${a.env}/scratch/${a.habit}-${p + 1}-${k + 1}`
  return [
    `Audit the repo ${a.repo}, on its branch ${a.branch}, for one habit: ${entry}.`,
    `You are one of ${readers} subtasks that each read part ${p + 1} of ${a.parts.length} on their own, and other subtasks read the other parts.`,
    `The session that started you created the work env at ${a.env}, so you may read in it and write to its scratch directory.`,
    '',
    '1. Read each entry in full. You do not need another file of the skill.',
    '   Its Examples come from cases that are already fixed. They show how the habit looked there, and new instances take other forms, so do not search for them.',
    '   Judge the code by what the entry says the assistant does, what the user wants instead, why it fails and what is not the habit, and by the question that decides a candidate.',
    `2. Read every file of your part in full, in the worktree at ${a.worktree}:`,
    ...part.files.map(f => `   - ${f}`),
    '   Read code outside the part, tests included, only to follow calls and callers.',
    '3. Verify each candidate. Read the code and every caller, and construct one input that someone could give it, with the wrong outcome that it gets.',
    '   Run it where that is cheap. A candidate with no such input is no finding, unless the entry says how to verify a candidate otherwise. Then give the evidence that it asks for.',
    '4. Name the replacement, as the entry describes.',
    '5. Leave out what these open issues already report:',
    ...filed,
    '',
    ...notes,
    '',
    'Change no file in the worktree, and install nothing.',
    `Write any file that you need to ${scratch}.`,
    `Read another repo of the code base at its branch ${a.branch} where it has one, as \`git -C <repo> show origin/${a.branch}:<path>\`, and at \`origin/HEAD\` otherwise, never in its main checkout, which may hold another branch.`,
    'Say what a commit did only where you have read its diff with `git show <sha>`, and only what the diff shows.',
    'A finding is one instance of the habit. Give its sites as files and lines in the worktree, and each of its fields in a sentence or two.',
    'Report no finding that you have not verified, and list in unread each file of the part that you did not read in full.',
  ].join('\n')
}

function mergePrompt(findings) {
  return [
    `Below are the findings of the subtasks that audited the repo ${a.repo} for one habit: ${entry}.`,
    'Each finding has an id, and names the subtask that reported it as its reader.',
    '',
    'Merge the duplicates: put findings in one group when they describe the same instance of the habit.',
    'They may name different sites of the instance, such as where a value is made and where it is read.',
    'Or they may split it differently, such as a pattern reported once and each of its instances reported on its own.',
    'Give findings groups of their own when they describe different instances, even when they look alike, unless the entry says that such instances make one finding.',
    `Read the entry, and the code in the worktree at ${a.worktree} where you need it to decide.`,
    'Do not judge whether a finding is right. Only merge.',
    '',
    'For each group, list the ids of its findings as members, and write the finding once.',
    'Keep the clearest description, the strongest evidence and the replacement that best fits the entry.',
    'Put every id in exactly one group. A finding with no duplicate is a group of its own.',
    '',
    JSON.stringify(findings, null, 1),
  ].join('\n')
}

function questionPrompt(q, other) {
  const change = a.mode === 'change'
  const issue = `\`gh issue view ${a.issue} --repo ${a.repo} --json title,body,comments\``
  return [
    change ? `Review a change to the repo ${a.repo} before it is merged.` : `Check issue #${a.issue} of the repo ${a.repo} before anyone plans its fix.`,
    `Your question: ${q.ask}`,
    `Another subtask answers this question, so leave it out: ${other.ask}`,
    '',
    ...(change
      ? [
          `1. Read the diff at ${a.diff} once, in full. The code at the change's head is at ${a.tree}.`,
          '   If a path lies in a task env, that env is your own: the session that started you opened it for this task, and you are part of that session. The `task-env-isolation` rule therefore lets you read in it.',
          a.issue ? `   Read the issue that the change closes, too: ${issue}.` : '   The change does not close an issue, so take its purpose from the diff.',
          '   Judge only what the diff adds or changes.',
        ]
      : [
          `1. Read the issue, ${issue}, then the code that it names.`,
          `   The checkout at ${a.tree} may hold another branch, so read the default branch:`,
          `   \`git -C ${a.tree} show origin/HEAD:<path>\` for a file, and \`git -C ${a.tree} grep -n <pattern> origin/HEAD\` for a search.`,
        ]),
    '2. Open another file only to answer a question that you can name, such as "does a helper for this exist already?" or "what does this caller do with null?".',
    '   Use one search or one read for each such question.',
    '3. Only read. Do not run code or tests, and do not build or write anything: the session that started you checks what you report.',
    '4. Report every finding that is worth acting on, the most important first, or none if nothing is. Each is one of these:',
    ...q.kinds.map(k => `   - ${k}`),
    `   - A habit, by its ID. The habits are the rows of the table in \`habits.md\`, in ${a.catalogues.join(' and in ')}, whose Group is ${q.groups}${change ? '' : ', and whose Issue is yes'}.`,
    ...(change ? ['     Judge a habit only in the part of the change that its Applies column names.'] : []),
    '     Before you report one, read its entry, `habits/<id>.md`, in each of these directories that has one. It also says what is not the habit.',
    '',
    ...notes,
  ].join('\n')
}

if (QUESTIONS[a.mode]) {
  phase('Read')
  const questions = Object.entries(QUESTIONS[a.mode])
  const reads = await parallel(questions.map(([name, q], i) => () =>
    agent(questionPrompt(q, questions[1 - i][1]), {
      label: `${a.mode}: ${name}`,
      phase: 'Read',
      schema: POINTS_SCHEMA,
      effort: 'high',
      ...tier('standard'),
    })))
  const findings = reads.flatMap((r, i) => (r ? r.findings.map(f => ({ question: questions[i][0], ...f })) : []))
  const failed = questions.filter((_, i) => !reads[i]).map(([name]) => name)
  log(`${findings.length} findings${failed.length ? `; no answer from: ${failed.join(', ')}` : ''}`)
  return { mode: a.mode, repo: a.repo, issue: a.issue, findings, failed }
}

phase('Read')
const jobs = a.parts.flatMap((part, p) => Array.from({ length: readers }, (_, k) => ({ part, p, k })))
log(`${jobs.length} subtasks read ${a.parts.length} parts of ${a.repo}, ${readers} to a part, for ${a.habit}`)

const reads = await parallel(jobs.map(({ part, p, k }) => () =>
  agent(readPrompt(part, p, k), {
    label: `read ${p + 1}.${k + 1}: ${part.name}`,
    phase: 'Read',
    schema: READ_SCHEMA,
    ...tier('standard'),
  })))

const all = []
const coverage = []
reads.forEach((r, i) => {
  const { part, p, k } = jobs[i]
  const reader = `${p + 1}.${k + 1}`
  if (!r) {
    coverage.push({ reader, part: part.name, failed: true })
    return
  }
  coverage.push({ reader, part: part.name, findings: r.findings.length, unread: r.unread })
  r.findings.forEach((f, j) => all.push({ id: `${reader}-${j + 1}`, reader, ...f }))
})

const failed = coverage.filter(c => c.failed)
if (failed.length) log(`${failed.length} subtasks returned nothing: ${failed.map(c => c.reader).join(', ')}`)
const partial = coverage.filter(c => c.unread && c.unread.length)
if (partial.length) log(`${partial.length} subtasks left files unread: ${partial.map(c => c.reader).join(', ')}`)

const alone = f => ({ ...f, members: [f.id] })
let groups = all.map(alone)
if (all.length > 1) {
  phase('Merge')
  const merged = await agent(mergePrompt(all), { label: 'merge', phase: 'Merge', schema: MERGE_SCHEMA, ...tier('standard') })
  if (merged) {
    const known = new Set(all.map(f => f.id))
    groups = merged.groups
      .map(g => ({ ...g, members: g.members.filter(id => known.has(id)) }))
      .filter(g => g.members.length)
    const placed = new Set(groups.flatMap(g => g.members))
    const missed = all.filter(f => !placed.has(f.id))
    if (missed.length) log(`The merge left out ${missed.length} findings, which stand alone`)
    groups = groups.concat(missed.map(alone))
  } else {
    log('The merge returned nothing, so every finding stands alone')
  }
}

const readerOf = new Map(all.map(f => [f.id, f.reader]))
const findings = groups.map(({ id, reader, members, ...g }) => ({
  ...g,
  members,
  readers: [...new Set(members.map(m => readerOf.get(m)))].sort(),
}))
const agreed = findings.filter(f => f.readers.length >= 2)
const once = findings.filter(f => f.readers.length < 2)
log(`${agreed.length} findings that two subtasks report, ${once.length} that only one does`)

return { habit: a.habit, repo: a.repo, branch: a.branch, base: a.base, agreed, once, coverage }
