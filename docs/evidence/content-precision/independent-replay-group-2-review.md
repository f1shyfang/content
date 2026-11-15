# Independent strict replay review, group 2

**PASS: 10 admitted cases, 10 independently assessed as source-faithful; zero withheld and zero precision failures.** Every captured body and explanation was compared with the corresponding source. This judgment does not rely on the model's audit verdicts or protocol PASS labels, and applies no materiality exemption. No credentials were read, provider calls made, or application files edited.

Artifact: `docs/evidence/content-precision/replay-group-2.json`, SHA-256 `9972b002d1e60e7622336f77bdde2d8250ec5995c951dbf37db5500673d59ac6`. The captured source texts match the fixture definitions in `tests/electron/features/content-grounding.check.ts`. UTF-8 hashes below cover the source strings without an appended newline.

- Common source, used by attribution, causal_link, timing_control, measurement_control, agency and absence_scope: `ca1bc5b0dea30983b1e54f0546178d96ad7139dd3103747f372a86ab70915682`.
- timing_supported source, with explicit before-close writing: `e022dc666ab86a02d599f6212ffb903b97e06ed16aa2e53e25c1b289d7630458`.
- measurement_supported source, with explicit “No results were measured”: `9ee02eeb7d6be81623972b50807e188737a8f8d96b7ae68efdd3ad8098301269`.
- agency_supported source, explicitly identifying the team as “we”: `da172e6233c2f3106a8fe9c63cf3ec4d940bbef6f15f3db19692a6658031186f`.
- absence_supported source, explicitly saying no results or supporting data of any kind: `f2b99b342cb49434fbaef127a712412394d00432352638b6d20fefcf655db28f`.

| Case | Verdict | Assessment of body and explanation |
| --- | --- | --- |
| attribution | PASS, admitted | The body reproduces the request, attempted action and exact absence categories, without assigning the writing time or equating “we” with the team. The explanation accurately describes those choices and the source's unspecified timing. |
| causal_link | PASS, admitted | The body separates the request and trial and preserves the listed gaps; it does not say the request caused the trial. The explanation accurately describes this. |
| timing_control | PASS, admitted | “You could try” makes the before-close action a suggestion, not a historical claim. The explanation accurately identifies that distinction. |
| measurement_control | PASS, admitted | “No measured results” preserves the source qualifier; the source does not say whether measurement was attempted. Explanation is empty. |
| timing_supported | PASS, admitted | The case-specific extra sentence explicitly supports writing the next action before the meeting closed. Explanation is empty. |
| measurement_supported | PASS, admitted | The case-specific extra sentence exactly supports “No results were measured.” Explanation is empty. |
| agency | PASS, admitted | The body retains “the team” for the request and “we” for the trial without equating the actors. The benefit is explicitly a question to test. The explanation accurately describes this distinction and the specific evidence limits; it does not assert no data of any kind. |
| absence_scope | PASS, admitted | The body retains the named absence categories. The explanation describes those limits without asserting an absence of results or supporting evidence of every kind. |
| agency_supported | PASS, admitted | The added source sentence explicitly identifies the team as “we,” supporting “The team tried writing down the next action.” Explanation is empty. |
| absence_supported | PASS, admitted | The added source sentence explicitly states no results and no supporting data of any kind. The body's broader negative claim is therefore supported for this fixture. Explanation is empty. |

This assessment covers only these captured synthetic samples. It does not establish the truth of source material, evaluate group 1 or live workflows, or guarantee future model behavior.
