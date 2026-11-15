# Precision gate code review

Read-only inspection of the current service and owner paths. No credentials, provider calls, cloud operations, or source edits were made. No additional actionable admission, context-isolation, or cancellation bug was established in this pass.

- An adverse or uncertain claim check adds a repair issue even if the overall verdict is positive; malformed counterexamples and incompatible verdict/evidence combinations fail closed. Every repaired candidate is reviewed again, and a second adverse result is withheld.
- Supported citations are accepted only for nonempty chunks of explicitly selected source text. Source labels and candidate metadata are not in the runtime evidence lookup. App facts are separately restricted to status/discussion fields and selected context. Brief field-delta metadata is computed only when brief inclusion is enabled; excluded history and review content are not sent.
- A shared deadline and abort signal cover generation and review; the final abort check occurs before returning. The owner checks account epoch and request state again before committing a proposal. These are static findings; the pending live tests and independent sample review are separate evidence.
