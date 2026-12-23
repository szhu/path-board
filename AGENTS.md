# Design

Keep the design connected to PATH's physical trains, stations, and signs.

# Code

Avoid unreviewed opinionated decisions. Simplify them or ask for review. Keep transit definitions and domain calculations in src/transit/, feed acquisition and normalization in src/queries/, and app-specific presentation and interaction in src/ui/. Only put general-purpose additions that could plausibly belong to an existing API in src/extends/. Put declarations for external APIs in src/extends/@types/, named for the API being extended. Keep app-specific declarations with the app code that owns them.

Keep dependencies flowing from UI to queries to transit to extends. Compose independent UI areas in src/ui/app/; shared UI modules can be imported by any UI area. Queries may also use the proxy client; the proxy layer is independent of transit, queries, and UI. Only the build and tests consume the self-contained proxy worker directly, not application modules; the worker does not import other modules. Shared application constants can be used by UI, queries, transit, and proxy. Prefer natural filename prefixes that sort closely related files together when they make the names clearer.

Our formatters are strict (comments reflow as Markdown, keys get sorted). Verify anything formatting-sensitive after linting.

Keep relevant history and details that cannot be reproduced as effectively elsewhere; omit incidental details. Where interchangeable, choose examples and test fixtures for simplicity, clarity and coverage independently of the original observation. In prose, introduce illustrative examples with "for example". Use `YYYY-MM-DD` or `YYYY-MM` for dates.

## Preserving intent

With manually written code, the existence of a behavior is often a good indication that someone deliberately chose to support it. With AI-written code, however, many reasonable behaviors can emerge without an explicit decision behind each one.

In this codebase, we use `Preserve:` comments to distinguish which behaviors we are committed to supporting.

- Resolve uncertainty about intent or scope with the owner before proceeding with any request.
- Use `Preserve:` comments to record behaviors the project owner has deliberately chosen, using their original or explicitly approved wording. Place comments where someone making a conflicting change would naturally notice that the comment needs updating. Preserve the original meaning and scope, editing only to correct obvious typos, adjust grammatical form (e.g. point of view, tense, agreement), or adjust connecting words when shortening or combining sentences.
- Bring the preserved intent to the owner's attention and obtain their explicit agreement before changing or removing a `Preserve:` comment or proceeding with a conflicting change.
