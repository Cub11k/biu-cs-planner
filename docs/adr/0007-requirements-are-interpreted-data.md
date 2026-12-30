# Requirements are data, interpreted by a fixed vocabulary

Degree rules change per Program and Cohort, so they live in Requirements Files that a fixed engine interprets, never in engine code.

- **Vocabulary:** all-of, N-of, credits from a Pool (all of them, or only the surplus of other Requirements), cap, exclusive, Equivalence, Prerequisite, Offering Pattern, policies. Anything it cannot express becomes a Manual Requirement carrying its original text, so data never blocks the engine.
- **Safety:** the engine executes nothing from data, including regular expressions (Pools match by prefix or range). This keeps files from other people safe to import.
- **Authoring:** a maintainer writes Requirements Files by hand, with JSON Schema support, from the department's PDF and Excel publications.

## Considered Options

- **Saying a surplus with Pools or Pins (#457):** a Pool that lists another cluster's Courses cannot say that only those beyond that cluster's quota count, and the solver then spends them wherever they complete a Requirement first. Leaving them out of the Pool loses a real surplus, and a Pin hides the miscount for one student. So a credits Requirement names the Requirements whose surplus it takes, `surplusOf`.
- **PDF and Excel importers in the app:** extracting text from Hebrew PDFs often reverses word order and breaks tables apart, and the Prerequisite wording ("all first-year Courses", "with lecturer approval") would need natural-language parsing on top.
- **Form-based Requirement editor:** deferred until the vocabulary has proven itself on real data.
