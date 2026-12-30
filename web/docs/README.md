# Edra documentation

## Product

- [Edra future scope](../../docs/edra-future-scope.md): games, student and teacher AI, and interactive coding lessons. Not MVP requirements.

- [Web MVP](product/goals.md): full approved goal and scope.
- [Academy and academic structure](product/domains/academy.md).
- [Personal account settings](product/domains/account-settings.md): names, profile pictures, password and verified contact changes.
- [Development academy and Developer mode](product/domains/development-tools.md): synthetic test data and developer identity preview; [implementation briefs](../planning/development-tools/README.md).
- [Students and enrollment](product/domains/students.md).
- [Teaching and attendance](product/domains/teaching.md).
- [Content and learning access](product/domains/learning.md).
- [Assessments and results](product/domains/assessments.md).
- [Question bank](product/domains/question-bank.md): saved-question library, separate import page and overlapping collections.
- [Labels](product/domains/labels.md): shared academy feature, initially integrated with assessments.
- [Concern threads](product/domains/concerns.md): agreed shared staff conversation rules and first web delivery scope.
- [Reports, notes and messages](product/domains/family.md).
- [Announcements](product/domains/announcements.md): staff announcements to students, parent reports and staff, with instructor publishing scope, scheduling and reactions.
- [Permissions](product/permissions.md) and [terms](product/terms.md).

Product references preserve the full reviewed wording and subsequent confirmed decisions, not a claim every capability is implemented. Family working drafts and provisional mobile scope retain their explicit review status; recommendations/open decisions are not final implementation rules. Future choices remain in temporary planning context for the relevant master thread to settle before implementation plans.

## Engineering and current integration

- [Web engineering](engineering.md).
- [UI implementation guide](ui/README.md): source-backed component patterns, cache/request rules, feature contracts, verification and current gaps.
- [Shared app boundaries](../../docs/engineering/application-boundaries.md) and [brand](../../docs/engineering/brand.md).
- [Current API](api/README.md), [routing](technical/routing.md), [deployment](technical/deployment.md), [framework migration verification](technical/framework-migration.md), the [standalone student exam release record](technical/student-exam-release.md), the [exam consolidation release record](technical/exam-consolidation.md) the [development academy verification record](technical/development-academy-verification.md), the [developer data CLI](technical/dev-data-cli.md), the [local agent CLI](technical/dev-agent-cli.md) and [inbound WhatsApp verification setup](technical/whatsapp-verification.md).
- Existing module READMEs describe public APIs and implementation limits beside their source.
- [Search and commands](../src/modules/navigation/README.md): current portal scope, shortcuts and permission-aware result sources.
- [Native documentation](../../mobile/docs/README.md).

Planning threads use product context and current integration evidence. Implementation plans are self-contained and assign only the relevant final product sections and engineering/API references. Temporary plans, rating worksheets and review queues are not implementation requirements. AGENTS.md remains the applicable workspace guidance while its final wording is reviewed.
