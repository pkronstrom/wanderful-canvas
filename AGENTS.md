# AGENTS.md

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

## 5. Keep the core clean

**What is about one service, format or company belongs in a plugin.**

- `src/` never names a plugin. It offers general places to attach, and shows what came from a plugin with the general tag.
- Before you add a place to attach, a hook or something in Settings, read `plugins/AGENTS.md`. A new one needs a yes from the user.

## 6. Keep the skill and the plugins in step

**A notable change to the app is done when what describes it and builds on it is right too.**

Notable: something that users or agents can do now, cannot do any more, or do another way. In the same change, look at each of these, and update those that it touches:

- `skills/wanderful/SKILL.md`: how agents in other programs use canvases. Commands, their options, what they give and what they may do.
- The plugins in `plugins/` that use what changed: code, `plugin.json`, README, `dist/`, and a higher `version`.
- `plugins/README.md` and `plugins/AGENTS.md`: what a plugin can do, and its rules.
- `GUIDE.md`: every feature in detail, where things are kept, and what protects the user.
- `README.md`: what users read first, a short version of the website in `site/`.
- The descriptions of the agents' own tools in `src/engine/tools.ts`.

Say at the end which of them you changed, and that the others needed nothing.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.
