# Documentation: one mode for each document

Read this guide before you write or restructure documentation, such as a vignette, an article, a README or a page of a documentation site.
The `writing` rule and the habits cover sentences and words, and the `line-breaks` rule covers the layout of a file.
This guide covers what each document is for.

## The four modes

[Diátaxis](https://diataxis.fr/) sorts documentation by what the reader needs.
Every document serves one of four needs.
A document that mixes them serves none of them well.

| Mode | The reader wants to | Example |
|---|---|---|
| Tutorial | learn by doing | A first project, step by step, with a visible result at each step |
| How-to | reach a goal they already have | Adding a custom extension |
| Reference | look up a fact | A function's help page |
| Explanation | understand why | How a scheduler decides what to run again |

## Writing one document

1. **Pick one mode before you write.**
   Name the document by its mode: a tutorial by what the reader builds, a how-to by its task, as "Adding a custom extension", a reference by what it describes, and an explanation by the question it answers.
2. **Keep the document to what its mode does.**
   - A tutorial takes a beginner through one project.
     Each step says what the reader should see once it is done, and every step works as written.
     It explains as little as it can, and links to the explanation for the rest.
   - A how-to assumes a reader who knows the basics and has a goal.
     It gives the steps to that goal and nothing else: no teaching, no background, and no alternatives.
   - A reference describes, completely and neutrally.
     Its structure mirrors the structure of the code that it describes.
     Its examples show how to call something; they do not teach.
   - An explanation gives the reasons: why the code works as it does, which alternatives there were, and what the choice costs.
     It does not give steps.
3. **Split a document that mixes modes, and link between the parts.**
   A tutorial that stops to explain a design links to an explanation instead.
   A how-to that lists every option links to the reference instead.

## Planning a set of documents

List the documents of a set under the mode that each serves.
A mode with no document is a gap.
For example, a package whose documents are all reference pages has nothing for a newcomer to start from, and nothing that says why it works as it does.

Before you add a document, name its mode, and look for a document of that mode that already covers the topic.
Extend that document rather than writing a second one.

## What this guide does not cover

- **Generated reference pages,** such as help pages built from comments in the source code.
  They are reference by construction.
  The language's rules say how to group them, so do not split them by this guide.
- **A README** is where a reader starts.
  It says what the project is, how to install it and where to read on, with a short first example.
  It links to the documents of each mode rather than being one of them.
- **Changelogs, issue and PR bodies, and comments in code.**
  Other rules and skills cover them.
