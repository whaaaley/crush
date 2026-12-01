# Stresses

A report counts how many distinct tests each mutator and the crushes drive, with `outcomes` for the outcome mutants and `forkMutants` for the crushes.
Each row is named per mutator by the name `excludedMutators` takes, and counts the distinct tests that first caught its sites, never a backup, beside its caught sites out of all.
Justified sites are left out, and rows run most tests first, then by name.

Each report's stresses are saved as a run of their own, and the project report test is annotated with each row beside the last run's.
