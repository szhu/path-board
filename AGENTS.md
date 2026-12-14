# Design

Keep the design connected to PATH's physical trains, stations, and signs.

# Code

Avoid unreviewed opinionated decisions. Simplify them or ask for review. Keep PATH-specific data in src/data/.

Our formatters are strict (comments reflow as Markdown, keys get sorted). Verify anything formatting-sensitive after linting.

Keep relevant history and details that cannot be reproduced as effectively elsewhere; omit incidental details. Where interchangeable, choose examples and test fixtures for simplicity, clarity and coverage independently of the original observation. In prose, introduce illustrative examples with "for example". Use `YYYY-MM-DD` or `YYYY-MM` for dates.

## Preserving intent

With manually written code, the existence of a behavior is often a good indication that someone deliberately chose to support it. With AI-written code, however, many reasonable behaviors can emerge without an explicit decision behind each one.

In this codebase, we use `Preserve:` comments to distinguish which behaviors we are committed to supporting.

- Resolve uncertainty about intent or scope with the owner before proceeding with any request.
- Use `Preserve:` comments to record behaviors the project owner has deliberately chosen, using their original or explicitly approved wording. Place comments where someone making a conflicting change would naturally notice that the comment needs updating. Preserve the original meaning and scope, editing only to correct obvious typos, adjust grammatical form (e.g. point of view, tense, agreement), or adjust connecting words when shortening or combining sentences.
- Bring the preserved intent to the owner's attention and obtain their explicit agreement before changing or removing a `Preserve:` comment or proceeding with a conflicting change.
