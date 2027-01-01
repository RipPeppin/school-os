---
name: ux-intent
description: >-
  UX design and review for websites and apps: how people understand an
  interface, make decisions, and complete tasks. Use before deciding where a
  control goes, what to show or hide, which button is primary, labels, empty
  states or a flow's steps, and when reviewing a screen, card, form, menu or
  dialog, even when the user doesn't name this skill.
---
# UX intent

## 1. Understand the user’s goal

Describe why someone arrives, what they already know, and what they need to accomplish in their own words. Ask what prompted the task, which constraints are fixed, and which preferences may form as they see options. Use the brief, existing product, and available user evidence. Distinguish evidence from assumptions. Identify the usual path and a plausible exception or interruption. Name the measurable outcome the design should move, such as completed sign-ups or tasks finished without help, so competing designs can be judged by evidence rather than taste.

Done when each main task has a starting context and a recognizable outcome, the outcome the design should move is named, and any assumption that could change the design is explicit.

## 2. Shape the flow around decisions

Walk the task in order. At each decision, ask what the person needs to know, which cue makes the next step look relevant, and what they expect to find or do there. Put that information and action together. For each screen or state, name what the person most needs to do or decide right now, make that the loudest element, and quiet everything else in proportion to how much it helps that step. Reserve emphasis for what is new or changed; an element that is always loud fades into the background. When several elements compete to be loudest, treat it as an open question about the person's goal and return to step 1. Test each element by imagining it gone: if the person would still decide or act the same way, move it to a later level of detail. Group everything about one thing so the group still makes sense on its own, and let arrangement and spacing carry that grouping before adding a container. Group related choices and use consistent placement, labels, and visual emphasis so people can reuse what they learn.

Start with a familiar pattern for the platform and input. When people compare options, show the differences that could change their choice in comparable terms. When a choice has many options, recommend one or offer a short curated set. Sketch about three distinct directions before refining one, and compare them using the same task and data. Move work into the product when it can reliably infer, calculate, or remember it. Keep important assumptions visible and editable. Show missing, pending, or not-yet-available data as what it is, so an absence never reads as a value. Reveal additional detail when it changes a decision.

Done when each main decision has the information and action it needs, each screen or state has one loudest element serving the current step, and each prominent element has a purpose in the flow.

## 3. Make actions predictable and recoverable

Before an action, check whether its label, placement, and state let someone anticipate the outcome. Make clear what will change and who it affects. Find the doubt people carry at the moment of commitment, such as cost, permanence, or what happens next, and answer it beside the action. Match the effort and confirmation to the consequences. Give feedback where the person is looking. Distinguish receipt, progress, and outcome when that distinction affects what they do next. During a long wait, name the current stage so the person can see the work moving.

Identify what should change and what the person still needs as a reference, such as their focus, location, or prior choices. Give them a way to correct a plausible mistake, handle a delay or failure, and resume after an interruption. On return, show enough state to identify the next unfinished step and what changed while they were away. Keep essential actions available across the supported inputs.

Done when each consequential action has a predictable outcome, perceivable feedback, and a way forward from its plausible failure or interruption, and each long wait names its current stage.

## 4. Verify in use

Walk through the main tasks with representative content, sizes, and inputs. When testing with someone, give them a realistic goal in their own terms. Observe what they notice, ask what they expect before they act, and check how they recognize progress. Where relevant, have them explain a comparison, correct a choice, or resume after an interruption. Record any mismatch and what it costs them. Use `impeccable` or `refactoring-ui` for visual craft and recheck affected tasks afterward.

Done when each main task has an observed outcome or a named verification gap, with remaining friction described in terms of what it costs the user.

## References

- **Design rationale.** When comparing ways to help people decide, group information, reassure them at a commitment, preserve their place, or adapt to a platform, consult [worked examples and platform guidance](references/design-evidence.md). Identify the underlying user need and check whether it applies to this task.
- **Decision research.** When a design hinges on an uncertain preference, a misleading cue, a comparison, or how a person resumes a task, consult the [decision-making research](references/ux-decision-making.md) for evidence and test questions.
- **Interaction details.** When responsiveness, motion, or review of automated changes is central to the task, consult [Linear’s interaction case study](references/linear-interaction-patterns.md).
