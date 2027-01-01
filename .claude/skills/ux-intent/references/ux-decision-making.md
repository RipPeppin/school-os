# How people make decisions in interfaces

A useful design review starts with the decision a person is trying to make and the evidence they have at that moment. Ask what they are trying to achieve, what they expect an action to do, how they will recognize the outcome, and where they would pick up after a break. The questions below are design hypotheses to test on the current task.

## Questions to ask while designing

### What goal does the person bring, and what will they discover along the way?

**Evidence.** Norman’s action model starts with a goal and distinguishes planning and carrying out an action from perceiving, interpreting, and evaluating the result. Bettman, Luce, and Payne’s constructive-choice framework describes how people can form preferences during a choice and adapt their strategies to the task. [Norman, *The Design of Everyday Things*, chapter 2](https://jnd.org/the-design-of-everyday-things-revised-and-expanded-edition/) · [Bettman, Luce, and Payne, *Constructive Consumer Choice Processes*](https://academic.oup.com/jcr/article-abstract/25/3/187/1795625)

**Inference.** A person can arrive with a clear outcome and still have unsettled criteria or an incomplete plan. **Transfer.** Ask what prompted the visit, what is already decided, what is a hard constraint, and what they would change after seeing an option. Walk through both a concrete request and an exploratory one. Watch where people revise a criterion and whether the interface lets them revise it without restarting.

### What tells them where to go and what will happen?

**Evidence.** Chi and colleagues model Web navigation using information scent, the expected value and cost of following a cue in light of a person’s information need. Norman treats signifiers, mapping, and conceptual models as tools for making possible actions and their effects understandable. These are complementary lenses for choosing a route and predicting the effects of a control. [Chi et al., CHI 2001 paper](https://cs.fit.edu/~pkc/apweb/related/chi-chi01.pdf) · [Norman, chapters 1–2](https://jnd.org/the-design-of-everyday-things-revised-and-expanded-edition/)

**Inference.** A prominent cue can still create a wrong expectation. **Transfer.** Before a click or tap, ask where the person would go, what they expect to find or change, and whose view or data they expect to be affected. Compare the answer with what actually happens. Test the part of the destination that is immediately visible for evidence that the route was correct.

### Which differences are worth putting in view together?

**Evidence.** The constructive-choice framework describes choices as shaped by the demands of the task and by how people trade off effort and accuracy. Its scope is consumer choice. Applying it to product workflows is a design inference. [Bettman, Luce, and Payne](https://academic.oup.com/jcr/article-abstract/25/3/187/1795625)

**Inference.** Browsing for possibilities, locating a known item, and comparing finalists can call for different evidence and density. **Transfer.** Ask which differences could reverse a choice, what must be visible together, and which values need comparable units or explicit assumptions. Compare realistic alternatives with the same task and data. Observe whether people can explain their choice, notice a disqualifying detail, and revise it without reconstructing the comparison from memory.

### How much feedback does this action need?

**Official guidance.** Apple’s Human Interface Guidelines advise matching the delivery of feedback to its significance and integrating routine status where practical. WCAG 2.2 SC 4.1.3 requires qualifying status messages in markup to be programmatically identifiable so assistive technologies can present them without taking focus. [Apple HIG on feedback](https://developer.apple.com/design/human-interface-guidelines/feedback) · [W3C on status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)

**Inference.** The amount of attention a state deserves depends on whether the person has to respond, how costly a mistaken belief would be, and how easily the action can be reversed. **Transfer.** Ask what proves the request was received, what proves completion, and what the user can do while waiting. Use feedback in the current context for routine updates. Give consequential errors a clear next step, and reserve interruption for cases that require attention or a decision. Check immediate, delayed, empty, and failed outcomes. Ask whether the person can tell what happened without losing their place.

### How will they correct a mistake or resume later?

**Evidence.** In Altmann and Trafton’s lab task, people took longer to act after an interruption than between uninterrupted actions. Cues available just before the interruption helped subsequent resumption in that environment. The experiment gives a reason to test meaningful cues in a product workflow. [Altmann and Trafton, *Task Interruption: Resumption Lag and the Role of Cues*](https://gregtrafton.com/papers/task_interruption.pdf)

**Inference.** A person correcting an action needs a way to change its effects. A person returning to work needs enough context to reconstruct what they were doing. **Transfer.** Ask what must survive a retry, a trip to detail, or a return later. Consider the selected item, draft inputs, completed work, and the next unresolved decision. Re-enter at a realistic point and ask what is done, what has changed since leaving, and what the person would do next. For actions that can be reversed, check whether they can find the recovery path and understand what it restores.

## Three verified product examples

| Surface | First-party evidence | Inference and transfer |
| --- | --- | --- |
| Notion database views, desktop web | Filters and sorts can apply to the person alone or be saved for everyone in the database view. [Notion Help](https://www.notion.com/help/views-filters-and-sorts) | Treat scope as part of the prediction. Before someone applies a view change, ask who they think will see it. Carry the distinction into products where personal exploration and shared defaults both matter. |
| Apple’s iPhone comparison page, marketing site | The page compares models using recurring attributes, including battery life expressed in hours of video playback, with footnotes on the figures. [Apple iPhone Compare](https://www.apple.com/iphone/compare/) | Shared measures help make differences legible when those measures reflect the decision. Ask what a metric means to someone and whether a footnote contains an assumption that would change the choice. |
| Apple Messages, mobile app | The iPhone guide documents Recently Deleted as a recovery route from the conversation list, with recovery available for up to 30 days for deleted texts. [Apple iPhone User Guide](https://support.apple.com/guide/iphone/recover-deleted-messages-iph16ecebf48/ios) | When people may notice a mistake later, give recovery a place they can find again. Ask where they would look after leaving the original screen and which actions or time limits affect restoration. |

The examples establish documented behavior and visible content. Their effects on comprehension, choice, and recovery are hypotheses for the current design.
