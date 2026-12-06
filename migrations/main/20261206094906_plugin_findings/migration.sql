ALTER TABLE `explore_findings` ADD `plugin` text DEFAULT 'explore' NOT NULL;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_explore_findings` (
	`finding_key` text NOT NULL,
	`kind` text NOT NULL,
	`file` text NOT NULL,
	`line` integer NOT NULL,
	`function` text NOT NULL,
	`input` text NOT NULL,
	`target` text NOT NULL,
	`source_hash` text NOT NULL,
	`plugin` text DEFAULT 'explore' NOT NULL,
	CONSTRAINT `explore_findings_pk` PRIMARY KEY(`plugin`, `target`, `finding_key`),
	CONSTRAINT "explore_findings_kind_check" CHECK("kind" in ('throw', 'property'))
);
--> statement-breakpoint
INSERT INTO `__new_explore_findings`(`finding_key`, `kind`, `file`, `line`, `function`, `input`, `target`, `source_hash`) SELECT `finding_key`, `kind`, `file`, `line`, `function`, `input`, `target`, `source_hash` FROM `explore_findings`;--> statement-breakpoint
DROP TABLE `explore_findings`;--> statement-breakpoint
ALTER TABLE `__new_explore_findings` RENAME TO `explore_findings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;