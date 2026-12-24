# @gavin-hu/pi-bytefly-code

bytefly's code pack: the repository as a page — browse, diff and review, with comments that stay on
the line.

## Install

```bash
pi install npm:@gavin-hu/pi-bytefly-code
```

It depends on `@gavin-hu/pi-bytefly`, so the install brings the shared library and the `serve`
extension that binds the page's port.

## What it ships

`codebase` — the working directory as a page: the tree at `/browse`, a diff at `/review`,
commented line by line, and `code_review` for the model.

## What it needs

- **The base**, for the library and `serve`. A page with no port answers
  `the serve extension is not loaded`.
- **A checkout.** The page reads the repository the session is in, so a session outside one has a
  tree of its own working directory and nothing to diff.
